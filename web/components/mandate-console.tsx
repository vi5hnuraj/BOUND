'use client';

import { useEffect, useState } from 'react';
import { Account, Asset, BASE_FEE, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { basicNodeSigner, type AssembledTransaction, type Result as ContractResult } from '@stellar/stellar-sdk/contract';

import { Client as MandateClient } from '@/lib/mandate-bindings';
import { passkeyKit, relayPayloadFromAssembled, relayPayloadFromXdr, relayToEngine } from '@/lib/passkey';
import { engineError, engineUnreachable } from '@/lib/engine';
import { txUrl } from '@/lib/format';

import { Icon } from './icons';
import { ArrowUpRight, Chip, Hash } from './ui';

/// The browser side of the agent mandate: "give an agent a key".
///
/// No wallet extension and no seed phrase. Two owner kinds:
/// - Passkey (default): the browser registers a WebAuthn passkey (Touch ID,
///   Face ID, security key). The passkey controls a Passkey Kit smart account
///   (a C… contract). Each mandate call is signed by the passkey in the browser
///   and submitted by the engine fee relayer, which pays the fee.
/// - Device key (fallback): the tab makes an owner key; Stellar Friendbot
///   gives it XLM, the engine faucet gives it Testnet USDC, and the browser
///   signs and sends the mandate calls itself.
/// 02 the agent makes its own Stellar key in this tab (secret shown once);
/// 03 the browser signs `set_mandate` (limits: budget, per-job cap, daily cap,
///    seller, expiry); 04 the mandate contract enforces the limits; revoke in
///    one tap and the unspent budget comes back to the owner account. Every
///    step is a real Testnet transaction with a hash.

/// The mandate as the engine returns it (normalizeMandate in engine/src/mandate.ts).
type ChainMandate = {
  principal: string;
  agent: string;
  allowedSeller: string | null;
  perJobCap: string;
  perDayCap: string;
  totalBudget: string;
  spent: string;
  daySpent: string;
  dayStartedAt: number;
  expiresAt: number;
  createdAt: number;
  revoked: boolean;
};

type Live = {
  configured?: boolean;
  contractId?: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  usdcIssuer?: string;
  version?: string;
  agent?: string;
  principal?: string;
  active?: boolean;
  remaining?: string;
  remainingToday?: string;
  mandate?: ChainMandate | null;
  message?: string;
  error?: string;
};

type Cfg = { contractId: string; rpcUrl: string; networkPassphrase: string; usdcIssuer: string };

type Notice = { label: string; tx: string; extra?: string };
type Funded = { usdc: string; usdcTx: string; trustTx: string };
type Owner =
  | { kind: 'device'; keypair: Keypair }
  | { kind: 'passkey'; contractId: string; keyId: string };

/// A pairing request from the engine (engine/src/pairs.ts). An agent asks with
/// a short code; the owner opens /agents/pair/<CODE> and approves with a passkey.
type Pair = {
  code: string;
  agent: string;
  name: string;
  role: string;
  totalBudget: string;
  perJobCap: string;
  perDayCap: string;
  expiresInSeconds: number;
  allowedSeller: string | null;
  status: 'pending' | 'approved' | 'cancelled' | 'expired';
  requestExpiresAt: string;
  tx?: string;
  principal?: string;
};

const G_ADDRESS = /^G[A-Z2-7]{55}$/;
const FIELD = 'flex flex-col gap-2 text-[14px] text-fg-2';
const OWNER_STORE = 'bound.owner.secret';
const HORIZON_TESTNET = 'https://horizon-testnet.stellar.org';

/// Contract error names by code (contracts/agent_mandate/src/error.rs). The
/// browser gets the raw simulation text (`HostError: Error(Contract, #12)`), so
/// the console maps the code to a plain-language message itself.
const ERROR_NAMES: Record<string, string> = {
  '1': 'MandateExists',
  '2': 'MandateMissing',
  '3': 'NotPrincipal',
  '4': 'AgentIsPrincipal',
  '5': 'InvalidCap',
  '6': 'InvalidBudget',
  '7': 'CapAboveBudget',
  '8': 'ExpiryInPast',
  '9': 'MandateRevoked',
  '10': 'MandateExpired',
  '11': 'AmountInvalid',
  '12': 'AbovePerJobCap',
  '13': 'BudgetExceeded',
  '14': 'SellerNotAllowed',
  '15': 'ExpiryNotReached',
  '16': 'MathOverflow',
  '17': 'EscrowCallFailed',
  '18': 'EscrowRejected',
  '19': 'InvalidDailyCap',
  '20': 'AboveDailyCap',
};

/// "0.25" → "2500000" (7 decimals), without floating point.
function toUnits(value: string, decimals = 7): string | null {
  const clean = value.trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  if (frac.length > decimals) return null;
  return (BigInt(whole!) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals))).toString();
}

