import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';

import { adjudicate, RefusalError } from './adjudicate.js';
import { canonicalize, caseIntegrity, hashCanonical, hashText, type Criterion, type EvidenceCase, type JobTerms } from './canonical.js';
import { ContractError, Escrow } from './chain.js';
import { formatUnits, loadConfig, parseUnits, TESTNET_USDC_ISSUER, type Config } from './config.js';
import { Mandate, MandateError, loadMandateConfig, type MandateRuntime } from './mandate.js';
import { AmountLimiter, clientIp, RateLimiter, type TakeResult } from './limits.js';
import { relayPasskeyTx, type RelayRequest } from './relay.js';
import { getPair, newPairCode, normalizePairCode, PAIR_TTL_MS, putPair, listPairs, type PairRequest } from './pairs.js';
import { appendActivity, ensureStore, listCaseJobIds, listReceipts, readActivity, readCase, readReceipt, writeCase } from './store.js';
import {
  encodeSettlementHeader,
  settlePayment,
  verifyPaymentReadOnly,
  X402_DESCRIPTION,
  X402_HEADER,
  X402_PRICE_UNITS,
  X402_RESOURCE_PATH,
  verifyX402Payment,
  x402Challenge,
} from './x402.js';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { CASES_DIR, STORE_DIR } from './config.js';

/// The engine's HTTP interface: every read is a view of the Stellar contract and
/// the engine's own record files; the writes drive the testnet party keys this
/// process holds and are meant for local operation and the sandbox.
const MAX_BODY_BYTES = 256 * 1024;

function send(response: ServerResponse, status: number, body: unknown, origin: string | null): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
  });
  response.end(JSON.stringify(body, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)));
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error(`the body is larger than ${MAX_BODY_BYTES / 1024} KiB`);
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function deliverablePath(jobId: number): string {
  const dir = path.join(STORE_DIR, 'deliverables');
  mkdirSync(dir, { recursive: true });
  return path.join(dir, `job-${jobId}.txt`);
}

const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;

