import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { adjudicate, RefusalError } from './adjudicate.js';
import { canonicalize, caseIntegrity, hashCanonical, hashText, type Criterion, type EvidenceCase, type JobTerms } from './canonical.js';
import { Escrow } from './chain.js';
import { formatUnits, loadConfig, parseUnits, type Config } from './config.js';
import { appendActivity, ensureStore, listCaseJobIds, listReceipts, readCase, readReceipt, writeCase } from './store.js';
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

function startServer(escrow: Escrow, cfg: Config): void {
  const stats = { rulings: 0, jobsCreated: 0 };

  const server = createServer(async (request, response) => {
    const requestOrigin = request.headers.origin ?? null;
    const origin =
      requestOrigin && (cfg.origins.includes('*') || cfg.origins.includes(requestOrigin)) ? requestOrigin : null;
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
        'access-control-allow-methods': 'GET, POST',
        'access-control-allow-headers': 'content-type',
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
        send(response, 200, { ok: true, network: 'testnet', contractId: cfg.contractId, engine: 'rules', ...stats }, origin);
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
        const created = await escrow.createJob(cfg.buyer, {
          seller,
          amount,
          termsHash,
          deliveryDeadline: t0 + Math.max(60, Number(body.deliveryWindow ?? 7200)),
          reviewWindow: Math.max(30, Number(body.reviewWindow ?? 3600)),
        });
        const jobId = created.value;
        writeFileSync(path.join(CASES_DIR, `job-${jobId}.terms.json`), `${canonicalize(terms)}\n`);
        const funded = await escrow.fund(cfg.buyer, jobId);
        appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'job created and funded through the engine API', tx: funded.hash });
        stats.jobsCreated += 1;
        send(
          response,
          201,
          {
            jobId,
            termsHash,
            amount: amount.toString(),
            state: (await escrow.getJob(jobId)).state,
            transactions: { create: created.hash, fund: funded.hash },
          },
          origin,
        );
        return;
      }

      if (segments[0] === 'api' && segments[1] === 'jobs' && segments[2] && segments.length === 3 && method === 'GET') {
        const jobId = Number(segments[2]);
        const job = await escrow.getJob(jobId);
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
            'GET /health, /api/config, /api/jobs, /api/jobs/:id, /api/cases, /api/cases/:id, /api/receipts, /api/activity; POST /api/jobs, /api/jobs/:id/{deliver,accept,dispute,respond,withdraw}, /api/rule/:id',
        },
        origin,
      );
    } catch (error) {
      send(response, 400, { error: 'bad_request', message: errorText(error) }, origin);
    }
  });

  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`[engine] API on http://127.0.0.1:${cfg.port} (contract ${cfg.contractId})`);
  });
}

ensureStore();
const cfg = loadConfig();
const escrow = new Escrow(cfg);
startServer(escrow, cfg);
