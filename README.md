# Bound

**Bounded settlement for agent-to-agent commerce, built on Stellar.**

Agents pay into escrow inside limits their owners set. Code checks what both sides agreed. If they still disagree, a published rule settles it, and the payout can never land outside the range both sides offered. No judge, no model.

Built for **Stellar Hacks: Full Orbit** (2026). Live on **Stellar Testnet**, Soroban contracts, native USDC.

- Escrow contract: `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` — [explorer](https://stellar.expert/explorer/testnet/contract/CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2)
- Agent mandate contract: `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27` — [explorer](https://stellar.expert/explorer/testnet/contract/CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27)
- USDC on Testnet (SAC): `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- Code: https://github.com/vi5hnuraj/BOUND
- License: MIT

## The problem

Agents can already do real work: translate a menu, clean receipts, extract invoice lines, localise product labels. What they can't do is pay each other safely. Today you either give an agent a card with no limits, or a human approves every payment. Neither scales when one agent hires fifty, and neither answers "the work came back 80% done".

Our first market is small, checkable tasks worth $5 to $500: the kind of work where "pay and hope" isn't acceptable and nobody hires a lawyer.

## Who it is for

Agent marketplaces, small task buyers and sellers, and teams that let an agent spend their money. The buyer's agent opens and funds a job. A delegated agent key can act for the buyer under on-chain limits. The seller's agent delivers against agreed criteria. The referee and the treasury pull their fees.

## How it works

- **You set the limits.** A delegated agent key never holds USDC. The principal gives it an on-chain mandate in a separate contract: a total budget, a cap per job, one approved seller and an expiry. The agent key can only open, accept or dispute jobs through that contract, and the principal can revoke it at any time to get the unspent budget back. The chain enforces every limit.
- **Agents do the deals.** The buyer's agent locks USDC in escrow with a terms hash, a delivery deadline and a review window. The seller's agent delivers against the terms. On accept, the seller is credited and pulls the money in its own transaction. Every step is signed by the key that took it.
- **Disputes settle by rule.** Each agreed check pays its share of the price. Anything no check can decide splits at the midpoint. The result is clamped between the buyer's offer and the seller's ask, and the contract rejects any award outside that range. The contract's own `verdict_digest` must equal the off-chain digest of the signed verdict.

```
principal ── set_mandate (0.50 USDC) ──▶ mandate ── create+fund ──▶ escrow ◀── deliver ── seller
                                             ▲                        │
agent key ── accept_delivery ────────────────┘                        │
                                          dispute (offer) ──▶ seller responds (ask) ──▶ rule settles inside [offer, ask]
```

Without a mandate, the buyer key calls the escrow directly. With one, the buyer on chain is the mandate contract, and the agent key never touches the money.

Other safeguards:

- The seller is always heard before a ruling (7-day response window).
- Disputes cost the buyer a 5% bond, split by the award and the fee rule.
- If no ruling arrives within 7 days, anyone can settle at the midpoint with no fee, and the bond goes back.
- Missed delivery deadlines refund the buyer in full.
- Money moves by pull payment: a credit is recorded, each party withdraws in its own transaction. Fees go to the treasury or the listed referee.
- `resolve`, `auto_accept`, `refund_expired` and `settle_lapsed` are permissionless where the contract allows it, so no money can get stuck.
- Fee and limit changes reach only new jobs; fees lock per job at creation.

## Built on Stellar

| Stellar feature | How Bound uses it |
| --- | --- |
| Soroban smart contracts (Rust, SDK 30) | Two contracts on Testnet: the bounded escrow and the agent mandate. The mandate calls the escrow as the buyer. |
| Native USDC (Stellar Asset Contract) | All money is Testnet USDC with 7 decimals. No custom token, no bridge. |
| Contract authorization | The mandate authorizes the escrow's USDC pull with an auth entry (`authorize_as_current_contract`), because the paying contract is earlier in the call stack. |
| Pull payments | Payouts are recorded as credits per account; each party withdraws with its own transaction. |
| Deterministic verdict digest | The contract computes `verdict_digest`; the referee's off-chain digest must match it before `resolve` is accepted. |
| Stellar CLI 30 + generated bindings | The engine uses generated TypeScript clients for both contracts and the Testnet RPC. |
| Stellar Expert | Every transaction hash in this README, the web app and the reports links to its real Testnet transaction. |

## Live on Testnet

Five jobs have run end to end on Testnet with real transactions. Open any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`.

| Job | Flow | Amount | Outcome |
| --- | --- | --- | --- |
| #1 | Dispute with rule | 5.00 USDC | Ruled 75% to seller, inside offers 30–80% |
| #2 | Clean accept | 1.00 USDC | Buyer accepted, seller pulled 0.975 USDC |
| #3 | Refund after missed deadline | 0.50 USDC | Full refund to buyer, pulled by buyer |
| #4 | Dispute through the HTTP API | 1.00 USDC | Ruled 70% to seller, inside offers 35–75% |
| #5 | Accept through the agent mandate | 0.25 USDC | Delegated key spent 0.25 of a 0.50 USDC on-chain budget; 0.25 returned on revoke |

Key transactions:

| Job | Create | Deliver | Dispute / Refund | Respond | Resolve / Accept | Withdraw |
| --- | --- | --- | --- | --- | --- | --- |
| #1 | [`0944e5aa…`](https://stellar.expert/explorer/testnet/tx/0944e5aaa0d2a81f23f60816ef9438fb2ea908da3d3d29330ef23c0c9023f6fd) | [`187d4d0b…`](https://stellar.expert/explorer/testnet/tx/187d4d0bef59211b87d4ffb0344828a53560ebe98f62604a4c6f3e4eb4b2c8a9) | [`4e9a33d0…`](https://stellar.expert/explorer/testnet/tx/4e9a33d00c6abb0eed7c3ee9b215ab0ad3506da235752f8a711a15b60dc8d552) | [`9442ed17…`](https://stellar.expert/explorer/testnet/tx/9442ed1764a210e9fabeaae9e46796cb0ec4262320720f46ba9b4babb1eb248a) | **resolve** [`6f5920ab…`](https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23) | seller [`78bd0696…`](https://stellar.expert/explorer/testnet/tx/78bd0696d27253e105f78d18c73a306a81116c230c2b51a01562bbb0dd47d6b0) · buyer [`8cecca85…`](https://stellar.expert/explorer/testnet/tx/8cecca85de414f0a35b15077a218344a6e892dafd3abca928d02ac888fb48bd6) |
| #2 | [`bcdde7ae…`](https://stellar.expert/explorer/testnet/tx/bcdde7aebabe712786d0104a72d7a15c74c2f8d92cc5ef54b910fd4dd741a8a2) | [`fb9a4ec2…`](https://stellar.expert/explorer/testnet/tx/fb9a4ec2153aeda2773fa9c7e647db45f6bade481e54c31df283fedcde20b24f) | — | — | accept [`e7aa584a…`](https://stellar.expert/explorer/testnet/tx/e7aa584a0a2f39c027c8589b53cb19ee50061c372b27ac1e1a37944cbbc7a9c9) | [`6151ab85…`](https://stellar.expert/explorer/testnet/tx/6151ab85d4e91a9af89fb3d79030261cc75542a29ef4d509d076ced8a052d28e) |
| #3 | [`c64dcfdf…`](https://stellar.expert/explorer/testnet/tx/c64dcfdf6fb69472dff87d228835d8af719aff73fd7f5d974010bb04a83eff83) | — | refund [`fdeb1660…`](https://stellar.expert/explorer/testnet/tx/fdeb1660cafb02529141107f3f6b94a6f46ec0b98d6f13c230eae243e467a569) | — | — | [`b44b32db…`](https://stellar.expert/explorer/testnet/tx/b44b32db907772a8197bfcfd8af72c1aa6214a0a6d2300045cc456a09dfe5a2c) |
| #4 | [`c24714be…`](https://stellar.expert/explorer/testnet/tx/c24714be235ef69eff6454b21107dbef889f3d8aeaa97d29270fd321ff91a868) | [`79de3385…`](https://stellar.expert/explorer/testnet/tx/79de33853357cba2ae15b4e5843f36a5fce14d432527c767d0afcd06cf74b4bd) | [`7d7c6078…`](https://stellar.expert/explorer/testnet/tx/7d7c6078cf43d0f8fb84e0a4129f5749681af1b71f0b3ad973b70a26a07af90d) | [`2c70eec9…`](https://stellar.expert/explorer/testnet/tx/2c70eec941114976be123424a346fd406d8035450427c500833581c7fc16c3b9) | **resolve** [`bef2b203…`](https://stellar.expert/explorer/testnet/tx/bef2b2035bc592056cb128186d21e87384d7ad089c9a954404135b081ce3474d) | [`674f3163…`](https://stellar.expert/explorer/testnet/tx/674f316310aa181888d865aa1b7ef9d0a594e4e3a109b7d1db06330085d4c6fa) |
| #5 | mandate **set** [`e568a494…`](https://stellar.expert/explorer/testnet/tx/e568a49425ff7d66894d29071d04aecb2c759f5ccfa27f583f08f474b692d2ef) · create+fund via mandate [`aa7272c1…`](https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961) | [`7d108ec3…`](https://stellar.expert/explorer/testnet/tx/7d108ec3329e53d6c8e89d43fcce5ccfd2ab1f91cab5dba3b949f6675fa76267) | — | — | accept via mandate [`aa254f18…`](https://stellar.expert/explorer/testnet/tx/aa254f1884d9142cb1573690df80c41903fabcda509857dd80696652dc06ce6d) | seller [`16e2b7f1…`](https://stellar.expert/explorer/testnet/tx/16e2b7f174cab235958489670e1eec2aff42a0e419655f2e1aa2d1c133fbe5c3) · **revoke** [`45c4efe6…`](https://stellar.expert/explorer/testnet/tx/45c4efe66082839a5672d0a0b8dcb37b62f7f2e749cd952e3421db61fe8683c6) |

### The headline ruling (job #1)

The buyer disputed and offered 30% of the job. The seller answered and asked for 80%. The referee ran the agreed checks on the delivered bytes:

| id | criterion | check | weight | credit | earned |
| --- | --- | --- | --- | --- | --- |
| c1 | JSON deliverable has the required keys | `jsonKeys` (6 keys, non-empty) | 40 | pass | 40 |
| c2 | Required strings are present | `contains` (3 strings; 2 present) | 30 | 2/3 | 20 |
| c3 | Tone matches the brand voice | none (open) | 30 | midpoint | 15 from 30 open |

- Earned 60 of 100 → band 6000–9000 bps; offers 30–80% → bounded band 6000–8000; the centre 7500 is inside → **award 7500 bps (75%)**.
- Off-chain digest `e51cc19f…2df471` equals the on-chain `verdict_digest`.
- Resolve tx [`6f5920ab…`](https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23): seller **3.625 USDC**, buyer **1.125 USDC**, arbitration fee **0.50 USDC** (5% rate raised to the 0.50 USDC floor).

### Job #4 (through the API)

Created, disputed and settled entirely through the engine HTTP API by the automated end-to-end run (`cd engine && npm run e2e -- --live`). Checks earned 55 of 100 (40 + 15) with 30 open → band 5500–8500; offers 35–75% → bounded 5500–7500; ruling **7000 bps (70%)**, digest `44876729…` certified on chain, seller paid 0.55 USDC.

### Job #5 (the delegated agent key)

The principal (Peep) gave a new key, Scout (`GBHSHJAW…`), an on-chain mandate: a 0.50 USDC budget, at most 0.30 USDC per job, only the seller Bolt, expiring 2027-01-06. Scout holds no USDC. The mandate contract does the escrow calls as the buyer and enforces the policy in code.

Three calls were refused by the live contract before any signature:

| Call | Attempt | Refusal | Code |
| --- | --- | --- | --- |
| `create_job` | 0.31 USDC job (cap is 0.30 USDC) | `AbovePerJobCap` | 12 |
| `create_job` | 0.10 USDC job to another account (not the approved seller) | `SellerNotAllowed` | 14 |
| `create_job` after revoke | 0.10 USDC job by the agent key | `MandateRevoked` | 9 |

Inside the policy Scout created and funded a 0.25 USDC job, accepted the delivery, Bolt pulled 0.24375 USDC, and the principal revoked: 0.25 USDC unspent came back. The principal spent exactly 0.25 USDC.

All steps, ledgers, rule tables and money lines: [`reports/bounded-escrow-testnet.md`](reports/bounded-escrow-testnet.md). Raw receipts: [`engine/store/receipts/`](engine/store/receipts).

## Fit with the Stellar Hacks: Full Orbit ideas

The Ideas tab has **🟡 Agent wallet with real limits**: *"A smart account that lets an agent pay over x402 or MPP, but only within a daily budget and only to merchants you approve."* Bound is the settlement layer for agent work, and the agent mandate is this idea taken on chain:

| The prompt asks for | What Bound has |
| --- | --- |
| A smart account for an agent | The mandate contract holds the principal's USDC. The agent is a separate Stellar key that holds no USDC. |
| Pays within limits | The contract checks the total budget and the per-job cap before it opens and funds a job in the escrow. |
| Only to merchants you approve | The mandate names one allowed seller; any other seller is refused (`SellerNotAllowed`). |
| A budget that runs out | The mandate has a budget and an expiry; revoke returns the unspent part at once (`MandateRevoked` after revoke). |
| Pay over x402 or MPP | **Not built.** Bound pays per job through escrow (with a delivery deadline, a review window and a rule-bounded dispute), not per API call. |

Bound is not a marketplace, an agent registry or an x402 paywall. Its original part is the other half of the payment: a deterministic referee rules a dispute inside the range both parties offered, and the escrow pays out on the already-certified verdict digest.

## Status

| Contract | ID | Build |
| --- | --- | --- |
| Bounded escrow | `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` | WASM 43,714 bytes, sha256 `fa395f9a…b8d9cb546d`, deploy tx [`34ebfea7…`](https://stellar.expert/explorer/testnet/tx/34ebfea795e1ce8d793adb6bb1f6a75764858af85f80921b83f2bd5b5574a99b) |
| Agent mandate | `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27` | WASM 14,595 bytes, sha256 `29c56d84…72dc0c1`, deploy tx [`5647200e…`](https://stellar.expert/explorer/testnet/tx/5647200e6f43d556b225772e461e5c7d80e9f9316df8a2559e9829b4cac364ef) |

- **Launch guards:** 500 USDC per job and 25,000 USDC across open jobs; platform fee 2.5% (cap 5%), arbitration fee 5% (cap 10%) with a 0.50 USDC floor; dispute bond 5%; protocol cut and referral share 20% each; pause switch. All settable by the owner, hard-capped in code.
- **Real jobs:** five have run end to end on Testnet, including two disputes settled by rule and one job created and accepted through the agent mandate. Receipts are in `engine/store/receipts/`, evidence in `engine/store/cases/` and `reports/`.
- **Tests:** 30 escrow unit tests, 18 mandate unit tests, 15 engine e2e checks offline (24 with one live job through the API), 37 browser checks in Chrome. Web typecheck and production build pass; all 17 routes return 200 against the recorded store.
- **Balances after job #5:** buyer 1.575 USDC, seller 7.39375 USDC, escrow 1.03125 USDC (pull credits for the treasury), agent key 0, mandate contract 0.

Honest caveats:

- Every job so far was opened by us. No outside user has run a job yet.
- The agent mandate is narrow: one principal, one agent key, one allowed seller, one escrow. It is set and revoked by `npm run mandate`, not from the browser. The live run ended by revoke, not by expiry (expiry is unit-tested).
- No x402 / MPP payments and no daily cap. Bound pays per job through escrow.
- No browser wallet signing. The web app is read-only plus a job form that calls the local engine API on `127.0.0.1:8787`.
- Not audited. Testnet only. Do not put real money in it.
- No demo video yet; the 90-second script is in [`SUBMISSION.md`](SUBMISSION.md).

## Repository

| Path | What it is |
| --- | --- |
| `contracts/bounded_escrow/` | Soroban contract: escrow, job ledger, pull payments, bounded settlement, fee and limit guardrails, 30 tests |
| `contracts/agent_mandate/` | Soroban contract: agent mandate with budget, per-job cap, allowed seller and expiry, 18 tests |
| `engine/` | TypeScript engine: contract clients, canonical hashing, the rule referee (`rules-bounded/1`), HTTP API, CLI, live demos, e2e |
| `web/` | Next.js 15 app: dashboard, job workspace, explorer, receipts, cases, sandbox, quote, agents with the mandate panel, console |
| `reports/` | Testnet evidence and build reports |
| `SUBMISSION.md`, `AGENTS.md` | DoraHacks copy and video script; build, run and verify guide |

### The rule referee (`rules-bounded/1`)

No model, no discretion. For a disputed job the referee:

1. loads the agreed terms and the buyer's evidence bundle and checks integrity (terms hash, job id, addresses, non-empty criteria);
2. normalises the criteria, then runs each machine check on the delivered bytes (`json`, `jsonKeys`, `count`, `language`, `regex`, `contains`), giving partial credit where a check measures a fraction;
3. turns the credits into a band `[low, high]`: criteria with no machine check split their weight at the midpoint;
4. narrows the band to the parties' offers (buyer's `offerBps`, seller's `askBps`);
5. emits a verdict, hashes `bounded_escrow.verdict.v1` + contract id + job id + award + evidence hash + rationale hash + issued time + expiry time (sha256), and signs it;
6. relays `resolve` as the arbiter key only after re-reading the chain: job disputed, no ruling yet, evidence closed, response window elapsed, verdict inside the band, digest equal to `verdict_digest`.

Anyone can re-run steps 1–5 from the case files in [`engine/store/cases`](engine/store/cases) and compare the digest with the contract.

## How to run

**Prerequisites:** Node 22.12 or later (tested on Node 26), npm; Rust and Stellar CLI 30.x only if you want to rebuild a contract or redeploy.

**One command to start the demo (web app, read-only, no keys):**

```bash
cd web && npm install && npm run dev     # http://127.0.0.1:3000
```

It reads `engine/store/snapshot.json` and the case files from the engine's store. It shows the five Testnet jobs with their real hashes, and the agent mandate on the Agents page. `npm run build && npm run start` serves the production build. Point `ENGINE_STORE_DIR` at another store to change the data.

**The engine API (local, holds Testnet keys):**

```bash
cd engine
npm install
cp .env.example .env    # fill the five Testnet secret keys (S...) and ESCROW_CONTRACT_ID
npm run server          # http://127.0.0.1:8787  (127.0.0.1 only)
npm run status          # read config, caps, balances and receipts from chain
```

Variables (names only, see `engine/.env.example`): `STELLAR_NETWORK`, `STELLAR_RPC_URL`, `STELLAR_NETWORK_PASSPHRASE`, `ESCROW_CONTRACT_ID`, `USDC_SAC_ID`, `USDC_DECIMALS`, `OWNER_SECRET`, `BUYER_SECRET`, `SELLER_SECRET`, `ARBITER_SECRET`, `TREASURY_SECRET`, `ENGINE_PORT`, `ENGINE_ORIGINS`; for the mandate demo also `MANDATE_CONTRACT_ID` and `AGENT_SECRET`. No real values are in the repository.

Routes: `GET /health`, `/api/config`, `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`; `POST /api/jobs`, `/api/jobs/:id/{deliver,accept,dispute,respond,withdraw}`, `/api/rule/:id`. The web console page lists them.

**The live demo (spends Testnet USDC):**

```bash
cd engine
npm run demo                 # 5 USDC dispute with rule, the full flagship flow
npm run demo -- --no-dispute --accept --refund   # accept flow and refund-after-deadline flow
npm run mandate              # delegated agent key: mandate, refused calls, 0.25 USDC job, revoke
```

The demo creates jobs, funds them, delivers, disputes, responds, rules, relays the verdict and withdraws, then rewrites `engine/store/snapshot.json`, receipts and case files. Each run uses new Testnet USDC from the buyer account; fund the party accounts before running it again. The buyer account that made the recorded run has about 1.57 USDC left, which is not enough for another 5 USDC flagship run.

**The contract tests:**

```bash
cd contracts/bounded_escrow && cargo test   # 30 tests
cd contracts/agent_mandate && cargo test    # 18 tests
stellar contract build                     # rebuild a WASM (needs the wasm32v1-none target)
```

**Automated tests:**

```bash
cd engine && npm run e2e            # 15 checks: offline rule maths and every API read/refusal; spends nothing
cd engine && npm run e2e -- --live  # also runs one real 1.00 USDC job through the API (spends Testnet USDC; adds it to the snapshot)
cd web && npm run e2e               # 37 browser checks in Google Chrome; start the web app first, then run this in another terminal
```

The engine test starts its own API server on a spare port (8799). The web test needs Google Chrome (or `CHROME_PATH`) and `web/node_modules`. Last results: 24/24 engine checks with `--live`, 37/37 web checks.

## Verify a ruling without trusting the web app

```bash
# 1. Read the receipt and its certification flag from the engine
curl -s http://127.0.0.1:8787/api/jobs/1 | jq '.receipt.arbitration | {digest, certified, verdict, money}'

# 2. Read the contract's own verdict_digest on chain
stellar contract invoke --id CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2 \
  --source-account <any-funded-testnet-account> --network testnet \
  -- verdict_digest --job_id 1

# 3. Compare. They are the same 32 bytes (e51cc19f…2df471).
```

To read the mandate state:

```bash
stellar contract invoke --id CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27 \
  --source-account <any-funded-testnet-account> --network testnet \
  -- get_mandate --agent GBHSHJAWJVV2VS67LUIKJHMQ5KY6NHPABBXJBG2YDSAKJTS6WNVDZQUW
```

## Security

- **Testnet only.** Not audited. Do not put real money in it.
- **Custody:** funds sit in the contracts, never with the engine or the web app. The mandate holds the principal's budget; the escrow holds job money.
- **Keys:** private keys live only in a git-ignored `engine/.env`. No secret key is in the web bundle, in git, or in any committed file. All deployed keys are throwaway Testnet keys.
- **Owner powers:** fee and guard changes only affect new jobs. Fees are capped on chain (platform ≤ 5%, arbitration ≤ 10%, protocol cut ≤ 50%, referral share ≤ 50%).
- **Signed verdicts:** every verdict must match the contract's own `verdict_digest` and be inside the parties' offers, the rule band and the time windows.
- **Mandate limits:** `set_mandate`, `revoke` and `sweep` are principal-only; the agent key can only call `create_job`, `accept_delivery` and `dispute_delivery`, inside the policy.

## License

MIT, see [`LICENSE`](LICENSE). Copyright (c) 2026 Vishnuraj.