/// After a job is created through the public API, add it to the snapshot the
/// web app reads so the explorer and dashboard show it without a manual demo run.
function noteOpenJobSnapshot(receipt: Record<string, unknown>, balances: Record<string, string>): void {
  const snapshotFile = path.join(STORE_DIR, 'snapshot.json');
  if (!existsSync(snapshotFile)) return;
  try {
    const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8')) as {
      jobs?: Record<string, unknown>[];
      activity?: unknown[];
      balances?: Record<string, string>;
      generatedAt?: string;
    };
    snapshot.jobs = [...(snapshot.jobs ?? []).filter((job) => Number(job.jobId) !== Number(receipt.jobId)), receipt].sort(
      (a, b) => Number(a.jobId) - Number(b.jobId),
    );
    snapshot.activity = readActivity();
    snapshot.balances = { ...(snapshot.balances ?? {}), ...balances };
    snapshot.generatedAt = new Date().toISOString();
    writeFileSync(
      snapshotFile,
      `${JSON.stringify(snapshot, (_key, value) => (typeof value === 'bigint' ? value.toString() : value), 2)}\n`,
    );
  } catch {
    // A snapshot write failure must not fail a job that already landed on chain.
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function startServer(escrow: Escrow, cfg: Config, options: { port?: number } = {}): Server {
  const stats = { rulings: 0, jobsCreated: 0, paidCalls: 0 };

  // Limits for the routes a hosted engine leaves open to the public (faucet,
  // passkey relayer, pair asks, small public jobs). In-memory: reset on restart.
  const windowMs = cfg.windowSeconds * 1000;
  const faucetIpAmount = new AmountLimiter(cfg.faucetIpMax, windowMs);
  const faucetIpCount = new RateLimiter(cfg.faucetIpMaxRequests, windowMs);
  const faucetSpend = new AmountLimiter(cfg.faucetDailyMax, DAY_MS);
  const friendbotIp = new RateLimiter(5, windowMs);
  const relayIp = new RateLimiter(cfg.relayIpMax, windowMs);
  const pairIp = new RateLimiter(cfg.pairIpMax, windowMs);
  const publicJobIp = new RateLimiter(cfg.publicJobIpMax, windowMs);
  const publicJobSpend = new AmountLimiter(cfg.publicJobDailyMax, DAY_MS);
  const hosted = cfg.adminToken !== null;

  // The mandate contract is optional at the server level: without its env vars
  // the escrow routes still work and the mandate / paid routes answer 503.
  let mandateRt: MandateRuntime | null = null;
  try {
    mandateRt = loadMandateConfig();
  } catch {
    mandateRt = null;
  }
  const mandate = mandateRt ? new Mandate(cfg, mandateRt) : null;
  const mandateAgent = (requested: unknown): string => {
    if (typeof requested === 'string' && /^G[A-Z2-7]{55}$/.test(requested)) return requested;
    if (mandateRt) return mandateRt.agent.publicKey();
    throw new Error('agent must be a G... Stellar address');
  };
  const mandateState = async (agentAddress?: string) => {
    if (!mandate || !mandateRt) throw new Error('MANDATE_CONTRACT_ID and AGENT_SECRET are not set in engine/.env');
    const agent = agentAddress && /^G[A-Z2-7]{55}$/.test(agentAddress) ? agentAddress : mandateRt.agent.publicKey();
    const view = await mandate.getMandate(agent);
    const chain = await mandate.getConfig();
    return {
      configured: true,
      network: 'testnet',
      rpcUrl: cfg.rpcUrl,
      networkPassphrase: cfg.networkPassphrase,
      usdcSacId: cfg.usdcSacId,
      usdcIssuer: TESTNET_USDC_ISSUER,
      usdcDecimals: cfg.usdcDecimals,
      contractId: mandateRt.contractId,
      version: await mandate.version(),
      agent,
      principal: cfg.buyer.publicKey(),
      token: chain.token,
      escrow: chain.escrow,
      mandate: view,
      active: await mandate.isActive(agent),
      remainingToday: (await mandate.remainingToday(agent)).toString(),
      remaining: (await mandate.remaining(agent)).toString(),
    };
  };

  const server = createServer(async (request, response) => {
    const requestOrigin = request.headers.origin ?? null;
    const origin =
      requestOrigin && (cfg.origins.includes('*') || cfg.origins.includes(requestOrigin)) ? requestOrigin : null;
    const ip = clientIp(request, cfg.trustProxy);
    const tokenHeader = request.headers['x-engine-token'];
    const token = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
    const isAdmin = hosted && token === cfg.adminToken;
    /// Routes that sign with a role key are refused when ENGINE_ADMIN_TOKEN is
    /// set and the request does not carry it. Without the token the engine runs
    /// in local mode (the old behaviour).
    const refuseAdmin = (): boolean => {
      if (!hosted || isAdmin) return false;
      send(response, 401, { error: 'unauthorized', message: 'this route signs a Testnet transaction with the engine key; send the x-engine-token header' }, origin);
      return true;
    };
    const refuseLimit = (result: Extract<TakeResult, { ok: false }>, reason = 'too many requests from this address'): void => {
      response.writeHead(429, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'retry-after': String(result.retryAfterSeconds),
        ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
      });
      response.end(JSON.stringify({ error: 'rate_limited', message: `${reason}; try again in ${result.retryAfterSeconds} s` }));
    };
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
        'access-control-allow-methods': 'GET, POST',
        'access-control-allow-headers': 'content-type, x-engine-token',
        'access-control-max-age': '600',
      });
      response.end();
      return;
    }
    const url = new URL(request.url ?? '/', 'http://engine');
    const segments = url.pathname.split('/').filter(Boolean);
    const method = request.method ?? 'GET';

    try {
      if (method === 'GET' && url.pathname === '/health') {
        send(
          response,
          200,
          {
            ok: true,
            network: 'testnet',
            contractId: cfg.contractId,
            mandateContractId: mandateRt?.contractId ?? null,
            engine: 'rules',
            hosted,
            limits: {
              faucetIpMaxUsdc: formatUnits(cfg.faucetIpMax, cfg.usdcDecimals),
              faucetIpMaxRequests: cfg.faucetIpMaxRequests,
              faucetDailyMaxUsdc: formatUnits(cfg.faucetDailyMax, cfg.usdcDecimals),
              publicJobMaxUsdc: formatUnits(cfg.publicJobMax, cfg.usdcDecimals),
              publicJobIpMax: cfg.publicJobIpMax,
              publicJobDailyMaxUsdc: formatUnits(cfg.publicJobDailyMax, cfg.usdcDecimals),
            },
            ...stats,
          },
          origin,
        );
        return;
      }

      // ------------------------------------------------- testnet faucet

      // POST /api/faucet/friendbot — create and fund a new browser owner account
      // with XLM from Stellar's Testnet Friendbot (no extension, no wallet).
      if (method === 'POST' && url.pathname === '/api/faucet/friendbot') {
        const limited = friendbotIp.take(ip);
        if (!limited.ok) {
          refuseLimit(limited);
          return;
        }
        const body = (await readBody(request)) as { account?: string };
        const account = typeof body.account === 'string' ? body.account.trim() : '';
        if (!/^G[A-Z2-7]{55}$/.test(account)) throw new Error('account must be a G... Stellar address');
        const server = escrow.server;
        let exists = true;
        try {
          await server.getAccount(account);
        } catch {
          exists = false;
        }
        if (exists) {
          send(response, 200, { ok: true, account, xlm: 'already_funded' }, origin);
          return;
        }
        const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(account)}`);
        if (!res.ok) {
          const text = (await res.text().catch(() => '')).slice(0, 300);
          throw new Error(`Friendbot refused the account: ${res.status} ${text}`);
        }
        let ready = false;
        for (let i = 0; i < 25; i += 1) {
          try {
            await server.getAccount(account);
            ready = true;
            break;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
        if (!ready) throw new Error('Friendbot funded the account but it is not readable yet; try again in a moment');
        send(response, 201, { ok: true, account, xlm: 'friendbot', sponsor: 'Stellar Testnet Friendbot' }, origin);
        return;
      }

      // POST /api/faucet — give a browser owner account a small Testnet USDC
      // grant from the recorded buyer account (the account needs a USDC
      // trustline first; the browser adds it before calling this route).
      if (method === 'POST' && url.pathname === '/api/faucet') {
        const body = (await readBody(request)) as { account?: string; amount?: string };
        const account = typeof body.account === 'string' ? body.account.trim() : '';
        // G... accounts (device keys) and C... smart accounts (passkey wallets).
        if (!/^(G|C)[A-Z2-7]{55}$/.test(account)) throw new Error('account must be a G... or C... Stellar address');
        let isContract = account.startsWith('C');
        const amount = body.amount === undefined ? parseUnits('0.05', cfg.usdcDecimals) : parseUnits(String(body.amount), cfg.usdcDecimals);
        if (amount <= 0n) throw new Error('amount must be positive');
        if (amount > parseUnits('0.25', cfg.usdcDecimals)) throw new Error('the faucet gives at most 0.25 USDC');
        const countCheck = faucetIpCount.take(ip);
        if (!countCheck.ok) {
          refuseLimit(countCheck);
          return;
        }
        const amountCheck = faucetIpAmount.take(ip, amount);
        if (!amountCheck.ok) {
          refuseLimit(amountCheck);
          return;
        }
        const totalCheck = faucetSpend.take('all', amount);
        if (!totalCheck.ok) {
          refuseLimit(totalCheck, 'the faucet has given out its total for the day');
          return;
        }
        let sent: { hash: string; ledger: number | null };
        try {
          sent = await escrow.transferUsdc(cfg.buyer, account, amount);
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          if (/#13\b/.test(text) || /trustline/i.test(text)) {
            faucetSpend.release('all', amount);
            throw new Error(isContract ? 'the smart account cannot receive Testnet USDC right now' : 'the account needs a USDC trustline before it can receive Testnet USDC');
          }
          throw error;
        }
        const balance = await escrow.balanceOf(account);
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'owner',
          action: `faucet: funded owner account ${account.slice(0, 6)}… with ${formatUnits(amount, cfg.usdcDecimals)} Testnet USDC`,
          tx: sent.hash,
        });
        send(response, 201, { ok: true, account, usdc: amount.toString(), usdcTx: sent.hash, usdcBalance: balance.toString() }, origin);
        return;
      }

      // ----------------------------------------------------- pair requests

      // POST /api/pair — an agent asks for a key. The engine stores the ask and
      // returns a short code; the owner opens /agents/pair/<CODE> to review the
      // limits and approve with a passkey (the approval is on chain).
      if (method === 'POST' && url.pathname === '/api/pair') {
        const limited = pairIp.take(ip);
        if (!limited.ok) {
          refuseLimit(limited);
          return;
        }
        const body = (await readBody(request)) as {
          agent?: string;
          name?: string;
          role?: string;
          totalBudget?: string;
          perJobCap?: string;
          perDayCap?: string;
          expiresInSeconds?: number;
          allowedSeller?: string | null;
        };
        const agent = typeof body.agent === 'string' ? body.agent.trim() : '';
        if (!/^G[A-Z2-7]{55}$/.test(agent)) throw new Error('agent must be a G... Stellar address');
        const parseAmount = (value: unknown, label: string): bigint => {
          try {
            const units = parseUnits(String(value ?? ''), cfg.usdcDecimals);
            if (units <= 0n) throw new Error('positive');
            return units;
          } catch {
            throw new Error(`${label} must be a positive decimal USDC amount`);
          }
        };
        const totalBudget = parseAmount(body.totalBudget, 'totalBudget');
        const perDayCap = parseAmount(body.perDayCap, 'perDayCap');
        const perJobCap = parseAmount(body.perJobCap, 'perJobCap');
        if (perJobCap > perDayCap || perDayCap > totalBudget) {
          throw new Error('limits must satisfy per job <= per day <= total budget');
        }
        const seconds = Number(body.expiresInSeconds);
        if (!Number.isInteger(seconds) || seconds < 60 || seconds > 86_400) {
          throw new Error('expiresInSeconds must be a whole number between 60 and 86400');
        }
        const sellerRaw = typeof body.allowedSeller === 'string' ? body.allowedSeller.trim() : '';
        if (sellerRaw && !/^G[A-Z2-7]{55}$/.test(sellerRaw)) throw new Error('allowedSeller must be a G... Stellar address or empty');
        const now = new Date();
        const pair: PairRequest = {
          code: newPairCode(listPairs()),
          agent,
          name: (typeof body.name === 'string' ? body.name.trim() : '').slice(0, 60) || 'Unnamed agent',
          role: (typeof body.role === 'string' ? body.role.trim() : '').slice(0, 60) || 'agent',
          totalBudget: formatUnits(totalBudget, cfg.usdcDecimals),
          perJobCap: formatUnits(perJobCap, cfg.usdcDecimals),
          perDayCap: formatUnits(perDayCap, cfg.usdcDecimals),
          expiresInSeconds: seconds,
          allowedSeller: sellerRaw || null,
          status: 'pending',
          createdAt: now.toISOString(),
          requestExpiresAt: new Date(now.getTime() + PAIR_TTL_MS).toISOString(),
        };
        putPair(pair);
        appendActivity({
          at: now.toISOString(),
          jobId: 0,
          actor: 'agent',
          action: `agent ${pair.name} asked for a key with pair code ${pair.code}`,
          tx: null,
        });
        send(response, 201, { ok: true, pair }, origin);
        return;
      }

      // GET /api/pair/<CODE> — the request and its status.
      const pairMatch = /^\/api\/pair\/([A-Za-z0-9-]{4,12})$/.exec(url.pathname);
      if (method === 'GET' && pairMatch) {
        const code = normalizePairCode(pairMatch[1] ?? '');
        const pair = code ? getPair(code) : null;
        if (!pair) {
          send(response, 404, { error: 'not_found', message: 'No pairing request with that code.' }, origin);
          return;
        }
        send(response, 200, { ok: true, pair }, origin);
        return;
      }

      // POST /api/pair/<CODE>/complete — the owner approved: check on chain that
      // the mandate exists for the asking agent, under the stated principal,
      // and matches the requested limits.
      const completeMatch = /^\/api\/pair\/([A-Za-z0-9-]{4,12})\/complete$/.exec(url.pathname);
      if (method === 'POST' && completeMatch) {
        if (!mandate || !mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use pairing.');
        const code = normalizePairCode(completeMatch[1] ?? '');
        const pair = code ? getPair(code) : null;
        if (!pair) throw new Error('No pairing request with that code.');
        if (pair.status !== 'pending') throw new Error(`This pairing request is ${pair.status}.`);
        const body = (await readBody(request)) as { tx?: string; principal?: string };
        const principal = typeof body.principal === 'string' ? body.principal.trim() : '';
        if (!/^(G|C)[A-Z2-7]{55}$/.test(principal)) throw new Error('principal must be a G... or C... Stellar address');
        const chain = await mandate.getMandate(pair.agent);
        if (!chain) throw new Error('No mandate exists for this agent key yet. Send the set_mandate transaction first.');
        if (chain.revoked || !(await mandate.isActive(pair.agent))) throw new Error('The mandate for this agent is not active.');
        if (chain.principal !== principal) throw new Error('The mandate principal is not the stated owner account.');
        const want = (value: string) => parseUnits(value, cfg.usdcDecimals);
        if (
          chain.totalBudget !== want(pair.totalBudget) ||
          chain.perJobCap !== want(pair.perJobCap) ||
          chain.perDayCap !== want(pair.perDayCap) ||
          (chain.allowedSeller ?? null) !== (pair.allowedSeller ?? null)
        ) {
          throw new Error('The on-chain mandate limits do not match this pairing request.');
        }
        const tx = typeof body.tx === 'string' ? body.tx.trim() : '';
        if (!/^[0-9a-f]{64}$/i.test(tx)) throw new Error('tx must be the 64-character transaction hash of set_mandate');
        const approved: PairRequest = { ...pair, status: 'approved', approvedAt: new Date().toISOString(), tx, principal };
        putPair(approved);
        appendActivity({
          at: approved.approvedAt ?? new Date().toISOString(),
          jobId: 0,
          actor: 'owner',
          action: `owner approved pair ${pair.code} for agent ${pair.name}`,
          tx,
        });
        send(response, 200, { ok: true, pair: approved }, origin);
        return;
      }

      // POST /api/pair/<CODE>/cancel — the agent or owner withdraws the ask.
      const cancelMatch = /^\/api\/pair\/([A-Za-z0-9-]{4,12})\/cancel$/.exec(url.pathname);
      if (method === 'POST' && cancelMatch) {
        const code = normalizePairCode(cancelMatch[1] ?? '');
        const pair = code ? getPair(code) : null;
        if (!pair) throw new Error('No pairing request with that code.');
        if (pair.status !== 'pending') throw new Error(`This pairing request is ${pair.status}.`);
        const cancelled: PairRequest = { ...pair, status: 'cancelled' };
        putPair(cancelled);
        send(response, 200, { ok: true, pair: cancelled }, origin);
        return;
      }

      // ------------------------------------------------- passkey relayer

      // POST /api/relay — fee relayer for passkey smart wallets. The browser
      // signs the auth entries with a WebAuthn passkey; this route checks the
      // host function, signs the outer envelope with the buyer key (fee payer)
      // and submits. It accepts only mandate `set_mandate`/`revoke` calls and
      // Passkey Kit wallet deploys.
      if (method === 'POST' && url.pathname === '/api/relay') {
        if (!mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the passkey relayer.');
        const limited = relayIp.take(ip);
        if (!limited.ok) {
          refuseLimit(limited);
          return;
        }
        const body = (await readBody(request)) as RelayRequest;
        const relayed = await relayPasskeyTx(escrow, cfg, mandateRt.contractId, body);
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'owner',
          action:
            relayed.action === 'create_wallet'
              ? 'passkey wallet deployed (relayer paid the fee)'
              : `passkey owner signed ${relayed.action} (relayer paid the fee)`,
          tx: relayed.hash,
        });
        send(response, 201, { ok: true, hash: relayed.hash, ledger: relayed.ledger, action: relayed.action }, origin);
        return;
      }

      // ---------------------------------------------------- agent mandate

      if (method === 'GET' && url.pathname === '/api/mandate') {
        if (!mandate || !mandateRt) {
          send(response, 503, { error: 'not_configured', message: 'Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the agent mandate.' }, origin);
          return;
        }
        const agent = url.searchParams.get('agent') ?? undefined;
        send(response, 200, await mandateState(agent), origin);
        return;
      }

      // POST /api/mandate — the principal gives an agent key a bounded budget.
      // The local engine signs with the recorded Testnet principal key (buyer).
      if (method === 'POST' && url.pathname === '/api/mandate') {
        if (refuseAdmin()) return;
        if (!mandate || !mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the agent mandate.');
        const body = (await readBody(request)) as {
          agent?: string;
          perJobCap?: string;
          perDayCap?: string;
          totalBudget?: string;
          expiresInSeconds?: number;
          allowedSeller?: string | null;
        };
        const agent = mandateAgent(body.agent);
        const perJobCap = parseUnits(String(body.perJobCap ?? ''), cfg.usdcDecimals);
        const perDayCap = parseUnits(String(body.perDayCap ?? ''), cfg.usdcDecimals);
        const totalBudget = parseUnits(String(body.totalBudget ?? ''), cfg.usdcDecimals);
        if (perJobCap <= 0n) throw new Error('perJobCap must be positive');
        if (perDayCap <= 0n) throw new Error('perDayCap must be positive');
        if (totalBudget <= 0n) throw new Error('totalBudget must be positive');
        if (perJobCap > perDayCap) throw new Error('perJobCap must not exceed perDayCap');
        if (perDayCap > totalBudget) throw new Error('perDayCap must not exceed totalBudget');
        const seconds = Math.trunc(Number(body.expiresInSeconds ?? 86_400));
        if (!Number.isFinite(seconds) || seconds < 10) throw new Error('expiresInSeconds must be at least 10 seconds');
        if (seconds > 365 * 86_400) throw new Error('expiresInSeconds must be at most 365 days');
        const allowedSeller =
          typeof body.allowedSeller === 'string' && /^G[A-Z2-7]{55}$/.test(body.allowedSeller) ? body.allowedSeller : null;
        const expiresAt = Math.floor(Date.now() / 1000) + seconds;
        const sent = await mandate.setMandate(cfg.buyer, {
          agent,
          perJobCap,
          perDayCap,
          totalBudget,
          expiresAt,
          allowedSeller,
        });
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'principal',
          action: `gave agent key ${agent.slice(0, 6)}… a mandate: ${formatUnits(totalBudget, cfg.usdcDecimals)} USDC budget, ${formatUnits(perDayCap, cfg.usdcDecimals)} USDC per day, ${formatUnits(perJobCap, cfg.usdcDecimals)} USDC per job`,
          tx: sent.hash,
        });
        send(response, 201, { ok: true, tx: sent.hash, hash: sent.hash, ledger: sent.ledger, state: await mandateState(agent) }, origin);
        return;
      }

      // POST /api/mandate/revoke — the principal ends the mandate in one call.
      if (method === 'POST' && url.pathname === '/api/mandate/revoke') {
        if (refuseAdmin()) return;
        if (!mandate || !mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the agent mandate.');
        const body = (await readBody(request)) as { agent?: string };
        const agent = mandateAgent(body.agent);
        const sent = await mandate.revoke(cfg.buyer, agent);
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'principal',
          action: `revoked the mandate of agent key ${agent.slice(0, 6)}…; ${formatUnits(sent.value, cfg.usdcDecimals)} USDC unspent returned`,
          tx: sent.hash,
        });
        send(response, 200, { ok: true, tx: sent.hash, ledger: sent.ledger, returned: sent.value.toString(), state: await mandateState(agent) }, origin);
        return;
      }

      // POST /api/mandate/close — anyone closes an expired mandate.
      if (method === 'POST' && url.pathname === '/api/mandate/close') {
        if (refuseAdmin()) return;
        if (!mandate || !mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the agent mandate.');
        const body = (await readBody(request)) as { agent?: string };
        const agent = mandateAgent(body.agent);
        const sent = await mandate.closeExpired(cfg.buyer, agent);
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'principal',
          action: `closed the expired mandate of agent key ${agent.slice(0, 6)}…; ${formatUnits(sent.value, cfg.usdcDecimals)} USDC unspent returned`,
          tx: sent.hash,
        });
        send(response, 200, { ok: true, tx: sent.hash, ledger: sent.ledger, returned: sent.value.toString(), state: await mandateState(agent) }, origin);
        return;
      }

      // POST /api/mandate/pay — the agent key pays the approved seller from the
      // budget (the payment step of an HTTP 402 / x402-style call).
      if (method === 'POST' && url.pathname === '/api/mandate/pay') {
        if (refuseAdmin()) return;
        if (!mandate || !mandateRt) throw new Error('Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to use the agent mandate.');
        const body = (await readBody(request)) as { seller?: string; amount?: string; memo?: string };
        const seller = typeof body.seller === 'string' && /^G[A-Z2-7]{55}$/.test(body.seller) ? body.seller : cfg.seller.publicKey();
        const amount = body.amount === undefined ? X402_PRICE_UNITS : parseUnits(String(body.amount), cfg.usdcDecimals);
        const memo = typeof body.memo === 'string' && /^[0-9a-f]{64}$/i.test(body.memo) ? body.memo.toLowerCase() : '00'.repeat(32);
        const sent = await mandate.paySeller(mandateRt.agent, seller, amount, memo as `0x${string}` & string);
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'agent',
          action: `paid ${formatUnits(amount, cfg.usdcDecimals)} USDC to ${seller.slice(0, 6)}… through the mandate`,
          tx: sent.hash,
        });
        send(response, 201, { ok: true, ...sent, amount: amount.toString(), seller }, origin);
        return;
      }

      // ------------------------------------------- x402-style paid resource

      if (method === 'GET' && url.pathname === X402_RESOURCE_PATH) {
        if (!mandateRt) {
          send(response, 503, { error: 'not_configured', message: 'Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to serve the paid resource.' }, origin);
          return;
        }
        const jobId = Number(url.searchParams.get('jobId') ?? '1');
        const receipt = Number.isInteger(jobId) && jobId > 0 ? readReceipt(jobId) : null;
        const arbitration = (receipt?.arbitration ?? null) as Record<string, unknown> | null;
        if (!arbitration) {
          send(response, 404, { error: 'not_found', message: `no recorded arbitration for job ${jobId}` }, origin);
          return;
        }
        const resourceUrl = `${cfg.publicUrl ?? `http://127.0.0.1:${options.port ?? cfg.port}`}${X402_RESOURCE_PATH}?jobId=${jobId}`;
        const rawHeader = request.headers[X402_HEADER];
        const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
        const challenge = x402Challenge(cfg, mandateRt.contractId, resourceUrl);
        if (!header) {
          send(response, 402, { ...challenge, description: X402_DESCRIPTION }, origin);
          return;
        }
        const check = await verifyX402Payment(cfg, mandateRt.contractId, header);
        if (!check.ok) {
          send(response, 402, { ...challenge, error: `Payment not accepted: ${check.reason}` }, origin);
          return;
        }
        stats.paidCalls += 1;
        appendActivity({
          at: new Date().toISOString(),
          jobId,
          actor: 'agent',
          action: `paid ${formatUnits(check.amount, cfg.usdcDecimals)} USDC for a paid API call (x402) on job ${jobId}`,
          tx: check.tx,
        });
        const { signals, ruling, verdict, digest, onChainDigest, certified, money } = arbitration;
        // The response goes out with the x402 settlement header so a client can
        // log the settled payment (X-PAYMENT-RESPONSE: base64 JSON).
        const body = {
          resource: resourceUrl,
          jobId,
          paid: { tx: check.tx, from: check.from, to: check.to, amount: check.amount.toString(), ledger: check.ledger },
          arbitration: { verdict, ruling, digest, onChainDigest, certified, money, signals },
        };
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
          'x-payment-response': encodeSettlementHeader(check.tx, check.from),
          'access-control-expose-headers': 'x-payment-response',
        });
        response.end(JSON.stringify(body, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)));
        return;
      }

      // ------------------------------------------- x402 facilitator

      // The x402 facilitator API (v1): supported / verify / settle. This engine
      // is its own facilitator for Stellar Testnet: "settlement" is the
      // on-chain `pay_seller` USDC transfer the client already sent, verified
      // here and marked spent so one proof buys one response.
      if (method === 'GET' && url.pathname === '/facilitator/supported') {
        send(
          response,
          200,
          { kinds: [{ x402Version: 1, scheme: 'exact', network: 'stellar-testnet', extra: { asset: cfg.usdcSacId, mandateContractId: mandateRt?.contractId ?? null } }] },
          origin,
        );
        return;
      }

      if (method === 'POST' && (url.pathname === '/facilitator/verify' || url.pathname === '/facilitator/settle')) {
        const settle = url.pathname.endsWith('/settle');
        if (!mandateRt) {
          send(response, 503, { error: 'not_configured', message: 'Set MANDATE_CONTRACT_ID and AGENT_SECRET in engine/.env to run the facilitator.' }, origin);
          return;
        }
        const body = (await readBody(request)) as {
          x402Version?: number;
          scheme?: string;
          network?: string;
          payload?: { tx?: string; from?: string; signature?: string };
        };
        if (body.x402Version !== 1 || body.scheme !== 'exact' || body.network !== 'stellar-testnet') {
          const invalid = { isValid: false, invalidReason: 'unsupported x402Version, scheme or network (use 1, exact, stellar-testnet)' };
          send(response, settle ? 200 : 400, settle ? { success: false, errorReason: invalid.invalidReason, network: 'stellar-testnet' } : invalid, origin);
          return;
        }
        const tx = typeof body.payload?.tx === 'string' ? body.payload.tx : '';
        if (!/^[0-9a-f]{64}$/i.test(tx)) {
          const reason = 'payload.tx must be the 64-character hash of the pay_seller transaction';
          send(response, settle ? 200 : 400, settle ? { success: false, errorReason: reason, network: 'stellar-testnet' } : { isValid: false, invalidReason: reason }, origin);
          return;
        }
        const header = Buffer.from(JSON.stringify({ scheme: 'exact', network: 'stellar-testnet', tx, from: body.payload?.from }), 'utf8').toString('base64');
        const check = settle
          ? await settlePayment(cfg, mandateRt.contractId, header)
          : await verifyPaymentReadOnly(cfg, mandateRt.contractId, header);
        if (!settle) {
          if (check.ok) send(response, 200, { isValid: true, payer: check.from, network: 'stellar-testnet' }, origin);
          else send(response, 400, { isValid: false, invalidReason: check.reason }, origin);
          return;
        }
        if (!check.ok) {
          send(response, 200, { success: false, errorReason: check.reason, network: 'stellar-testnet' }, origin);
          return;
        }
        stats.paidCalls += 1;
        appendActivity({
          at: new Date().toISOString(),
          jobId: 0,
          actor: 'agent',
          action: `x402 facilitator settled a paid call (${formatUnits(check.amount, cfg.usdcDecimals)} USDC to the approved seller)`,
          tx: check.tx,
        });
        send(response, 200, { success: true, transaction: check.tx, network: 'stellar-testnet', payer: check.from }, origin);
        return;
      }

      if (method === 'GET' && url.pathname === '/api/config') {
        const chain = await escrow.getConfig();
        send(
          response,
          200,
          {
            network: 'testnet',
            rpcUrl: cfg.rpcUrl,
            contractId: cfg.contractId,
            usdcSacId: cfg.usdcSacId,
            usdcDecimals: cfg.usdcDecimals,
            config: chain,
            version: await escrow.version(),
            nextJobId: await escrow.nextJobId(),
            roles: {
              owner: cfg.owner.publicKey(),
              buyer: cfg.buyer.publicKey(),
              seller: cfg.seller.publicKey(),
              arbiter: cfg.arbiter.publicKey(),
              treasury: cfg.treasury.publicKey(),
            },
          },
          origin,
        );
        return;
      }

      if (method === 'GET' && url.pathname === '/api/snapshot') {
        const snapshotFile = path.join(STORE_DIR, 'snapshot.json');
        if (!existsSync(snapshotFile)) {
          send(response, 404, { error: 'not_found', message: 'no snapshot on this engine yet' }, origin);
          return;
        }
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
        });
        response.end(readFileSync(snapshotFile, 'utf8'));
        return;
      }

      if (method === 'GET' && url.pathname === '/api/jobs') {
        send(response, 200, { jobs: listReceipts() }, origin);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/jobs') {
        const body = (await readBody(request)) as {
          title?: string;
          deliverableSpec?: string;
          amount?: string;
          criteria?: Criterion[];
          seller?: string;
          reviewWindow?: number;
          deliveryWindow?: number;
        };
        if (typeof body.title !== 'string' || body.title.trim() === '') throw new Error('title is required');
        if (typeof body.deliverableSpec !== 'string' || body.deliverableSpec.trim() === '') {
          throw new Error('deliverableSpec is required');
        }
        const amount = parseUnits(String(body.amount ?? ''), cfg.usdcDecimals);
        if (amount <= 0n) throw new Error('amount must be positive');
        // A hosted engine (ENGINE_ADMIN_TOKEN set) lets anyone open a small job
        // inside a public cap; the token holder can open any job the contract allows.
        // Local mode has no token and no visitor to protect: the cap does not apply.
        if (hosted && !isAdmin) {
          if (cfg.publicJobMax <= 0n || amount > cfg.publicJobMax) {
            send(
              response,
              400,
              {
                error: 'bad_request',
                message:
                  cfg.publicJobMax > 0n
                    ? `public jobs are capped at ${formatUnits(cfg.publicJobMax, cfg.usdcDecimals)} USDC per job`
                    : 'public job creation is off on this engine',
              },
              origin,
            );
            return;
          }
          const ipCheck = publicJobIp.take(ip);
          if (!ipCheck.ok) {
            refuseLimit(ipCheck);
            return;
          }
          const spendCheck = publicJobSpend.take('public', amount);
          if (!spendCheck.ok) {
            refuseLimit(spendCheck, 'public jobs have used their total for the day');
            return;
          }
        }
        const seller = body.seller && /^G[A-Z2-7]{55}$/.test(body.seller) ? body.seller : cfg.seller.publicKey();
        if (seller === cfg.buyer.publicKey()) throw new Error('the buyer cannot be the seller');
        const criteria: Criterion[] = Array.isArray(body.criteria) && body.criteria.length > 0 ? body.criteria : [{ id: 'c1', text: 'The delivery meets the specification', weight: 1 }];
        const terms: JobTerms = {
          title: body.title.trim(),
          deliverableSpec: body.deliverableSpec.trim(),
          acceptanceCriteria: criteria,
          amount: (amount as unknown as string).toString(),
          currency: 'USDC',
          buyer: cfg.buyer.publicKey(),
          seller,
        };
        // Human-readable amount, as the case files use it.
        terms.amount = `${(Number(amount) / 10 ** cfg.usdcDecimals).toFixed(2)}`;
        const termsHash = hashCanonical(terms);
        const t0 = Math.floor(Date.now() / 1000);
        const deliveryWindow = Math.max(60, Number(body.deliveryWindow ?? 7200));
        const created = await escrow.createJob(cfg.buyer, {
          seller,
          amount,
          termsHash,
          deliveryDeadline: t0 + deliveryWindow,
          reviewWindow: Math.max(30, Number(body.reviewWindow ?? 3600)),
        });
        const jobId = created.value;
        writeFileSync(path.join(CASES_DIR, `job-${jobId}.terms.json`), `${canonicalize(terms)}\n`);
        const funded = await escrow.fund(cfg.buyer, jobId);
        const at = new Date().toISOString();
        appendActivity({ at, jobId, actor: 'buyer', action: 'job created and funded through the engine API', tx: funded.hash });
        stats.jobsCreated += 1;
        const state = (await escrow.getJob(jobId)).state;
        const openReceipt = {
          jobId,
          flow: 'open',
          title: terms.title,
          amount: (Number(amount) / 10 ** cfg.usdcDecimals).toFixed(2),
          amountUnits: amount.toString(),
          buyer: cfg.buyer.publicKey(),
          seller,
          arbiter: cfg.arbiter.publicKey(),
          state,
          createdAt: at,
          deliveryDeadline: t0 + deliveryWindow,
          terms,
          termsHash,
          deliverable: null,
          disputeHash: null,
          responseHash: null,
          steps: [
            { step: 'create', actor: 'buyer', label: 'create', tx: created.hash, explorer: explorerTx(created.hash), ledger: created.ledger, at },
            { step: 'fund', actor: 'buyer', label: 'fund', tx: funded.hash, explorer: explorerTx(funded.hash), ledger: funded.ledger, at },
          ],
          withdrawals: {},
        };
        try {
          const balances = {
            buyer: (await escrow.balanceOf(cfg.buyer.publicKey())).toString(),
            seller: (await escrow.balanceOf(cfg.seller.publicKey())).toString(),
            escrow: (await escrow.balanceOf(cfg.contractId)).toString(),
            arbiter: (await escrow.balanceOf(cfg.arbiter.publicKey())).toString(),
            treasury: (await escrow.balanceOf(cfg.treasury.publicKey())).toString(),
          };
          noteOpenJobSnapshot(openReceipt, balances);
        } catch {
          noteOpenJobSnapshot(openReceipt, {});
        }
        send(
          response,
          201,
          {
            jobId,
            termsHash,
            amount: amount.toString(),
            state,
            transactions: { create: created.hash, fund: funded.hash },
          },
          origin,
        );
        return;
      }

      if (segments[0] === 'api' && segments[1] === 'jobs' && segments[2] && segments.length === 3 && method === 'GET') {
        const jobId = Number(segments[2]);
        const job = /^[1-9]\d{0,14}$/.test(segments[2])
          ? await escrow.getJob(jobId).catch((error: unknown) => {
              if (error instanceof ContractError) return null;
              throw error;
            })
          : null;
        if (!job) {
          send(response, 404, { error: 'not_found', message: `no job ${segments[2]} on the contract` }, origin);
          return;
        }
        send(
          response,
          200,
          {
            job,
            receipt: readReceipt(jobId),
            case: readCase(jobId),
            extras: await escrow.jobExtras(jobId),
            arbitrationFee: (await escrow.arbitrationFee(jobId)).toString(),
          },
          origin,
        );
        return;
      }

      // POST /api/jobs/:id/:action — deliver | accept | dispute | respond | withdraw
      if (segments[0] === 'api' && segments[1] === 'jobs' && segments[2] && segments[3] && method === 'POST') {
        if (refuseAdmin()) return;
        const jobId = Number(segments[2]);
        const action = segments[3];
        const body = (await readBody(request)) as { content?: string; uri?: string; offerBps?: number; askBps?: number; claim?: string; statement?: string };
        const job = await escrow.getJob(jobId);
        if (action === 'deliver') {
          if (typeof body.content !== 'string' || body.content.length === 0) throw new Error('content is required');
          const hash = hashText(body.content);
          const uri = typeof body.uri === 'string' ? body.uri : '';
          const sent = await escrow.deliver(cfg.seller, jobId, hash, uri);
          writeFileSync(deliverablePath(jobId), body.content);
          appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: 'delivered through the engine API', tx: sent.hash });
          send(response, 200, { jobId, deliverableHash: hash, tx: sent.hash }, origin);
          return;
        }
        if (action === 'accept') {
          const sent = await escrow.accept(cfg.buyer, jobId);
          appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'accepted the delivery', tx: sent.hash });
          send(response, 200, { jobId, state: (await escrow.getJob(jobId)).state, tx: sent.hash }, origin);
          return;
        }
        if (action === 'dispute') {
          const termsFile = path.join(CASES_DIR, `job-${jobId}.terms.json`);
          if (!existsSync(termsFile)) throw new Error(`no terms file on record for job ${jobId}`);
          const terms = JSON.parse(readFileSync(termsFile, 'utf8')) as JobTerms;
          const content = existsSync(deliverablePath(jobId)) ? readFileSync(deliverablePath(jobId), 'utf8') : undefined;
          const offerBps = Number(body.offerBps ?? 3000);
          if (!Number.isInteger(offerBps) || offerBps > 10_000) throw new Error('offerBps must be an integer in 0..10000');
          const bundle = {
            version: 1 as const,
            jobId,
            termsHash: job.termsHash,
            deliverableHash: job.deliverableHash,
            claim: typeof body.claim === 'string' && body.claim.trim().length >= 16 ? body.claim.trim() : 'The delivery does not meet the agreed acceptance criteria.',
            deliverable: { ...(content !== undefined ? { content } : {}), contentHash: job.deliverableHash },
            artifacts: [] as [],
            submittedAt: new Date().toISOString(),
          };
          const disputeHash = hashCanonical(bundle);
          writeCase({ terms, bundle });
          const sent = await escrow.dispute(cfg.buyer, jobId, disputeHash, offerBps);
          appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `disputed the delivery and offered ${offerBps / 100}%`, tx: sent.hash });
          send(response, 200, { jobId, disputeHash, tx: sent.hash }, origin);
          return;
        }
        if (action === 'respond') {
          const existing = readCase(jobId);
          if (existing === null) throw new Error(`no evidence case on record for job ${jobId}`);
          const content = existsSync(deliverablePath(jobId)) ? readFileSync(deliverablePath(jobId), 'utf8') : undefined;
          const askBps = Number(body.askBps ?? 8000);
          if (!Number.isInteger(askBps) || askBps > 10_000) throw new Error('askBps must be an integer in 0..10000');
          const responseBody = {
            version: 1 as const,
            jobId,
            disputeHash: job.disputeHash,
            statement: typeof body.statement === 'string' && body.statement.trim() !== '' ? body.statement.trim() : 'The work delivered meets the agreed terms.',
            deliverable: { ...(content !== undefined ? { content } : {}), contentHash: job.deliverableHash },
            artifacts: [] as [],
            submittedAt: new Date().toISOString(),
          };
          const responseHash = hashCanonical(responseBody);
          writeCase({ ...existing, response: responseBody });
          const sent = await escrow.respond(cfg.seller, jobId, responseHash, askBps);
          appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: `answered the dispute and asked ${askBps / 100}%`, tx: sent.hash });
          send(response, 200, { jobId, responseHash, tx: sent.hash }, origin);
          return;
        }
        if (action === 'withdraw') {
          const who = (body as { who?: string }).who === 'seller' ? cfg.seller : cfg.buyer;
          const paid = await escrow.withdraw(who);
          appendActivity({
            at: new Date().toISOString(),
            jobId,
            actor: who === cfg.seller ? 'seller' : 'buyer',
            action: `withdrew ${formatUnits(paid.value, cfg.usdcDecimals)} USDC`,
            tx: paid.hash,
          });
          send(response, 200, { jobId, account: who.publicKey(), paid: paid.value.toString(), tx: paid.hash }, origin);
          return;
        }
        send(response, 404, { error: 'not_found', message: `unknown action ${action}` }, origin);
        return;
      }

      if (method === 'GET' && url.pathname === '/api/cases') {
        send(response, 200, { jobs: listCaseJobIds() }, origin);
        return;
      }

      const caseMatch = /^\/api\/cases\/(\d+)$/.exec(url.pathname);
      if (method === 'GET' && caseMatch) {
        const jobId = Number(caseMatch[1]);
        const evidenceCase = readCase(jobId);
        if (evidenceCase === null) {
          send(response, 404, { error: 'not_found', message: `no case on record for job ${jobId}` }, origin);
          return;
        }
        send(response, 200, { case: evidenceCase, integrity: caseIntegrity(evidenceCase), receipt: readReceipt(jobId) }, origin);
        return;
      }

      // POST /api/rule/:jobId — hand the referee an evidence case; it rules from
      // the chain's own pins and relays the verdict.
      const ruleMatch = /^\/api\/rule\/(\d+)$/.exec(url.pathname);
      if (method === 'POST' && ruleMatch) {
        if (refuseAdmin()) return;
        const jobId = Number(ruleMatch[1]);
        const body = (await readBody(request)) as { case?: EvidenceCase; relay?: boolean };
        const evidenceCase = body.case ?? readCase(jobId) ?? undefined;
        if (evidenceCase === undefined) {
          send(response, 400, { error: 'bad_request', message: 'no evidence case in the body and none on file' }, origin);
          return;
        }
        const problems = caseIntegrity(evidenceCase);
        if (problems.length > 0) {
          send(response, 422, { error: 'inconsistent_case', problems }, origin);
          return;
        }
        try {
          const result = await adjudicate({ escrow, jobId, evidenceCase, relay: body.relay !== false });
          stats.rulings += 1;
          appendActivity({
            at: new Date().toISOString(),
            jobId,
            actor: 'arbiter',
            action: `ruled ${result.ruling.sellerAwardBps / 100}% to the seller by rule`,
            tx: result.tx?.hash ?? null,
          });
          send(response, 200, result, origin);
        } catch (error) {
          if (error instanceof RefusalError) send(response, 409, { error: 'refused', reasons: error.reasons }, origin);
          else send(response, 502, { error: 'failed', message: errorText(error) }, origin);
        }
        return;
      }

      if (method === 'GET' && url.pathname === '/api/receipts') {
        send(response, 200, { receipts: listReceipts() }, origin);
        return;
      }

      if (method === 'GET' && url.pathname === '/api/activity') {
        send(response, 200, { activity: (await import('./store.js')).readActivity() }, origin);
        return;
      }

      send(
        response,
        404,
        {
          error: 'not_found',
          message:
            'GET /health, /api/config, /api/snapshot, /api/jobs, /api/jobs/:id, /api/cases, /api/cases/:id, /api/receipts, /api/activity, /api/mandate, /paid/rule-analysis, /facilitator/supported; POST /api/jobs, /api/jobs/:id/{deliver,accept,dispute,respond,withdraw}, /api/rule/:id, /api/mandate, /api/mandate/{revoke,close,pay}, /api/faucet, /api/faucet/friendbot, /api/relay, /api/pair, /api/pair/:code/{complete,cancel}, /facilitator/{verify,settle}',
        },
        origin,
      );
    } catch (error) {
      send(response, 400, { error: 'bad_request', message: errorText(error) }, origin);
    }
  });

  const port = options.port ?? cfg.port;
  server.listen(port, cfg.host, () => {
    console.log(
      `[engine] API on http://${cfg.host}:${port}${cfg.publicUrl ? ` (public URL ${cfg.publicUrl})` : ''} (contract ${cfg.contractId}; ${hosted ? 'hosted mode: buyer-key routes need x-engine-token' : 'local mode'})`,
    );
  });
  return server;
}

// Start only when run directly (`npm run server`); importing this module (the
// mandate demo does, to host the paid endpoint in-process) starts nothing.
const isMain = process.argv[1] ? pathToFileURL(process.argv[1]).href === import.meta.url : false;
if (isMain) {
  ensureStore();
  const cfg = loadConfig();
  const escrow = new Escrow(cfg);
  startServer(escrow, cfg);
}
