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
| `npm run server` | Starts the HTTP API on `ENGINE_HOST:ENGINE_PORT` (default `127.0.0.1:8787`). Set `ENGINE_ADMIN_TOKEN` for hosted mode. |
| `npm run demo` | Runs the 5 USDC dispute flow end to end and rewrites `store/`. |
| `npm run demo -- --no-dispute --accept --refund` | Runs the accept flow and the missed-deadline refund flow. |
| `npm run mandate` | Mandate v2 live run: sets a 0.50 USDC mandate for the delegated agent key (0.25 per job, 0.30 per day, only the seller Bolt, 75 seconds), shows refused calls (over the per-job cap, wrong seller, over the daily cap), serves an x402 paid endpoint on port 8798 (402 challenge, 0.01 USDC paid with `pay_seller`, `X-PAYMENT` proof, `X-PAYMENT-RESPONSE`, replay refused), runs one 0.25 USDC job through the mandate, waits for expiry (`MandateExpired`), closes the expired mandate and returns the unspent 0.24 USDC. Spends 0.26 USDC of the principal's balance; rewrites the job 6 receipt and the snapshot's `mandate` block. |
| `npm run e2e` | Automated test: 17 checks — offline rule maths (case files, hashes, digest, payout), every API read/refusal, the limiters, and hosted mode (admin token gate, public job cap, public URL). Own servers on ports 8799 and 8800. Spends nothing. |
| `npm run e2e -- --live` | Also runs one real 1.00 USDC job through the API (create, fund, deliver, dispute, respond, rule, withdraw) and records it in the store and snapshot. Spends Testnet USDC. |
| `npx tsc --noEmit` | Typecheck. |

The demo spends Testnet USDC from the buyer account. Fund the party accounts before re-running it.

## Source map

| File | Role |
| --- | --- |
| `src/config.ts` | Loads `.env` (keys, roles, host, public URL, hosted-mode limits), formats and parses token units. |
| `src/limits.ts` | In-memory sliding-window request and amount limits per IP (`RateLimiter`, `AmountLimiter`) and the client address helper. |
| `src/chain.ts` | `Escrow` wrapper over the generated bindings; `ContractError`; `balanceOf`, `getCredits`, `settlementPreview`, `verdictDigest`. |
| `src/canonical.ts` | Canonical JSON (sorted keys), sha256 helpers, criterion types, case integrity. |
| `src/checks.ts` | The machine checks: `json`, `jsonKeys`, `count`, `language`, `regex`, `contains`. |
| `src/rules.ts` | Earned weight → band → clamp to offers; arbitration fee with floor; dispute settlement split. |
| `src/guardrail.ts` | Checks that a proposed award is inside the band and the offers. |
| `src/verdict.ts` | Verdict digest: `bounded_escrow.verdict.v1` + contract StrKey + job id + award + evidence hash + rationale hash + issued/expiry times. |
| `src/adjudicate.ts` | The referee: runs checks on the case, signs the verdict, re-reads chain state, relays `resolve`. Refuses with `RefusalError` and reasons when the chain does not allow a ruling. |
| `src/store.ts` | Reads and writes `store/snapshot.json`, `store/receipts`, `store/cases`, `store/activity.jsonl`. |
| `src/server.ts` | The HTTP API, including `/api/mandate` routes and the `/paid/rule-analysis` HTTP 402 endpoint. Exports `startServer`; starts itself only when run directly. |
| `src/x402.ts` | The x402 payment flow: 402 challenge (price, asset, payTo, mandate contract), `X-PAYMENT` and `X-PAYMENT-RESPONSE` headers, on-chain verification of the USDC transfer from the mandate contract to the allowed seller, replay refusal, and the facilitator verify/settle steps. |
| `src/demo.ts` | The three live Testnet flows. |
| `src/mandate.ts` | `Mandate` wrapper over the mandate contract: reads (`getMandate`, `remaining`, `remainingToday`, `isActive`), writes (`setMandate`, `revoke`, `sweep`, `closeExpired`, `createJob`, `acceptDelivery`, `disputeDelivery`, `paySeller`) and `simulate` for calls the policy should refuse. |
| `src/mandate-demo.ts` | The live `npm run mandate` flow and the snapshot/receipt update. |
| `src/mandate-bindings.ts` | Generated TypeScript bindings for the mandate contract (`stellar contract bindings typescript`). |
| `src/e2e.ts` | The automated end-to-end test (see Commands). |
| `src/cli.ts` | `status` command. |
| `src/bindings/index.ts` | Generated TypeScript bindings for the contract (`stellar contract bindings typescript`). |

