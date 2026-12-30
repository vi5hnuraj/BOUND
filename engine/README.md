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
| `npm run mandate` | Sets a 0.50 USDC mandate for the delegated agent key (cap 0.30 per job, only the seller Bolt, 7 days), shows three calls the live contract refuses, runs one 0.25 USDC job through the mandate, revokes it and returns the unspent 0.25 USDC. Spends 0.25 USDC of the principal's balance; rewrites the job 5 receipt and the snapshot's `mandate` block. |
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
| `src/server.ts` | The HTTP API. |
| `src/demo.ts` | The three live Testnet flows. |
| `src/mandate.ts` | `Mandate` wrapper over the mandate contract: reads (`getMandate`, `remaining`, `isActive`), writes (`setMandate`, `revoke`, `sweep`, `closeExpired`, `createJob`, `acceptDelivery`, `disputeDelivery`) and `simulate` for calls the policy should refuse. |
| `src/mandate-demo.ts` | The live `npm run mandate` flow and the snapshot/receipt update. |
| `src/mandate-bindings.ts` | Generated TypeScript bindings for the mandate contract (`stellar contract bindings typescript`). |
| `src/e2e.ts` | The automated end-to-end test (see Commands). |
| `src/cli.ts` | `status` command. |
| `src/bindings/index.ts` | Generated TypeScript bindings for the contract (`stellar contract bindings typescript`). |

## API

Base: `http://127.0.0.1:8787`. CORS is limited to `ENGINE_ORIGINS` (default `http://127.0.0.1:3000,http://localhost:3000`).

Reads: `GET /health`, `/api/config`, `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`.

Writes: `POST /api/jobs` `{ title, deliverableSpec, amount, criteria, seller?, deliveryWindow?, reviewWindow? }`; `POST /api/jobs/:id/deliver` `{ content, uri? }`; `/accept`; `/dispute` `{ claim, offerBps }`; `/respond` `{ statement, askBps }`; `/withdraw` `{ who }`; `POST /api/rule/:id` `{ case?, relay? }`.

Refusals return JSON `{ error, message }` or `{ error: "refused", reasons }`.
