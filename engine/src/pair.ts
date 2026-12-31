/// Pairing from the agent side.
///
///   npm run pair -- request --agent G... [--name Scout] [--role analyst]
///       [--budget 0.04] [--per-day 0.02] [--per-job 0.02] [--minutes 30]
///       [--seller G...]
///   npm run pair -- status ABCD-EFGH
///   npm run pair -- cancel ABCD-EFGH
///
/// `request` asks the engine for a short pair code, prints the link the owner
/// opens (`/agents/pair/<CODE>`), and waits until the owner approves with a
/// passkey. The approval is the on-chain `set_mandate` call the owner signs.
import { getPair, normalizePairCode } from './pairs.js';
import { loadConfig } from './config.js';

const API = (process.env.ENGINE_PUBLIC_URL?.trim() || `http://127.0.0.1:${process.env.ENGINE_PORT ?? '8787'}`).replace(/\/+$/, '');
const WEB = (process.env.WEB_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');

function arg(args: string[], name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

async function requestAsk(args: string[]): Promise<void> {
  const body = {
    agent: arg(args, 'agent'),
    name: arg(args, 'name') ?? 'Agent',
    role: arg(args, 'role') ?? 'agent',
    totalBudget: arg(args, 'budget') ?? '0.04',
    perDayCap: arg(args, 'per-day') ?? '0.02',
    perJobCap: arg(args, 'per-job') ?? '0.02',
    expiresInSeconds: Number(arg(args, 'minutes') ?? '30') * 60,
    allowedSeller: arg(args, 'seller') ?? null,
  };
  if (!body.agent) throw new Error('usage: npm run pair -- request --agent G... [--budget 0.04 --per-day 0.02 --per-job 0.02 --minutes 30 --seller G...]');
  const response = await fetch(`${API}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as { pair?: { code: string; agent: string; totalBudget: string; perJobCap: string; perDayCap: string; status: string }; message?: string; error?: string };
  if (!response.ok || !json.pair) throw new Error(json.message ?? json.error ?? `engine answered ${response.status}`);
  const pair = json.pair;
  console.log(`\n  Pair code: ${pair.code}`);
  console.log(`  Owner link: ${WEB}/agents/pair/${pair.code}`);
  console.log(`  Ask: ${pair.totalBudget} USDC budget, ${pair.perDayCap} per day, ${pair.perJobCap} per job, agent ${pair.agent}`);
  console.log('\n  Waiting for the owner to approve with a passkey (Ctrl-C to stop) ...');
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const check = await fetch(`${API}/api/pair/${pair.code}`);
    const status = (await check.json().catch(() => ({}))) as { pair?: { status: string; tx?: string; principal?: string } };
    if (!status.pair) continue;
    if (status.pair.status === 'approved') {
      console.log(`\n  Approved. Mandate tx: ${status.pair.tx}`);
      console.log(`  Principal (owner): ${status.pair.principal}`);
      console.log(`  Explorer: https://stellar.expert/explorer/testnet/tx/${status.pair.tx}\n`);
      return;
    }
    if (status.pair.status === 'cancelled' || status.pair.status === 'expired') {
      console.log(`\n  The request is ${status.pair.status}.\n`);
      process.exitCode = 1;
      return;
    }
  }
  console.log('\n  No approval within 15 minutes. The request is still open until its 30-minute limit.\n');
  process.exitCode = 1;
}

async function main(): Promise<void> {
  loadConfig();
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'request') return requestAsk(rest);
  const code = normalizePairCode(rest[0] ?? '');
  if (!code) throw new Error('usage: npm run pair -- request --agent G... | status CODE | cancel CODE');
  if (command === 'status') {
    const pair = getPair(code);
    if (!pair) throw new Error(`no pairing request ${code}`);
    console.log(JSON.stringify(pair, null, 2));
    return;
  }
  if (command === 'cancel') {
    const response = await fetch(`${API}/api/pair/${code}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const json = (await response.json().catch(() => ({}))) as { pair?: { status: string }; message?: string };
    if (!response.ok) throw new Error(json.message ?? `engine answered ${response.status}`);
    console.log(`pair ${code}: ${json.pair?.status}`);
    return;
  }
  throw new Error('usage: npm run pair -- request --agent G... | status CODE | cancel CODE');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
