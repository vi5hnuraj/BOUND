# AGENTS.md — how to build, run and verify Bound

This file is for judges and for AI agents that clone the repository. Setup, commands, and the one command that starts the demo are below.

## One command to see the product

```bash
cd web && npm install && npm run dev
```

Open `http://127.0.0.1:3000`. The web app is read-only and needs no keys: it renders the recorded Testnet run from `engine/store/snapshot.json` (escrow contract `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2`, mandate contract `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27`, jobs 1–5 with real transaction hashes; the Agents page shows the agent mandate).

## One command to start the engine API

```bash
cd engine && npm install && npm run server
```

Listens on `http://127.0.0.1:8787` only. It needs `engine/.env` with five Stellar Testnet secret keys (`OWNER_SECRET`, `BUYER_SECRET`, `SELLER_SECRET`, `ARBITER_SECRET`, `TREASURY_SECRET`) and `ESCROW_CONTRACT_ID`. The mandate demo also reads `MANDATE_CONTRACT_ID` and `AGENT_SECRET` (a separate agent key that holds XLM for fees and no USDC). Variable names are in `engine/.env.example`. Never commit `.env`.

## The demo

```bash
cd engine && npm run demo                              # 5 USDC dispute → rule → resolve → withdraw
cd engine && npm run demo -- --no-dispute --accept --refund   # accept flow + missed-deadline refund
cd engine && npm run mandate                           # delegated agent key: mandate, refusals, 0.25 USDC job, revoke
```

The demo spends Testnet USDC from the buyer account and rewrites `engine/store/{snapshot.json,receipts,cases,activity.jsonl}`. Fund the accounts before re-running it. `npm run mandate` spends 0.25 USDC of the principal's balance through the mandate contract and adds job 5 plus the snapshot's `mandate` block.

## Checks

```bash
cd engine && npx tsc --noEmit
cd web && npx tsc --noEmit && npm run build
cd contracts/bounded_escrow && cargo test
cd contracts/agent_mandate && cargo test
```

Expected: engine typecheck clean; web typecheck and build clean; 30 escrow tests and 18 mandate tests pass.

## Automated end-to-end tests

```bash
cd engine && npm run e2e             # offline rules + engine API reads/refusals; no USDC spent
cd engine && npm run e2e -- --live   # also runs one real 1.00 USDC job through the API and records it
cd web && npm run e2e                # browser smoke test of every route + 3 interactive pages (Chrome; web app must be running)
```

- `engine/src/e2e.ts` starts its own API server on port 8799. `--live` spends Testnet USDC from the buyer account and adds the job to `engine/store/` and the snapshot.
- `web/e2e/smoke.mjs` uses `playwright-core` with the machine's Google Chrome (or `CHROME_PATH`). It fails on any console error, page error, missing data text, or HTTP status other than 200.

## Layout facts

- `contracts/bounded_escrow/src/lib.rs` — the escrow contract. `settlement_split` is the payout arithmetic; `compute_verdict_digest` is the verdict commitment; domain string `bounded_escrow.verdict.v1`.
- `contracts/agent_mandate/src/lib.rs` — the agent mandate contract. It does not depend on the escrow crate; it calls the escrow with `env.try_invoke_contract` and authorizes the escrow's USDC pull with `authorize_as_current_contract`. Errors 1–18 (`error.rs`).
- `engine/src/`: `chain.ts` (escrow calls), `mandate.ts` + `mandate-bindings.ts` (mandate client and generated bindings), `canonical.ts` (canonical JSON + sha256), `checks.ts` (criterion checks), `rules.ts` (band, clamp, settlement), `guardrail.ts`, `verdict.ts`, `adjudicate.ts` (referee + relay), `server.ts` (HTTP API), `demo.ts`, `mandate-demo.ts`, `cli.ts`, `store.ts`.
- `web/lib/store.ts` reads `../engine/store` relative to `process.cwd()`; override with `ENGINE_STORE_DIR`.
- `web/lib/rules.ts` mirrors the contract's band, fee and settlement arithmetic in the browser.

## Invariants to keep

- Testnet only. No secret key may enter the web bundle or any env file in `web/`.
- No fabricated data: every hash shown in the web app must come from `engine/store` and be a real Testnet transaction.
- Verdicts are authorised by `arbiter.require_auth()`; a ruling must be inside the parties' offers and inside the response and arbitration windows.
- The mandate contract holds the principal's USDC, never the agent key; the escrow's `buyer` is the mandate contract address, and only the principal can `set_mandate`, `revoke` or `sweep`.
- Fees are in basis points (10_000 = 100%); integer division everywhere, as on chain.
