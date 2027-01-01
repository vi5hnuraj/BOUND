import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Keypair } from '@stellar/stellar-sdk';

export const ENGINE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STORE_DIR = path.join(ENGINE_DIR, 'store');
export const CASES_DIR = path.join(STORE_DIR, 'cases');
export const RECEIPTS_DIR = path.join(STORE_DIR, 'receipts');

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
/// Issuer of the classic Testnet USDC asset behind the USDC SAC. A new Stellar
/// account needs a trustline to this asset before it can hold Testnet USDC.
export const TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

dotenv.config({ path: path.join(ENGINE_DIR, '.env'), quiet: true });

export interface Config {
  networkPassphrase: string;
  rpcUrl: string;
  contractId: string;
  usdcSacId: string;
  usdcDecimals: number;
  port: number;
  host: string;
  origins: string[];
  publicUrl: string | null;
  adminToken: string | null;
  trustProxy: boolean;
  windowSeconds: number;
  faucetIpMax: bigint;
  faucetIpMaxRequests: number;
  faucetDailyMax: bigint;
  relayIpMax: number;
  pairIpMax: number;
  publicJobMax: bigint;
  publicJobIpMax: number;
  publicJobDailyMax: bigint;
  owner: Keypair;
  buyer: Keypair;
  seller: Keypair;
  arbiter: Keypair;
  treasury: Keypair;
}

function req(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`missing required env var ${name} (copy engine/.env.example to engine/.env and fill it in)`);
  }
  return v.trim();
}

function testnetHost(url: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (parsed.protocol !== 'https:') throw new Error(`${name} must use https`);
  if (!/testnet/i.test(parsed.hostname)) {
    throw new Error(`Refusing to run: ${name} (${parsed.hostname}) is not a Stellar Testnet host. This engine is Testnet-only.`);
  }
  return url;
}

function optionalNumber(name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}`);
  }
  return value;
}

function optionalUrl(name: string): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(`${name} must be an http or https URL`);
  return raw.replace(/\/+$/, '');
}

function keypairFromSecret(name: string): Keypair {
  const secret = req(name);
  try {
    return Keypair.fromSecret(secret);
  } catch {
    // Never echo the value: it is a secret key.
    throw new Error(`${name} is not a valid Stellar secret key`);
  }
}

export function loadConfig(): Config {
  const network = (process.env.STELLAR_NETWORK?.trim() || 'testnet').toLowerCase();
  if (network !== 'testnet') {
    throw new Error(`Refusing to run: STELLAR_NETWORK=${network}. This engine is Testnet-only.`);
  }

  const networkPassphrase = req('STELLAR_NETWORK_PASSPHRASE');
  if (networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('Refusing to run: STELLAR_NETWORK_PASSPHRASE is not the Stellar Testnet passphrase. This engine is Testnet-only.');
  }

  const rpcUrl = testnetHost(req('STELLAR_RPC_URL'), 'STELLAR_RPC_URL');

  const contractId = req('ESCROW_CONTRACT_ID');
  if (!/^C[A-Z2-7]{55}$/.test(contractId)) throw new Error('ESCROW_CONTRACT_ID must be a C... contract StrKey');

  const usdcSacId = req('USDC_SAC_ID');
  if (!/^C[A-Z2-7]{55}$/.test(usdcSacId)) throw new Error('USDC_SAC_ID must be a C... contract StrKey');

  const usdcDecimals = Number(process.env.USDC_DECIMALS?.trim() || '7');
  if (!Number.isInteger(usdcDecimals) || usdcDecimals < 0 || usdcDecimals > 18) {
    throw new Error('USDC_DECIMALS must be an integer between 0 and 18');
  }

  const adminTokenRaw = process.env.ENGINE_ADMIN_TOKEN?.trim() ?? '';
  if (adminTokenRaw !== '' && adminTokenRaw.length < 16) {
    throw new Error('ENGINE_ADMIN_TOKEN must be at least 16 characters');
  }
  const amountFromEnv = (name: string, fallback: string): bigint => parseUnits(process.env[name]?.trim() || fallback, usdcDecimals);

  return {
    networkPassphrase,
    rpcUrl,
    contractId,
    usdcSacId,
    usdcDecimals,
    port: Number(process.env.ENGINE_PORT?.trim() || '8787'),
    host: process.env.ENGINE_HOST?.trim() || '127.0.0.1',
    origins: (process.env.ENGINE_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    publicUrl: optionalUrl('ENGINE_PUBLIC_URL'),
    adminToken: adminTokenRaw === '' ? null : adminTokenRaw,
    trustProxy: /^(1|true|yes)$/i.test(process.env.TRUST_PROXY?.trim() ?? ''),
    windowSeconds: optionalNumber('LIMIT_WINDOW_SECONDS', 3600, 10, 7 * 24 * 3600),
    faucetIpMax: amountFromEnv('FAUCET_IP_MAX_USDC', '0.25'),
    faucetIpMaxRequests: optionalNumber('FAUCET_IP_MAX_REQUESTS', 10, 1, 1000),
    faucetDailyMax: amountFromEnv('FAUCET_DAILY_USDC', '2.00'),
    relayIpMax: optionalNumber('RELAY_IP_MAX', 10, 1, 1000),
    pairIpMax: optionalNumber('PAIR_IP_MAX', 10, 1, 1000),
    publicJobMax: amountFromEnv('PUBLIC_JOB_MAX_USDC', '0.05'),
    publicJobIpMax: optionalNumber('PUBLIC_JOB_IP_MAX', 10, 1, 1000),
    publicJobDailyMax: amountFromEnv('PUBLIC_JOB_DAILY_USDC', '2.00'),
    owner: keypairFromSecret('OWNER_SECRET'),
    buyer: keypairFromSecret('BUYER_SECRET'),
    seller: keypairFromSecret('SELLER_SECRET'),
    arbiter: keypairFromSecret('ARBITER_SECRET'),
    treasury: keypairFromSecret('TREASURY_SECRET'),
  };
}

/// Convert token base units to a decimal string, e.g. 50000000n, 7 -> "5.00".
export function formatUnits(value: bigint, decimals: number, places = 2): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = abs % base;
  const fracStr = frac.toString().padStart(decimals, '0').slice(0, places).padEnd(places, '0');
  return `${negative ? '-' : ''}${whole}.${fracStr}`;
}

/// Parse a decimal amount to token base units, e.g. "5" -> 50000000n.
export function parseUnits(value: string, decimals: number): bigint {
  const clean = value.trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) throw new Error(`invalid amount: ${value}`);
  const [whole, frac = ''] = clean.split('.');
  const fracPadded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole!) * 10n ** BigInt(decimals) + BigInt(fracPadded || '0');
}