/// "2500000" (units) → "0.25", without floating point.
function fromUnits(units: string, decimals = 7): string {
  const n = BigInt(units);
  const base = 10n ** BigInt(decimals);
  const whole = n / base;
  const frac = (n % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

/// Limits and balances are shown exactly: a 0.015 cap must not read 0.02.
function usdc(units: string | undefined | null): string {
  return units ? fromUnits(units) : '0';
}

function when(unixSeconds: number | undefined | null): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/// Text of a failed simulation or send, including the host error the client
/// keeps in `simulation.error`.
function chainMessage(error: unknown): string {
  const e = error as { message?: string; simulation?: { error?: string }; unwrapErr?: () => unknown } | null;
  const sim = e?.simulation?.error;
  if (sim) return sim;
  if (e && typeof e.unwrapErr === 'function') {
    try {
      const inner = e.unwrapErr() as { message?: string } | null;
      if (inner?.message) return inner.message;
    } catch {
      // ignore
    }
  }
  return e?.message ?? String(error);
}

function friendly(error: unknown, engineUrl: string): string {
  const raw = chainMessage(error);
  const code = /#(\d+)/.exec(raw)?.[1];
  const message = code && ERROR_NAMES[code] ? `${ERROR_NAMES[code]} (#${code}): ${raw}` : raw;
  if (/MandateExists/.test(message)) return 'This agent key already has a live mandate. Use a new key, or revoke the old mandate first.';
  if (/AgentIsPrincipal/.test(message)) return 'The agent key cannot be the principal account.';
  if (/CapAboveBudget|InvalidCap|InvalidBudget|InvalidDailyCap/.test(message)) return `The contract refused these limits: ${message}`;
  if (/ExpiryInPast/.test(message)) return 'The expiry must be in the future.';
  if (/MandateRevoked/.test(message)) return 'This mandate is already closed.';
  if (/MandateExpired/.test(message)) return 'This mandate has expired. Close it to return the unspent budget.';
  if (/NotPrincipal/.test(message)) return 'Only the principal (your owner key) can revoke this mandate.';
  if (/trustline/i.test(message)) return 'The owner account needs a USDC trustline first. Press "Fund from testnet faucet" again.';
  if (/^relay |engine\/\.env|not the Bound engine/i.test(message)) return message.slice(0, 300);
  if (/Could not resolve a wallet/i.test(message)) {
    return 'This browser has no smart account for that passkey. Pick another passkey, or create a new passkey owner.';
  }
  if (/NotAllowedError|timed out|abort|passkey|WebAuthn|credential/i.test(message)) {
    const where = window.location.protocol === 'https:' ? '' : ' (passkeys need http://localhost:3000, not 127.0.0.1)';
    return `The passkey prompt was cancelled or timed out. Press the button again and approve with your passkey${where}.`;
  }
  if (/not readable yet|not visible yet/i.test(message)) return 'The faucet is still funding the account. Try again in a moment.';
  if (/fetch failed|Failed to fetch|ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(message)) {
    return engineUnreachable(engineUrl);
  }
  if (/insufficient/i.test(message)) return 'The faucet account does not have enough Testnet USDC right now. Use a smaller budget, or run the engine mandate demo to refill.';
  return message.slice(0, 300);
}

export function MandateConsole({
  engineUrl,
  defaultSeller,
  defaultAgent,
  pairCode,
}: {
  engineUrl: string;
  defaultSeller: string;
  defaultAgent: string;
  pairCode?: string;
}) {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [mode, setMode] = useState<'passkey' | 'device'>('passkey');
  const [canPasskey, setCanPasskey] = useState(true);
  const [funded, setFunded] = useState<Funded | null>(null);
  const [agentAddr, setAgentAddr] = useState(defaultAgent);
  const [agentSecret, setAgentSecret] = useState('');
  const [copied, setCopied] = useState<'owner' | 'key' | 'secret' | 'link' | null>(null);
  const [totalBudget, setTotalBudget] = useState('0.04');
  const [perJobCap, setPerJobCap] = useState('0.02');
  const [perDayCap, setPerDayCap] = useState('0.02');
  const [expiryMinutes, setExpiryMinutes] = useState('30');
  const [allowedSeller, setAllowedSeller] = useState(defaultSeller);
  const [busy, setBusy] = useState<'owner' | 'fund' | 'key' | 'approve' | 'revoke' | 'read' | 'pair' | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [pairLink, setPairLink] = useState<string | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const ownerAddress = owner ? (owner.kind === 'device' ? owner.keypair.publicKey() : owner.contractId) : '';
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [cfg, setCfg] = useState<Cfg | null>(null);

  // Restore the device key of this tab session and use passkeys only where
  // WebAuthn can work (localhost or https). No network call here.
  useEffect(() => {
    const secure = window.location.protocol === 'https:' || window.location.hostname === 'localhost';
    setCanPasskey(secure);
    if (!secure) setMode('device');
    try {
      const saved = sessionStorage.getItem(OWNER_STORE);
      if (saved) {
        setOwner({ kind: 'device', keypair: Keypair.fromSecret(saved) });
        setMode('device');
      }
    } catch {
      // no saved owner key in this tab
    }
  }, []);

  // A pair link (/agents/pair/<CODE>) loads the agent's ask and fills the form.
  useEffect(() => {
    if (pairCode) void loadPair(pairCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairCode]);

  async function loadPair(code: string) {
    setPairError(null);
    try {
      const response = await fetch(`${engineUrl}/api/pair/${encodeURIComponent(code)}`, { cache: 'no-store' });
      const body = (await response.json().catch(() => ({}))) as { pair?: Pair; message?: string; error?: string };
      if (!response.ok || !body.pair) throw new Error(engineError(engineUrl, response.status, body));
      const ask = body.pair;
      setPair(ask);
      setAgentAddr(ask.agent);
      setTotalBudget(ask.totalBudget);
      setPerDayCap(ask.perDayCap);
      setPerJobCap(ask.perJobCap);
      setAllowedSeller(ask.allowedSeller ?? '');
      setExpiryMinutes(String(Math.max(1, Math.round(ask.expiresInSeconds / 60))));
      setAgentSecret('');
      setLive(null);
      setNotice(null);
    } catch (cause) {
      setPair(null);
      setPairError(friendly(cause, engineUrl));
    }
  }

  /// Ask for a key: create a pairing request for the agent key above with the
  /// limits in the form, and show the link the owner opens to approve.
  async function askForKey() {
    if (!validAgent || !validLimits) return;
    setBusy('pair');
    setError(null);
    setPairError(null);
    try {
      const response = await fetch(`${engineUrl}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agent: agentAddr.trim(),
          name: 'Agent',
          role: 'agent',
          totalBudget: totalBudget.trim(),
          perDayCap: perDayCap.trim(),
          perJobCap: perJobCap.trim(),
          expiresInSeconds: Math.round(minutes * 60),
          allowedSeller: seller || null,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { pair?: Pair; message?: string; error?: string };
      if (!response.ok || !body.pair) throw new Error(engineError(engineUrl, response.status, body));
      setPair(body.pair);
      setPairLink(`${window.location.origin}/agents/pair/${body.pair.code}`);
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  const validAgent = G_ADDRESS.test(agentAddr.trim());
  const budgetUnits = toUnits(totalBudget);
  const jobUnits = toUnits(perJobCap);
  const dayUnits = toUnits(perDayCap);
  const minutes = Number(expiryMinutes);
  const seller = allowedSeller.trim();
  const validAmounts =
    budgetUnits !== null &&
    jobUnits !== null &&
    dayUnits !== null &&
    BigInt(jobUnits) > 0n &&
    BigInt(jobUnits) <= BigInt(dayUnits) &&
    BigInt(dayUnits) <= BigInt(budgetUnits);
  // What stops these limits from being signed, or null. The seller is optional,
  // as it is in the contract: an ask without one leaves the field empty.
  const limitsProblem = !validAmounts
    ? 'Use positive amounts with per job ≤ per day ≤ total budget.'
    : !(Number.isFinite(minutes) && minutes >= 1)
      ? 'Set an expiry of at least 1 minute.'
      : seller !== '' && !G_ADDRESS.test(seller)
        ? 'The allowed seller must be a full Stellar address: G and 55 more characters.'
        : null;
  const validLimits = limitsProblem === null;
  // A pair request can be approved once, and only while it is open.
  const pairClosed = pair !== null && pair.status !== 'pending' && pair.agent === agentAddr.trim();

  async function copy(value: string, which: 'owner' | 'key' | 'secret' | 'link') {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // clipboard may be unavailable; the value is still selectable
    }
  }

  function switchMode(next: 'passkey' | 'device') {
    setMode(next);
    setOwner(null);
    setFunded(null);
    setLive(null);
    setNotice(null);
    setError(null);
  }

  /// Forget the owner of this tab, so the next one can be a passkey or a device key.
  function resetOwner() {
    switchMode(mode);
    try {
      sessionStorage.removeItem(OWNER_STORE);
    } catch {
      // nothing was stored
    }
  }

  /// Device-key owner: a Stellar keypair made in this tab (stored in session
  /// storage for the tab session).
  function createOwner() {
    const pair = Keypair.random();
    setOwner({ kind: 'device', keypair: pair });
    setFunded(null);
    setLive(null);
    setNotice(null);
    setError(null);
    try {
      sessionStorage.setItem(OWNER_STORE, pair.secret());
    } catch {
      // sessionStorage may be unavailable; the key still lives in memory
    }
  }

  /// Passkey owner: register a WebAuthn passkey, deploy a Passkey Kit smart
  /// account (the engine relayer submits and pays the fee), and connect it.
  async function createPasskeyOwner() {
    setBusy('owner');
    setError(null);
    setNotice(null);
    try {
      const config = await getCfg();
      const kit = passkeyKit({ rpcUrl: config.rpcUrl, networkPassphrase: config.networkPassphrase });
      const created = await kit.createWallet('Bound agent mandate', 'Bound owner');
      const payload = relayPayloadFromXdr(created.signedTx, config.networkPassphrase);
      const relayed = await relayToEngine(engineUrl, payload);
      await kit.confirmWalletCreation(created, relayed.hash);
      const connected = await kit.connectWallet({ keyId: created.keyIdBase64 });
      const contractId = connected.contractId || created.contractId;
      setOwner({ kind: 'passkey', contractId, keyId: created.keyIdBase64 });
      setFunded(null);
      setLive(null);
      setNotice({
        label: 'Passkey wallet deployed on Testnet: the relayer paid the fee',
        tx: relayed.hash,
        extra: `Your smart account ${contractId} is controlled by your passkey. No seed phrase, no extension.`,
      });
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  /// Come back to a passkey owner after a reload or in a new tab. The kit keeps
  /// the account address in this browser; the passkey proves who owns it.
  async function reconnectPasskeyOwner() {
    setBusy('owner');
    setError(null);
    setNotice(null);
    try {
      const config = await getCfg();
      const kit = passkeyKit({ rpcUrl: config.rpcUrl, networkPassphrase: config.networkPassphrase });
      const connected = await kit.connectWallet();
      setOwner({ kind: 'passkey', contractId: connected.contractId, keyId: connected.keyIdBase64 });
      setFunded(null);
      setLive(null);
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  function createKey() {
    const pair = Keypair.random();
    setAgentAddr(pair.publicKey());
    setAgentSecret(pair.secret());
    setLive(null);
    setNotice(null);
    setError(null);
  }

  async function getCfg(): Promise<Cfg> {
    if (cfg) return cfg;
    const response = await fetch(`${engineUrl}/api/mandate`, { cache: 'no-store' });
    const body = (await response.json().catch(() => ({}))) as Live;
    if (!response.ok || !body.contractId || !body.rpcUrl || !body.networkPassphrase || !body.usdcIssuer) {
      throw new Error(engineError(engineUrl, response.status, body));
    }
    const next: Cfg = {
      contractId: body.contractId,
      rpcUrl: body.rpcUrl,
      networkPassphrase: body.networkPassphrase,
      usdcIssuer: body.usdcIssuer,
    };
    setCfg(next);
    return next;
  }

  async function fetchState(agent: string): Promise<Live> {
    const query = G_ADDRESS.test(agent) ? `?agent=${agent}` : '';
    const response = await fetch(`${engineUrl}/api/mandate${query}`, { cache: 'no-store' });
    const body = (await response.json().catch(() => ({}))) as Live;
    if (!response.ok) throw new Error(engineError(engineUrl, response.status, body));
    if (body.contractId && body.rpcUrl && body.networkPassphrase && body.usdcIssuer) {
      setCfg({ contractId: body.contractId, rpcUrl: body.rpcUrl, networkPassphrase: body.networkPassphrase, usdcIssuer: body.usdcIssuer });
    }
    setLive(body);
    return body;
  }

  async function readChain(agent = agentAddr.trim()) {
    setBusy('read');
    setError(null);
    try {
      await fetchState(agent);
    } catch (cause) {
      setLive(null);
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  /// Build a mandate client whose signer is the owner key in this tab. The
  /// browser signs the transaction and the auth entries; nothing is signed by
  /// the engine.
  function mandateClient(ownerKey: Keypair, config: Cfg): MandateClient {
    const signer = basicNodeSigner(ownerKey, config.networkPassphrase);
    return new MandateClient({
      contractId: config.contractId,
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      publicKey: ownerKey.publicKey(),
      signTransaction: signer.signTransaction,
      signAuthEntry: signer.signAuthEntry,
    });
  }

  async function sendSigned<T>(
    ownerKey: Keypair,
    config: Cfg,
    build: (client: MandateClient) => Promise<AssembledTransaction<ContractResult<T>>>,
  ): Promise<{ value: T; hash: string }> {
    let assembled: AssembledTransaction<ContractResult<T>>;
    try {
      assembled = await build(mandateClient(ownerKey, config));
    } catch (cause) {
      throw new Error(chainMessage(cause));
    }
    const sent = await assembled.signAndSend();
    const hash = sent.sendTransactionResponse?.hash ?? (sent.assembled?.built ? bytesToHex(sent.assembled.built.hash()) : '');
    const got = sent.getTransactionResponse;
    if (got && got.status !== 'SUCCESS') throw new Error(`Transaction ${hash} failed on chain (status ${got.status}).`);
    const result = sent.result;
    if (result.isErr()) throw new Error(chainMessage(result));
    return { value: result.unwrap() as T, hash };
  }

  /// Sign a mandate call with the passkey in the browser and relay it. The
  /// passkey signs the auth entries; the engine relayer signs the envelope and
  /// pays the fee.
  async function signWithPasskey<T>(
    ownerPasskey: Extract<Owner, { kind: 'passkey' }>,
    config: Cfg,
    build: (client: MandateClient) => Promise<AssembledTransaction<ContractResult<T>>>,
  ): Promise<string> {
    const client = new MandateClient({
      contractId: config.contractId,
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
    });
    let tx: AssembledTransaction<ContractResult<T>>;
    try {
      tx = await build(client);
    } catch (cause) {
      throw new Error(chainMessage(cause));
    }
    const kit = passkeyKit({ rpcUrl: config.rpcUrl, networkPassphrase: config.networkPassphrase });
    await kit.sign(tx);
    const payload = relayPayloadFromAssembled(tx);
    const relayed = await relayToEngine(engineUrl, payload);
    void ownerPasskey;
    return relayed.hash;
  }

  /// Fund the owner account. Device key: XLM from Stellar Friendbot, the USDC
  /// trustline signed in this tab, then 0.05 Testnet USDC from the engine
  /// faucet. Passkey smart account: 0.05 Testnet USDC straight from the faucet
  /// (a smart account needs no XLM: the relayer pays fees).
  async function fundOwner() {
    if (!owner) return;
    setBusy('fund');
    setError(null);
    setNotice(null);
    try {
      const config = await getCfg();
      const account = ownerAddress;
      const deviceKey = owner.kind === 'device' ? owner.keypair : null;
      if (!deviceKey) {
        const usd = await fetch(`${engineUrl}/api/faucet`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ account }),
        });
        const usdBody = (await usd.json().catch(() => ({}))) as { usdc?: string; usdcTx?: string; message?: string; error?: string };
        if (!usd.ok || !usdBody.usdcTx) throw new Error(usdBody.message ?? usdBody.error ?? `The faucet answered ${usd.status}.`);
        setFunded({ usdc: usdBody.usdc ?? '0', usdcTx: usdBody.usdcTx, trustTx: '' });
        setNotice({
          label: 'Passkey smart account funded from the Testnet faucet',
          tx: usdBody.usdcTx,
          extra: `${usdc(usdBody.usdc)} Testnet USDC sent to your smart account. No XLM needed: the relayer pays fees.`,
        });
        return;
      }
      const fb = await fetch(`${engineUrl}/api/faucet/friendbot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account }),
      });
      const fbBody = (await fb.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!fb.ok) throw new Error(fbBody.message ?? fbBody.error ?? `The faucet answered ${fb.status}.`);

      const accRes = await fetch(`${HORIZON_TESTNET}/accounts/${account}`);
      if (!accRes.ok) throw new Error('Friendbot funded the account but it is not visible yet. Try again in a moment.');
      const accJson = (await accRes.json()) as { sequence: string; balances: { asset_code?: string; asset_issuer?: string }[] };
      const hasTrust = accJson.balances.some((b) => b.asset_code === 'USDC' && b.asset_issuer === config.usdcIssuer);
      let trustTx = '';
      if (!hasTrust) {
        const tx = new TransactionBuilder(new Account(account, accJson.sequence), {
          fee: BASE_FEE,
          networkPassphrase: config.networkPassphrase,
        })
          .addOperation(Operation.changeTrust({ asset: new Asset('USDC', config.usdcIssuer) }))
          .setTimeout(60)
          .build();
        tx.sign(deviceKey);
        const sub = await fetch(`${HORIZON_TESTNET}/transactions`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'tx=' + encodeURIComponent(tx.toXDR()),
        });
        const subBody = (await sub.json().catch(() => ({}))) as { hash?: string; extras?: unknown };
        if (!sub.ok) {
          const text = JSON.stringify(subBody);
          if (!/op_already_exists|already exists/i.test(text)) throw new Error(`Could not add the USDC trustline: ${text.slice(0, 200)}`);
        } else {
          trustTx = subBody.hash ?? '';
        }
      }

      const usd = await fetch(`${engineUrl}/api/faucet`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account }),
      });
      const usdBody = (await usd.json().catch(() => ({}))) as { usdc?: string; usdcTx?: string; message?: string; error?: string };
      if (!usd.ok || !usdBody.usdcTx) throw new Error(usdBody.message ?? usdBody.error ?? `The faucet answered ${usd.status}.`);
      setFunded({ usdc: usdBody.usdc ?? '0', usdcTx: usdBody.usdcTx, trustTx });
      setNotice({
        label: 'Owner account funded from the Testnet faucet',
        tx: usdBody.usdcTx,
        extra: `${usdc(usdBody.usdc)} Testnet USDC + XLM from Stellar Friendbot. The USDC trustline was signed in this browser.`,
      });
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    if (!owner || !validAgent || !validLimits || pairClosed) return;
    setBusy('approve');
    setError(null);
    setNotice(null);
    try {
      const config = await getCfg();
      const agent = agentAddr.trim();
      const expiresAt = Math.floor(Date.now() / 1000) + Math.round(minutes * 60);
      const args = {
        principal: ownerAddress,
        agent,
        per_job_cap: BigInt(jobUnits!),
        per_day_cap: BigInt(dayUnits!),
        total_budget: BigInt(budgetUnits!),
        expires_at: BigInt(expiresAt),
        allowed_seller: seller || undefined,
      };
      const hash =
        owner.kind === 'device'
          ? (await sendSigned<unknown>(owner.keypair, config, (client) => client.set_mandate(args))).hash
          : await signWithPasskey(owner, config, (client) => client.set_mandate(args));
      await fetchState(agent).catch(() => null);
      if (pair && pair.status === 'pending') {
        try {
          const done = await fetch(`${engineUrl}/api/pair/${pair.code}/complete`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tx: hash, principal: ownerAddress }),
          });
          const doneBody = (await done.json().catch(() => ({}))) as { pair?: Pair; message?: string; error?: string };
          if (!done.ok || !doneBody.pair) throw new Error(doneBody.message ?? doneBody.error ?? `The engine answered ${done.status}.`);
          setPair(doneBody.pair);
        } catch (cause) {
          setPairError(`The mandate is on chain, but the pair request could not be marked approved: ${friendly(cause, engineUrl)}`);
        }
      }
      setNotice({
        label: `Mandate approved on chain: signed in your browser with your ${owner.kind === 'passkey' ? 'passkey' : 'owner key'}`,
        tx: hash,
        extra: `${usdc(budgetUnits)} USDC budget · ${usdc(dayUnits)} USDC per day · ${usdc(jobUnits)} USDC per job`,
      });
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  async function revoke() {
    if (!owner) return;
    const agent = live?.agent ?? agentAddr.trim();
    if (!G_ADDRESS.test(agent)) return;
    setBusy('revoke');
    setError(null);
    setNotice(null);
    try {
      const config = await getCfg();
      const args = { principal: ownerAddress, agent };
      // The contract returns the unspent it just sent back. The device path
      // reads that exact number from the transaction result; the passkey path
      // re-reads the mandate first, so the figure reflects any spend through
      // the mandate since the last read instead of a stale one.
      let hash: string;
      let returned: string | null = null;
      if (owner.kind === 'device') {
        const sent = await sendSigned<bigint>(owner.keypair, config, (client) => client.revoke(args));
        hash = sent.hash;
        returned = sent.value.toString();
      } else {
        returned = (await fetchState(agent).catch(() => null))?.remaining ?? live?.remaining ?? null;
        hash = await signWithPasskey(owner, config, (client) => client.revoke(args));
      }
      await fetchState(agent).catch(() => null);
      setNotice({
        label: `Mandate revoked: signed in your browser with your ${owner.kind === 'passkey' ? 'passkey' : 'owner key'}; unspent budget returned to your owner account`,
        tx: hash,
        extra:
          returned !== null
            ? `${usdc(returned)} USDC came back to your owner account`
            : 'The unspent budget came back to your owner account',
      });
    } catch (cause) {
      setError(friendly(cause, engineUrl));
    } finally {
      setBusy(null);
    }
  }

  const mandate = live?.mandate ?? null;
  const active = Boolean(live?.active);
  const isMyMandate = Boolean(owner && mandate && mandate.principal === ownerAddress);
  const statusChip = !mandate
    ? null
    : mandate.revoked
      ? 'closed'
      : live?.active
        ? 'active'
        : Date.now() / 1000 > mandate.expiresAt
          ? 'expired'
          : 'inactive';

  return (
    <div className="flex flex-col gap-5">
      {pair ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-ref-dim bg-ink-2 p-4 text-[14px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-ref">
              Pair request {pair.code} <span className="text-fg-3">· {pair.status}</span>
            </p>
            <Chip tone={pair.status === 'approved' ? 'ref' : pair.status === 'pending' ? 'pip' : 'plain'}>{pair.status}</Chip>
          </div>
          <p className="text-fg-2">
            {pair.name} ({pair.role}) asks for a key. Agent key <span className="font-mono text-[12.5px]">{pair.agent}</span>.
            Limits: {pair.totalBudget} USDC budget, {pair.perDayCap} per day, {pair.perJobCap} per job, expires in{' '}
            {Math.max(1, Math.round(pair.expiresInSeconds / 60))} min{pair.allowedSeller ? `, only seller ${pair.allowedSeller.slice(0, 6)}…` : ''}.
          </p>
          {pair.status === 'pending' ? (
            <p className="text-fg-3">
              The form below is filled from the request. Create and fund an owner account, then approve: your passkey signs
              the on-chain call. The request is open until {new Date(pair.requestExpiresAt).toISOString().replace('T', ' ').slice(0, 16)} UTC.
            </p>
          ) : null}
          {pair.status === 'approved' && pair.tx ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Hash value={pair.tx} kind="tx" head={10} tail={6} />
              <a className="link inline-flex items-center gap-1 self-start" href={txUrl(pair.tx)} target="_blank" rel="noreferrer">
                Open on Stellar Expert <ArrowUpRight />
              </a>
            </div>
          ) : null}
          {pair.status === 'cancelled' || pair.status === 'expired' ? (
            <p className="text-fg-3">This request is {pair.status}. The agent can ask again for a new code.</p>
          ) : null}
        </div>
      ) : null}
      {pairError ? (
        <p role="alert" className="rounded-2xl border border-fail-dim bg-ink-2 px-4 py-3.5 text-[14px] leading-relaxed text-fail">
          {pairError}
        </p>
      ) : null}
      <div className="mesh gap-px sm:grid-cols-2 xl:grid-cols-4">
        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">01</span>
            <h3 className="h3">Your owner account</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            No wallet extension and no seed phrase. A passkey (Touch ID, Face ID or a security key) controls a smart
            account on Stellar. The browser signs each mandate call with the passkey and the engine relayer pays the fee.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`btn btn-sm ${mode === 'passkey' ? 'btn-ref' : ''}`}
              onClick={() => switchMode('passkey')}
              disabled={busy !== null || owner !== null}
            >
              Passkey
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === 'device' ? 'btn-ref' : ''}`}
              onClick={() => switchMode('device')}
              disabled={busy !== null || owner !== null}
            >
              Device key
            </button>
          </div>
          {!owner ? (
            mode === 'passkey' ? (
              <>
                <button type="button" className="btn btn-sm self-start" onClick={() => void createPasskeyOwner()} disabled={busy !== null || !canPasskey}>
                  <Icon name="key" className="h-4 w-4" />
                  {busy === 'owner' ? 'Waiting for your passkey…' : 'Create passkey owner'}
                </button>
                {canPasskey ? (
                  <button
                    type="button"
                    className="link inline-flex cursor-pointer items-center self-start text-left text-[13.5px]"
                    onClick={() => void reconnectPasskeyOwner()}
                    disabled={busy !== null}
                  >
                    Use my existing passkey
                  </button>
                ) : null}
                <p className="text-[13px] leading-relaxed text-fg-3">
                  {canPasskey
                    ? 'Your browser asks for a passkey. The passkey makes a smart account (a C… contract); the engine relayer submits the deploy and pays the fee.'
                    : 'Passkeys need http://localhost:3000 (or https). Open the page on localhost, or use a device key.'}
                </p>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-sm self-start" onClick={createOwner} disabled={busy !== null}>
                  <Icon name="key" className="h-4 w-4" />
                  Create device key
                </button>
                <p className="text-[13px] leading-relaxed text-fg-3">
                  The tab makes a Stellar owner key (kept in this session). It is signed in the browser and pays its own fees
                  with XLM from Friendbot.
                </p>
              </>
            )
          ) : (
            <>
              <label className={FIELD}>
                {owner.kind === 'passkey' ? 'Passkey smart account (your account)' : 'Device public key (your account)'}
                <input className="input font-mono !text-[12.5px]" aria-label="Owner public key" readOnly value={ownerAddress} spellCheck={false} />
              </label>
              <div className="flex flex-wrap gap-2.5">
                <button type="button" className="btn btn-sm" onClick={() => void copy(ownerAddress, 'owner')}>
                  {copied === 'owner' ? 'Address copied' : 'Copy owner address'}
                </button>
                {!funded ? (
                  <button type="button" className="btn btn-sm btn-ref" onClick={() => void fundOwner()} disabled={busy !== null}>
                    {busy === 'fund' ? 'Funding…' : 'Fund from testnet faucet'}
                  </button>
                ) : null}
                <button type="button" className="btn btn-sm" onClick={resetOwner} disabled={busy !== null}>
                  New owner
                </button>
              </div>
              {funded ? (
                <p className="text-[13px] leading-relaxed text-fg-3">
                  Funded: {usdc(funded.usdc)} Testnet USDC (tx <Hash value={funded.usdcTx} kind="tx" head={8} tail={6} />)
                  {owner.kind === 'device' ? ' + XLM from Friendbot.' : '.'}
                </p>
              ) : (
                <p className="text-[13px] leading-relaxed text-fg-3">
                  {owner.kind === 'passkey'
                    ? 'The faucet sends 0.05 Testnet USDC to your smart account. No XLM needed: the relayer pays fees.'
                    : 'The faucet gives XLM from Stellar Friendbot and 0.05 Testnet USDC from the recorded buyer account. The browser adds the USDC trustline itself.'}
                </p>
              )}
            </>
          )}
        </section>

        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">02</span>
            <h3 className="h3">The agent asks</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            The key is made in this browser tab. The private key is shown once and never sent to the engine or the chain.
          </p>
          <button type="button" className="btn btn-sm self-start" onClick={createKey} disabled={busy !== null}>
            <Icon name="key" className="h-4 w-4" />
            Create agent key
          </button>
          <label className={FIELD}>
            Agent public key
            <input
              className="input font-mono !text-[12.5px]"
              aria-label="Agent public key"
              value={agentAddr}
              onChange={(event) => {
                setAgentAddr(event.target.value.trim());
                setAgentSecret('');
              }}
              placeholder="G…"
              spellCheck={false}
            />
          </label>
          {agentSecret ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-pip-dim bg-ink-2 p-4">
              <p className="text-[13px] font-medium text-pip">Save the agent secret key now. It is not stored anywhere.</p>
              <code className="break-all font-mono text-[12px] text-fg-2">{agentSecret}</code>
              <button type="button" className="btn btn-sm self-start" onClick={() => void copy(agentSecret, 'secret')}>
                {copied === 'secret' ? 'Copied' : 'Copy secret key'}
              </button>
            </div>
          ) : null}
          {validAgent ? (
            <button type="button" className="link inline-flex cursor-pointer items-center gap-1 self-start text-[13.5px]" onClick={() => void copy(agentAddr.trim(), 'key')}>
              {copied === 'key' ? 'Address copied' : 'Copy agent address'}
            </button>
          ) : null}
          {validAgent && validLimits ? (
            <button type="button" className="btn btn-sm h-auto min-h-[38px] max-w-full self-start whitespace-normal py-2 leading-snug" onClick={() => void askForKey()} disabled={busy !== null}>
              {busy === 'pair' ? 'Asking…' : 'Ask for a key (get a pair link)'}
            </button>
          ) : null}
          {pairLink ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3 text-[13px]">
              <p className="text-fg-2">Send this link to the owner. They open it and approve with their passkey:</p>
              <a className="link break-all font-mono text-[12px]" href={pairLink}>{pairLink}</a>
              <button type="button" className="btn btn-sm self-start" onClick={() => void copy(pairLink, 'link')}>
                {copied === 'link' ? 'Link copied' : 'Copy pair link'}
              </button>
            </div>
          ) : null}
        </section>

        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">03</span>
            <h3 className="h3">You approve with limits</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            One on-chain call authorizes that key: a total budget, a daily cap, a per-job cap, one allowed seller and an
            expiry. USDC leaves your owner account and sits in the mandate contract.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={FIELD}>
              Total budget (USDC)
              <input className="input num" aria-label="Total budget" value={totalBudget} onChange={(event) => setTotalBudget(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Per day (USDC)
              <input className="input num" aria-label="Per day cap" value={perDayCap} onChange={(event) => setPerDayCap(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Per job (USDC)
              <input className="input num" aria-label="Per job cap" value={perJobCap} onChange={(event) => setPerJobCap(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Expires in (minutes)
              <input className="input num" aria-label="Expires in minutes" value={expiryMinutes} onChange={(event) => setExpiryMinutes(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" />
            </label>
          </div>
          <label className={FIELD}>
            Allowed seller (empty means any)
            <input className="input font-mono !text-[12.5px]" aria-label="Allowed seller" value={allowedSeller} onChange={(event) => setAllowedSeller(event.target.value.trim())} spellCheck={false} />
          </label>
          <button
            type="button"
            className="btn btn-ref h-auto min-h-[46px] max-w-full self-start whitespace-normal py-2.5 leading-snug"
            onClick={() => void approve()}
            disabled={busy !== null || !owner || !validAgent || !validLimits || pairClosed}
          >
            {busy === 'approve' ? 'Signing in your browser…' : 'Approve: sign with your owner key'}
          </button>
          {!owner ? (
            <p className="text-[13px] leading-relaxed text-fg-3">Create and fund your owner account in step 01 first.</p>
          ) : null}
          {limitsProblem ? <p className="text-[13px] leading-relaxed text-fail">{limitsProblem}</p> : null}
          {seller === '' ? (
            <p className="text-[13px] leading-relaxed text-pip">No seller set: this agent may pay any seller, inside the limits above.</p>
          ) : null}
          <p className="text-[13px] leading-relaxed text-fg-3">
            {owner?.kind === 'passkey'
              ? 'Your browser asks for your passkey, signs the set_mandate auth entry, and the engine relayer submits it to Stellar Testnet and pays the fee.'
              : 'Your browser builds set_mandate, signs it with the owner key and sends it to Stellar Testnet. The engine does not sign this call.'}
          </p>
        </section>

        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">04</span>
            <h3 className="h3">The contract enforces it</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            Every call checks the budget, the daily cap, the per-job cap, the allowed seller and the expiry in code. Revoke
            in one tap and the unspent budget comes straight back to your owner account.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className="btn btn-sm" onClick={() => void readChain()} disabled={busy !== null}>
              {busy === 'read' ? 'Reading…' : 'Read live mandate'}
            </button>
            {active && isMyMandate ? (
              <button type="button" className="btn btn-sm" onClick={() => void revoke()} disabled={busy !== null}>
                {busy === 'revoke' ? 'Signing in your browser…' : 'Revoke in one tap'}
              </button>
            ) : null}
          </div>
          {active && mandate && owner && !isMyMandate ? (
            <p className="text-[13px] leading-relaxed text-fg-3">
              This live mandate belongs to another principal. Only its principal can revoke it. Approve a mandate with your
              own owner key first, or read an agent key that your owner account controls.
            </p>
          ) : null}
          {live && live.configured === false ? (
            <p className="text-[14px] leading-relaxed text-pip">{live.message ?? 'The mandate contract is not configured in engine/.env.'}</p>
          ) : null}
          {mandate ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4 text-[14px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {active ? 'Live mandate' : 'Mandate'} <span className="text-fg-3">· v{live?.version ?? '2'}</span>
                </span>
                {statusChip ? <Chip tone={active ? 'ref' : 'plain'}>{statusChip}</Chip> : null}
              </div>
              <dl className="flex flex-col divide-y divide-line">
                {[
                  ['Budget spent', `${usdc(mandate.spent)} / ${usdc(mandate.totalBudget)} USDC`],
                  ['Spent today', `${usdc(mandate.daySpent)} / ${usdc(mandate.perDayCap)} USDC`],
                  ['Remaining today', `${usdc(live?.remainingToday)} USDC`],
                  ['Cap per job', `${usdc(mandate.perJobCap)} USDC`],
                  ['Expires', when(mandate.expiresAt)],
                  ['Principal', mandate.principal],
                  ['Agent key', mandate.agent],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-fg-3">{label}</dt>
                    <dd className="num min-w-0 text-right">{value}</dd>
                  </div>
                ))}
              </dl>
              {live?.contractId ? (
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
                  Contract <Hash value={live.contractId} kind="address" head={10} tail={6} />
                </div>
              ) : null}
            </div>
          ) : live && live.configured !== false ? (
            <p className="text-[14px] leading-relaxed text-fg-3">This agent key has no mandate on chain yet.</p>
          ) : (
            <p className="text-[14px] leading-relaxed text-fg-3">
              Press &ldquo;Read live mandate&rdquo; to read this agent key&apos;s mandate from the chain.
            </p>
          )}
        </section>
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-fail-dim bg-ink-2 px-4 py-3.5 text-[14px] leading-relaxed text-fail">
          {error}
        </p>
      ) : null}

      {notice ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-ref-dim bg-ink-2 p-4 text-[14px]">
          <p className="font-medium text-ref">{notice.label}</p>
          {notice.extra ? <p className="text-fg-2">{notice.extra}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Hash value={notice.tx} kind="tx" head={10} tail={6} />
            <a className="link inline-flex items-center gap-1 self-start" href={txUrl(notice.tx)} target="_blank" rel="noreferrer">
              Open on Stellar Expert <ArrowUpRight />
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
