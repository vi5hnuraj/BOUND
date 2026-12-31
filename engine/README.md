# Bound engine

The TypeScript side of Bound: a client for the `bounded_escrow` Soroban contract, the deterministic rule referee (`rules-bounded/1`), the HTTP API, the CLI and the live demo.

## Setup

```bash
cd engine
npm install
cp .env.example .env    # fill the five funded Testnet secret keys + ESCROW_CONTRACT_ID; for the mandate demo also MANDATE_CONTRACT_ID + AGENT_SECRET (names in .env.example)
```

`.env` is git-ignored. The engine holds Testnet keys for local operation only.

## Commands

| Command | What it does |
| --- | --- |
| `npm run status` | Reads the contract config, caps, role balances and receipts from Testnet. |
| `npm run server` | Starts the HTTP API on `127.0.0.1:8787`. |
| `npm run demo` | Runs the 5 USDC dispute flow end to end and rewrites `store/`. |
| `npm run demo -- --no-dispute --accept --refund` | Runs the accept flow and the missed-deadline refund flow. |
| `npm run mandate` | Mandate v2 live run: sets a 0.50 USDC mandate for the delegated agent key (0.25 per job, 0.30 per day, only the seller Bolt, 75 seconds), shows refused calls (over the per-job cap, wrong seller, over the daily cap), serves an HTTP 402 (x402-style) paid endpoint on port 8798 (0.01 USDC paid with `pay_seller`, replay refused), runs one 0.25 USDC job through the mandate, waits for expiry (`MandateExpired`), closes the expired mandate and returns the unspent 0.24 USDC. Spends 0.26 USDC of the principal's balance; rewrites the job 6 receipt and the snapshot's `mandate` block. |
| `npm run e2e` | Automated test: offline rule maths (case files, hashes, digest, payout) and every API read/refusal, on its own server on port 8799. Spends nothing. |
| `npm run e2e -- --live` | Also runs one real 1.00 USDC job through the API (create, fund, deliver, dispute, respond, rule, withdraw) and records it in the store and snapshot. Spends Testnet USDC. |
| `npx tsc --noEmit` | Typecheck. |

The demo spends Testnet USDC from the buyer account. Fund the party accounts before re-running it.

## Source map

| File | Role |
| --- | --- |
| `src/config.ts` | Loads `.env`, formats and parses token units. |
| `src/chain.ts` | `Escrow` wrapper over the generated bindings; `ContractError`; `balanceOf`, `getCredits`, `settlementPreview`, `verdictDigest`. |
| `src/canonical.ts` | Canonical JSON (sorted keys), sha256 helpers, criterion types, case integrity. |
| `src/checks.ts` | The machine checks: `json`, `jsonKeys`, `count`, `language`, `regex`, `contains`. |
| `src/rules.ts` | Earned weight → band → clamp to offers; arbitration fee with floor; dispute settlement split. |
| `src/guardrail.ts` | Checks that a proposed award is inside the band and the offers. |
| `src/verdict.ts` | Verdict digest: `bounded_escrow.verdict.v1` + contract StrKey + job id + award + evidence hash + rationale hash + issued/expiry times. |
| `src/adjudicate.ts` | The referee: runs checks on the case, signs the verdict, re-reads chain state, relays `resolve`. Refuses with `RefusalError` and reasons when the chain does not allow a ruling. |
| `src/store.ts` | Reads and writes `store/snapshot.json`, `store/receipts`, `store/cases`, `store/activity.jsonl`. |
| `src/server.ts` | The HTTP API, including `/api/mandate` routes and the `/paid/rule-analysis` HTTP 402 endpoint. Exports `startServer`; starts itself only when run directly. |
| `src/x402.ts` | The x402-style payment flow: 402 challenge (price, asset, payTo, mandate contract), `X-PAYMENT` header encoding, on-chain verification of the USDC transfer from the mandate contract to the allowed seller, replay refusal. |
| `src/demo.ts` | The three live Testnet flows. |
| `src/mandate.ts` | `Mandate` wrapper over the mandate contract: reads (`getMandate`, `remaining`, `remainingToday`, `isActive`), writes (`setMandate`, `revoke`, `sweep`, `closeExpired`, `createJob`, `acceptDelivery`, `disputeDelivery`, `paySeller`) and `simulate` for calls the policy should refuse. |
| `src/mandate-demo.ts` | The live `npm run mandate` flow and the snapshot/receipt update. |
| `src/mandate-bindings.ts` | Generated TypeScript bindings for the mandate contract (`stellar contract bindings typescript`). |
| `src/e2e.ts` | The automated end-to-end test (see Commands). |
| `src/cli.ts` | `status` command. |
| `src/bindings/index.ts` | Generated TypeScript bindings for the contract (`stellar contract bindings typescript`). |

## API

Base: `http://127.0.0.1:8787`. CORS is limited to `ENGINE_ORIGINS` (default `http://127.0.0.1:3000,http://localhost:3000`).

Reads: `GET /health`, `/api/config`, `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`, `/api/mandate` (`?agent=G...`), `/paid/rule-analysis?jobId=1`.

Writes: `POST /api/jobs` `{ title, deliverableSpec, amount, criteria, seller?, deliveryWindow?, reviewWindow? }`; `POST /api/jobs/:id/deliver` `{ content, uri? }`; `/accept`; `/dispute` `{ claim, offerBps }`; `/respond` `{ statement, askBps }`; `/withdraw` `{ who }`; `POST /api/rule/:id` `{ case?, relay? }`.

Mandate: `GET /api/mandate?agent=G...` returns the mandate state plus the contract settings the browser needs (`contractId`, `rpcUrl`, `networkPassphrase`, `usdcIssuer`). `POST /api/mandate` `{ agent, totalBudget, perJobCap, perDayCap, expiresInSeconds, allowedSeller }` (decimal USDC strings, signed by the engine's principal key, for scripts); `POST /api/mandate/revoke` `{ agent? }`; `POST /api/mandate/close` `{ agent? }`; `POST /api/mandate/pay` `{ seller?, amount?, memo? }`. The Agents page does not use these engine-signed writes: its browser makes an owner key, funds it from the faucet, and signs `set_mandate` and `revoke` itself.

Faucet (for browser owner accounts): `POST /api/faucet/friendbot` `{ account }` creates and funds a new Testnet account with XLM through Stellar Friendbot; `POST /api/faucet` `{ account, amount? }` sends 0.15 Testnet USDC (max 0.50) from the recorded buyer account. The account needs a USDC trustline first; the browser adds it with its own key before calling `/api/faucet`.

Paid endpoint (x402-style): `GET /paid/rule-analysis?jobId=1` answers `402` with `{ x402Version, accepts: [{ scheme: 'exact', network: 'stellar-testnet', asset, payTo, maxAmountRequired: '100000', extra: { mandateContractId } }] }`. Pay with `pay_seller` through the mandate (0.01 USDC), then retry with header `X-PAYMENT: base64(JSON.stringify({ scheme: 'exact', network: 'stellar-testnet', tx: '<hash>', from: '<mandate contract>' }))`. The engine reads the transaction from Testnet, checks the USDC transfer from the mandate contract to the approved seller for at least the price, refuses a replay in the same process, and answers `200` with the rule analysis.

Refusals return JSON `{ error, message }` or `{ error: "refused", reasons }`.
