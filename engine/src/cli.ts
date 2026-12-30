import { Escrow } from './chain.js';
import { formatUnits, loadConfig } from './config.js';
import { listReceipts } from './store.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const escrow = new Escrow(cfg);
  const command = process.argv[2] ?? 'status';
  if (command !== 'status') {
    console.log('usage: tsx src/cli.ts status');
    process.exitCode = 1;
    return;
  }
  const chain = await escrow.getConfig();
  console.log(`contract      ${cfg.contractId} (version ${await escrow.version()})`);
  console.log(`next job id   ${await escrow.nextJobId()}`);
  console.log(`fees          platform ${Number(chain.platform_fee_bps) / 100}% · arbitration ${Number(chain.arbitration_fee_bps) / 100}% (floor ${formatUnits(BigInt(chain.arbitration_fee_floor), cfg.usdcDecimals)} USDC)`);
  console.log(`caps          max job ${formatUnits(BigInt(chain.max_job_amount), cfg.usdcDecimals)} USDC · max open ${formatUnits(BigInt(chain.max_open_value), cfg.usdcDecimals)} USDC · paused ${String(chain.new_jobs_paused)}`);
  console.log(`open value    ${formatUnits(BigInt(chain.open_value), cfg.usdcDecimals)} USDC`);
  console.log(`protocol cut  ${Number(chain.protocol_cut_bps) / 100}% · referral share ${Number(chain.referral_share_bps) / 100}%`);
  for (const [name, kp] of [
    ['buyer', cfg.buyer],
    ['seller', cfg.seller],
    ['arbiter', cfg.arbiter],
    ['treasury', cfg.treasury],
  ] as const) {
    const bal = await escrow.balanceOf(kp.publicKey());
    const credits = await escrow.getCredits(kp.publicKey());
    console.log(`${name.padEnd(13)} ${kp.publicKey()}  wallet ${formatUnits(bal, cfg.usdcDecimals)} USDC · pull credit ${formatUnits(credits, cfg.usdcDecimals)} USDC`);
  }
  console.log(`escrow wallet ${formatUnits(await escrow.balanceOf(cfg.contractId), cfg.usdcDecimals)} USDC`);
  for (const receipt of listReceipts()) {
    console.log(`job ${String(receipt.jobId).padStart(3)}  ${String(receipt.flow).padEnd(8)} ${String(receipt.state).padEnd(9)} ${String(receipt.amount)} USDC  ${String(receipt.title)}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