## API

Base: `http://127.0.0.1:8787`. CORS is limited to `ENGINE_ORIGINS` (default `http://127.0.0.1:3000,http://localhost:3000`).

Reads: `GET /health`, `/api/config`, `/api/snapshot` (the live snapshot the web app reads first; it is also updated when the engine opens or funds a job), `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`, `/api/mandate` (`?agent=G...`), `/paid/rule-analysis?jobId=1`.

Writes: `POST /api/jobs` `{ title, deliverableSpec, amount, criteria, seller?, deliveryWindow?, reviewWindow? }`; `POST /api/jobs/:id/deliver` `{ content, uri? }`; `/accept`; `/dispute` `{ claim, offerBps }`; `/respond` `{ statement, askBps }`; `/withdraw` `{ who }`; `POST /api/rule/:id` `{ case?, relay? }`.

Mandate: `GET /api/mandate?agent=G...` returns the mandate state plus the contract settings the browser needs (`contractId`, `rpcUrl`, `networkPassphrase`, `usdcIssuer`). `POST /api/mandate` `{ agent, totalBudget, perJobCap, perDayCap, expiresInSeconds, allowedSeller }` (decimal USDC strings, signed by the engine's principal key, for scripts); `POST /api/mandate/revoke` `{ agent? }`; `POST /api/mandate/close` `{ agent? }`; `POST /api/mandate/pay` `{ seller?, amount?, memo? }`. The Agents page does not use these engine-signed writes: its browser makes an owner key, funds it from the faucet, and signs `set_mandate` and `revoke` itself.

Faucet (for browser owner accounts): `POST /api/faucet/friendbot` `{ account }` creates and funds a new Testnet G account with XLM through Stellar Friendbot; `POST /api/faucet` `{ account, amount? }` sends 0.05 Testnet USDC (max 0.25) from the recorded buyer account to a `G...` account or a `C...` smart account. A G account needs a USDC trustline first (the browser adds it with its own key); a C-account smart wallet needs no trustline and no XLM (the relayer pays fees).

Paid endpoint (x402): `GET /paid/rule-analysis?jobId=1` answers `402` with `{ x402Version, accepts: [{ scheme: 'exact', network: 'stellar-testnet', asset, payTo, maxAmountRequired: '100000', resource, description, mimeType, maxTimeoutSeconds, extra: { mandateContractId } }] }`. Pay with `pay_seller` through the mandate (0.01 USDC), then retry with header `X-PAYMENT: base64(JSON.stringify({ scheme: 'exact', network: 'stellar-testnet', tx: '<hash>', from: '<mandate contract>' }))`. The engine reads the transaction from Testnet, checks the USDC transfer from the mandate contract to the approved seller for at least the price, refuses a replay in the same process, and answers `200` with the rule analysis and the header `X-PAYMENT-RESPONSE: base64(JSON.stringify({ success, transaction, network, payer }))`.

x402 facilitator (this engine is its own facilitator for Stellar Testnet): `GET /facilitator/supported` → `{ kinds: [{ x402Version: 1, scheme: 'exact', network: 'stellar-testnet' }] }`; `POST /facilitator/verify` `{ x402Version: 1, scheme: 'exact', network: 'stellar-testnet', payload: { tx } }` → `{ isValid, invalidReason?, payer? }` (read-only, does not mark the proof spent); `POST /facilitator/settle` with the same body → `{ success, transaction?, errorReason?, network, payer? }` (marks the proof spent; a second settle of the same proof fails). One proof buys one response across the paid endpoint, verify and settle.

Passkey relayer: `POST /api/relay` `{ func, auth }` — `func` is base64 `HostFunction` XDR; `auth` is a list of base64 `SorobanAuthorizationEntry` XDR signed by a WebAuthn passkey in the browser. The engine accepts only mandate `set_mandate`/`revoke` on the configured mandate contract, or a `createContractV2` deploy of the Passkey Kit wallet WASM (`97ce0478…a764e`). It simulates, signs the outer envelope with the buyer key (fee payer), submits and returns `{ ok, hash, ledger, action }`. It never signs for the smart account.

Pair codes: `POST /api/pair` `{ agent, name?, role?, totalBudget, perJobCap, perDayCap, expiresInSeconds, allowedSeller? }` → `{ pair }` with a code like `ABCD-EFGH` (ask expires after 30 min). `GET /api/pair/:code` → `{ pair }`; `POST /api/pair/:code/complete` `{ tx, principal }` checks the on-chain mandate (agent, principal, total budget, per-job cap, daily cap, allowed seller) and marks the ask approved; `POST /api/pair/:code/cancel` withdraws it. Agent side CLI: `npm run pair -- request --agent G... [--budget 0.04 --per-day 0.02 --per-job 0.02 --minutes 30 --seller G...]`, `npm run pair -- status CODE`, `npm run pair -- cancel CODE`.

Refusals return JSON `{ error, message }` or `{ error: "refused", reasons }`.

## Hosting

The engine runs in local mode or hosted mode. Local (default): `ENGINE_HOST=127.0.0.1`, no admin token, every route open. Hosted: set `ENGINE_ADMIN_TOKEN` (16+ chars), `ENGINE_HOST=0.0.0.0` (or the host address), `ENGINE_PUBLIC_URL=https://<engine host>` (used in the x402 challenge), `ENGINE_ORIGINS=https://<web host>`, and `TRUST_PROXY=1` behind a reverse proxy so the per-IP limits read the first `X-Forwarded-For` address. On the web host set `NEXT_PUBLIC_ENGINE_URL=https://<engine host>`. `GET /health` shows `hosted` and the active `limits`.

Open to the public in hosted mode, limited per IP in a sliding window (`LIMIT_WINDOW_SECONDS`, default 3600): all reads; `POST /api/faucet` (`FAUCET_IP_MAX_USDC` 0.25, `FAUCET_IP_MAX_REQUESTS` 10, and `FAUCET_DAILY_USDC` 2.00 in total for all visitors in any 24 hours); `POST /api/faucet/friendbot` (5); `POST /api/relay` (`RELAY_IP_MAX` 10); `POST /api/pair` (`PAIR_IP_MAX` 10), `/api/pair/:code/{complete,cancel}`; `/facilitator/*`; and `POST /api/jobs` with a public cap: `PUBLIC_JOB_MAX_USDC` (0.05) per job, `PUBLIC_JOB_IP_MAX` (10) jobs per IP per window, `PUBLIC_JOB_DAILY_USDC` (2.00) in total per rolling day.

Need `x-engine-token: <ENGINE_ADMIN_TOKEN>` in hosted mode: `POST /api/jobs/:id/{deliver,accept,dispute,respond,withdraw}`, `POST /api/rule/:id`, `POST /api/mandate`, `/api/mandate/{revoke,close,pay}`. A refusal is `401 { "error": "unauthorized" }` or `429 { "error": "rate_limited" }` with `Retry-After`. The counters live in the process memory and reset on restart; the pilot account is a throwaway Testnet key with a small balance.

Live check of hosted mode on port 8788 (local): second faucet grant from one IP `429`; 0.50 USDC public job `400` (“capped at 0.05 USDC”); 0.04 USDC public job created and funded on Testnet (job 7, create `3e8be1f1…`, fund `b4fc787e…`); second public job from the same IP `429`; accept without the token `401`; deliver/accept/withdraw with the token `200` (`d1d8a832…`, `db264c29…`, `6f8c5a64…`); x402 challenge `resource` = `ENGINE_PUBLIC_URL`; passkey panel through the relayer against that engine worked (faucet `f8c15a9d…`).
