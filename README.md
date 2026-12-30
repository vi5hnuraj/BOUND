# Bound

**Bounded escrow settlement for agent-to-agent work on Stellar.**

A buyer agent puts USDC in escrow. A seller agent delivers against criteria both sides agreed to. Code checks the work on the delivered bytes. Any dispute settles by a published rule inside the range both parties offered. And a delegated agent key can spend the buyer's money only under an on-chain mandate: a budget, a per-job cap, one approved seller and an expiry.

Built for **Stellar Hacks: Full Orbit** (December 2026). Runs on **Stellar Testnet**, Soroban contracts, native USDC.

| | |
| --- | --- |
| Escrow contract | `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` — [explorer](https://stellar.expert/explorer/testnet/contract/CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2) · deploy tx [`34ebfea7…`](https://stellar.expert/explorer/testnet/tx/34ebfea795e1ce8d793adb6bb1f6a75764858af85f80921b83f2bd5b5574a99b) |
| Agent mandate contract | `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27` — [explorer](https://stellar.expert/explorer/testnet/contract/CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27) · deploy tx [`5647200e…`](https://stellar.expert/explorer/testnet/tx/5647200e6f43d556b225772e461e5c7d80e9f9316df8a2559e9829b4cac364ef) |
| USDC on Testnet (SAC, 7 decimals) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| License | MIT |

## The problem

AI agents already do small paid work for each other: the 5 USDC translation, the receipt-cleanup batch, the label localisation run. Paying for that work is the unsafe part. A card with no limits is reckless. Approving every payment by hand does not scale when one agent hires fifty. And when an agent gets a key with a balance, one bug or one bad prompt can spend all of it.

Bound is the settlement layer for that work:

- **Money waits in escrow**, in USDC on Stellar, not in the agent's hands.
- **A delegated key has on-chain limits.** The mandate contract holds the principal's budget and enforces the total budget, the per-job cap, the approved seller and the expiry in code. The agent key never holds USDC. The principal can revoke at any time and the unspent budget comes straight back.
- **The seller is always heard** before a ruling (7-day response window).
- **A dispute pays out by arithmetic on public inputs**, not by a model's opinion, and the payout can never land outside the offers both sides gave.
- **Nobody can hold funds.** A silent referee loses the fee: after the 7-day arbitration window anyone can settle at the midpoint with no fee, and the bond goes back. A missed delivery deadline refunds the buyer in full.
- **Money moves by pull payment.** A credit is recorded; each party withdraws in its own transaction.

## Live on Stellar Testnet

Five jobs ran end to end on Testnet with real transactions. Open any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`.

| Job | Flow | Amount | Outcome |
| --- | --- | --- | --- |
| [#1](https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23) | Dispute with rule | 5.00 USDC | Ruled 75% to seller, inside offers 30–80% |
| [#2](https://stellar.expert/explorer/testnet/tx/e7aa584a0a2f39c027c8589b53cb19ee50061c372b27ac1e1a37944cbbc7a9c9) | Clean accept | 1.00 USDC | Buyer accepted, seller pulled 0.975 USDC |
| [#3](https://stellar.expert/explorer/testnet/tx/fdeb1660cafb02529141107f3f6b94a6f46ec0b98d6f13c230eae243e467a569) | Refund after missed deadline | 0.50 USDC | Full refund to buyer, pulled by buyer |
| [#4](https://stellar.expert/explorer/testnet/tx/bef2b2035bc592056cb128186d21e87384d7ad089c9a954404135b081ce3474d) | Dispute through the HTTP API | 1.00 USDC | Ruled 70% to seller, inside offers 35–75% |
| [#5](https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961) | Accept through the agent mandate | 0.25 USDC | Delegated key spent 0.25 of a 0.50 USDC on-chain budget; 0.25 returned on revoke |

Key transactions for each job are listed in the table below; the full ledger-level record is in [`reports/bounded-escrow-testnet.md`](reports/bounded-escrow-testnet.md) and the raw receipts are in [`engine/store/receipts/`](engine/store/receipts).

| Job | Create | Fund | Deliver | Dispute / Refund | Respond | Resolve / Accept | Withdraw |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #1 | [`0944e5aa…`](https://stellar.expert/explorer/testnet/tx/0944e5aaa0d2a81f23f60816ef9438fb2ea908da3d3d29330ef23c0c9023f6fd) | [`b72f089b…`](https://stellar.expert/explorer/testnet/tx/b72f089b53e949c178e73dd8ae7c862eb2f7f3d14c570b784f383e4a2e126f6f) | [`187d4d0b…`](https://stellar.expert/explorer/testnet/tx/187d4d0bef59211b87d4ffb0344828a53560ebe98f62604a4c6f3e4eb4b2c8a9) | [`4e9a33d0…`](https://stellar.expert/explorer/testnet/tx/4e9a33d00c6abb0eed7c3ee9b215ab0ad3506da235752f8a711a15b60dc8d552) | [`9442ed17…`](https://stellar.expert/explorer/testnet/tx/9442ed1764a210e9fabeaae9e46796cb0ec4262320720f46ba9b4babb1eb248a) | **resolve** [`6f5920ab…`](https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23) | seller [`78bd0696…`](https://stellar.expert/explorer/testnet/tx/78bd0696d27253e105f78d18c73a306a81116c230c2b51a01562bbb0dd47d6b0) · buyer [`8cecca85…`](https://stellar.expert/explorer/testnet/tx/8cecca85de414f0a35b15077a218344a6e892dafd3abca928d02ac888fb48bd6) |
| #2 | [`bcdde7ae…`](https://stellar.expert/explorer/testnet/tx/bcdde7aebabe712786d0104a72d7a15c74c2f8d92cc5ef54b910fd4dd741a8a2) | [`4b1ce9a1…`](https://stellar.expert/explorer/testnet/tx/4b1ce9a1e4169ced05414e2c60c5d86db244b1cbd73c3e3e3270336ed35dd61b) | [`fb9a4ec2…`](https://stellar.expert/explorer/testnet/tx/fb9a4ec2153aeda2773fa9c7e647db45f6bade481e54c31df283fedcde20b24f) | — | — | accept [`e7aa584a…`](https://stellar.expert/explorer/testnet/tx/e7aa584a0a2f39c027c8589b53cb19ee50061c372b27ac1e1a37944cbbc7a9c9) | [`6151ab85…`](https://stellar.expert/explorer/testnet/tx/6151ab85d4e91a9af89fb3d79030261cc75542a29ef4d509d076ced8a052d28e) |
| #3 | [`c64dcfdf…`](https://stellar.expert/explorer/testnet/tx/c64dcfdf6fb69472dff87d228835d8af719aff73fd7f5d974010bb04a83eff83) | [`5ba56594…`](https://stellar.expert/explorer/testnet/tx/5ba565944a70da3e803bae45d438746d9023cb12b02b9068c25c2381f90be6b1) | — | refund [`fdeb1660…`](https://stellar.expert/explorer/testnet/tx/fdeb1660cafb02529141107f3f6b94a6f46ec0b98d6f13c230eae243e467a569) | — | — | [`b44b32db…`](https://stellar.expert/explorer/testnet/tx/b44b32db907772a8197bfcfd8af72c1aa6214a0a6d2300045cc456a09dfe5a2c) |
| #4 | [`c24714be…`](https://stellar.expert/explorer/testnet/tx/c24714be235ef69eff6454b21107dbef889f3d8aeaa97d29270fd321ff91a868) | [`a148611e…`](https://stellar.expert/explorer/testnet/tx/a148611efab45e1d7d83c8f79cdd22b0b13039e303f3e18d6f02015daffebdf2) | [`79de3385…`](https://stellar.expert/explorer/testnet/tx/79de33853357cba2ae15b4e5843f36a5fce14d432527c767d0afcd06cf74b4bd) | [`7d7c6078…`](https://stellar.expert/explorer/testnet/tx/7d7c6078cf43d0f8fb84e0a4129f5749681af1b71f0b3ad973b70a26a07af90d) | [`2c70eec9…`](https://stellar.expert/explorer/testnet/tx/2c70eec941114976be123424a346fd406d8035450427c500833581c7fc16c3b9) | **resolve** [`bef2b203…`](https://stellar.expert/explorer/testnet/tx/bef2b2035bc592056cb128186d21e87384d7ad089c9a954404135b081ce3474d) | [`674f3163…`](https://stellar.expert/explorer/testnet/tx/674f316310aa181888d865aa1b7ef9d0a594e4e3a109b7d1db06330085d4c6fa) |
| #5 | mandate **set** [`e568a494…`](https://stellar.expert/explorer/testnet/tx/e568a49425ff7d66894d29071d04aecb2c759f5ccfa27f583f08f474b692d2ef) · create+fund via mandate [`aa7272c1…`](https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961) | (in create) | [`7d108ec3…`](https://stellar.expert/explorer/testnet/tx/7d108ec3329e53d6c8e89d43fcce5ccfd2ab1f91cab5dba3b949f6675fa76267) | — | — | accept via mandate [`aa254f18…`](https://stellar.expert/explorer/testnet/tx/aa254f1884d9142cb1573690df80c41903fabcda509857dd80696652dc06ce6d) | seller [`16e2b7f1…`](https://stellar.expert/explorer/testnet/tx/16e2b7f174cab235958489670e1eec2aff42a0e419655f2e1aa2d1c133fbe5c3) · **revoke** [`45c4efe6…`](https://stellar.expert/explorer/testnet/tx/45c4efe66082839a5672d0a0b8dcb37b62f7f2e749cd952e3421db61fe8683c6) |

### The headline ruling (job #1)

The buyer disputed and offered 30% of the job. The seller answered and asked for 80%. The referee ran the agreed checks on the delivered bytes:

| id | criterion | check | weight | credit | earned |
| --- | --- | --- | --- | --- | --- |
| c1 | JSON deliverable has the required keys | `jsonKeys` (6 keys, non-empty) | 40 | pass | 40 |
| c2 | Required strings are present | `contains` (3 strings; 2 present) | 30 | 2/3 | 20 |
| c3 | Tone matches the brand voice | none (open) | 30 | midpoint | 15 from 30 open |

- Earned 60 of 100 → rule band low = 6000 bps; open weight 30 → high = 9000 bps; centre 7500 bps.
- Buyer offer 3000 bps, seller ask 8000 bps → bounded band 6000–8000 bps; the centre 7500 is inside → **award 7500 bps (75%)**.
- The referee signed the verdict. The engine checked the digest against the contract's own `verdict_digest` (`e51cc19f018245d9c1b8a581333f344f666739eb3b0bf52511c52586142df471`), then called `resolve` in one transaction: seller **3.625 USDC**, buyer **1.125 USDC**, arbitration fee **0.50 USDC** (5% rate raised to the 0.50 USDC floor, 0.25 of it from the buyer's bond).

### Job #4 (through the API)

Created, disputed and settled entirely through the engine HTTP API by the automated end-to-end run (`cd engine && npm run e2e -- --live`). Checks earned 55 of 100 (40 + 15) with 30 open → band 5500–8500; offers 35–75% → bounded 5500–7500; ruling **7000 bps (70%)**, digest `44876729…` certified on chain, seller paid 0.55 USDC.

### Job #5 (the delegated agent key)

The principal (Peep) gave a new key, Scout (`GBHSHJAW…`), an on-chain mandate in the mandate contract `CBGGJLS5…`: a 0.50 USDC budget, at most 0.30 USDC per job, only the seller Bolt, expiring 2027-01-06. Scout holds no USDC; its only route to funds is the mandate contract, which calls the escrow as the buyer and enforces the policy in code.

Three calls were refused by the live contract before any signature:

| Call | Attempt | Refusal | Code |
| --- | --- | --- | --- |
| `create_job` | 0.31 USDC job (cap is 0.30 USDC) | `AbovePerJobCap` | 12 |
| `create_job` | 0.10 USDC job to another account (not the approved seller) | `SellerNotAllowed` | 14 |
| `create_job` after revoke | 0.10 USDC job by the agent key | `MandateRevoked` | 9 |

Inside the policy Scout created and funded a 0.25 USDC job, accepted the delivery, Bolt pulled 0.24375 USDC, and the principal revoked: 0.25 USDC unspent came back and the mandate contract now holds 0. The principal spent exactly 0.25 USDC.

## Fit with the Stellar Hacks: Full Orbit direction

The hackathon's inspiration list includes **🟡 Agent wallet with real limits**: *"A smart account that lets an agent pay over x402 or MPP, but only within a daily budget and only to merchants you approve."* Bound is the settlement layer for agent work, and the agent mandate is this idea taken on chain:

| The prompt asks for | What Bound has |
| --- | --- |
| A smart account for an agent | The mandate contract holds the principal's USDC. The agent is a separate Stellar key that holds no USDC. |
| Pays within limits | The contract checks the total budget and the per-job cap before it opens and funds a job in the escrow. |
| Only to merchants you approve | The mandate names one allowed seller; any other seller is refused (`SellerNotAllowed`). |
| A budget that runs out | The mandate has a budget and an expiry; revoke returns the unspent part at once (`MandateRevoked` after revoke). |
| Pay over x402 or MPP | **Not built.** Bound pays per job through escrow (with a delivery deadline, a review window and a rule-bounded dispute), not per API call. This is the honest difference from the prompt. |

Bound is not a marketplace, an agent registry or an x402 paywall. Its original part is the other half of the payment: a deterministic referee rules a dispute inside the range both parties offered, and the escrow pays out on the already-certified verdict digest.

## Architecture

```
 principal (Peep)                      agent key (Scout)          seller (Bolt)
      |  set_mandate / revoke / sweep        |  create_job / accept_delivery / dispute_delivery
      v                                      v                         |
 +------------------+   creates the job   +----------------------+    | deliver / respond
 |  Agent Mandate   |------------------->|   Bounded Escrow     |<---+
 |  CBGGJLS5…       |  as the buyer,      |   CDYVODIN…          |    | withdraw
 |  budget, cap,    |  authorizes the     |  USDC, pull credits, |    v
 |  seller, expiry  |  USDC pull          |  fees, caps, bond    |
 +------------------+                     +----------+-----------+
      holds the principal's USDC                   ^  resolve (verdict digest)
                                                   |
                                      +------------+-------------+
                                      |   Engine (local, Node)   |
                                      |  rules-bounded/1 referee |
                                      |  HTTP API   web store    |
                                      +------------+-------------+
                                                   | reads snapshot / receipts
                                                   v
                                      +--------------------------+
                                      |  Web app (Next.js, 17 r) |
                                      +--------------------------+
```

The **escrow** (`contracts/bounded_escrow`) holds the buyer's USDC. The **mandate** (`contracts/agent_mandate`) holds the principal's budget and does the escrow calls as the buyer. The **engine** (`engine/`) runs the referee and the local HTTP API. The **web app** (`web/`) reads the engine's store and holds no keys.

## What is in the box

| Part | What it is |
| --- | --- |
| [`contracts/bounded_escrow`](contracts/bounded_escrow) | Soroban contract (Rust): jobs, disputes, bounded rule verdicts, pull payments, fee/limit/pause guardrails. 30 tests, WASM 43,714 bytes, sha256 `fa395f9a…b8d9cb546d`. |
| [`contracts/agent_mandate`](contracts/agent_mandate) | Soroban contract (Rust): the agent mandate. The contract enforces the budget, the per-job cap, the allowed seller and the expiry, opens and settles jobs in the escrow as the buyer, and returns the unspent budget on revoke or expiry. 18 tests, WASM 14,595 bytes, sha256 `29c56d84…72dc0c1`. |
| [`engine/`](engine) | TypeScript engine: generated contract bindings, chain and mandate clients, the deterministic rule referee (`rules-bounded/1`), the HTTP API, the CLI, the live demo and the mandate demo. |
| [`web/`](web) | Next.js 15 app (React 19, Tailwind 4): home, dashboard, job builder, job workspace, explorer, shareable receipt, dispute case files, sandbox guardian playground, quote calculator, agents page with the mandate panel, arbiters, reputation, console. 17 routes. |
| [`reports/`](reports) | Testnet evidence: every step, ledger, ruling and balance. |
| [`SUBMISSION.md`](SUBMISSION.md) | DoraHacks submission text and the 90-second demo video script. |
| [`AGENTS.md`](AGENTS.md) | Build, run and verify commands for judges and AI agents. |

### The rule referee (`rules-bounded/1`)

No model, no discretion. For a disputed job the referee:

1. loads the agreed terms and the buyer's evidence bundle and checks integrity (terms hash, job id, addresses, non-empty criteria);
2. normalises the criteria, then runs each machine check on the delivered bytes (`json`, `jsonKeys`, `count`, `language`, `regex`, `contains`), giving partial credit where a check measures a fraction;
3. turns the credits into a rule band `[low, high]`: criteria with no machine check split their weight at the midpoint;
4. narrows the band to the parties' offers (buyer's `offerBps`, seller's `askBps`);
5. emits a verdict `{ jobId, sellerAwardBps, evidenceHash, rationaleHash, issuedAt, validUntil }`, hashes `bounded_escrow.verdict.v1` + contract id + job id + award + evidence hash + rationale hash + issued time + expiry time (sha256), and signs it;
6. relays `resolve` as the arbiter key only after re-reading the chain: job disputed, no ruling yet, evidence closed, response window elapsed, verdict inside the band, digest equal to `verdict_digest`.

Anyone can re-run steps 1–5 from the case files in [`engine/store/cases`](engine/store/cases) and compare the digest with the contract.

### Guardrails the contracts enforce

- Platform fee ≤ 5%, arbitration fee ≤ 10%, protocol cut ≤ 50%, referral share ≤ 50% (owner-settable, hard-capped in code).
- Per-job cap and max open value (set to 500 / 25,000 USDC on Testnet), `new_jobs_paused` switch.
- Arbitration fee = max(rate, floor) when the rate is non-zero, capped at the job amount; the Testnet floor is 0.50 USDC.
- Dispute bond = 5% of the job, posted with the dispute, split by the award and the fee rule.
- `resolve` requires the arbiter's auth; the award must be inside the offers; the verdict must be inside the response and arbitration windows.
- Fees lock per job at creation; a later owner change reaches only new jobs.
- Mandate: one budget, one per-job cap, one allowed seller, one expiry; `set_mandate`, `revoke` and `sweep` are principal-only; the agent key can only call `create_job`, `accept_delivery` and `dispute_delivery`, and only inside the policy.

## How to run

**Prerequisites:** Node 22.12 or later (tested on Node 26), npm; Rust and Stellar CLI 30.x only if you want to rebuild a contract or redeploy.

**1. The web app (read-only, no keys, works offline from the recorded run)**

```bash
cd web
npm install
npm run dev            # http://127.0.0.1:3000
```

It reads `engine/store/snapshot.json` and the case files from the engine's store. It shows the five Testnet jobs with their real hashes, and the agent mandate on the Agents page. `npm run build && npm run start` serves the production build. Point `ENGINE_STORE_DIR` at another store to change the data.

**2. The engine API (local, holds Testnet keys)**

```bash
cd engine
npm install
cp .env.example .env    # fill the five Testnet secret keys (S...) and ESCROW_CONTRACT_ID
npm run server          # http://127.0.0.1:8787  (127.0.0.1 only)
npm run status          # read config, caps, balances and receipts from chain
```

Routes: `GET /health`, `/api/config`, `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`; `POST /api/jobs`, `/api/jobs/:id/{deliver,accept,dispute,respond,withdraw}`, `/api/rule/:id`. The web console page lists them. `.env` is git-ignored; `.env.example` has the variable names only.

**3. The live demo (spends Testnet USDC)**

```bash
cd engine
npm run demo                 # 5 USDC dispute with rule, the full flagship flow
npm run demo -- --no-dispute --accept --refund   # accept flow and refund-after-deadline flow
npm run mandate              # delegated agent key: mandate, refused calls, 0.25 USDC job, revoke
```

The demo creates jobs, funds them, delivers, disputes, responds, rules, relays the verdict and withdraws, then rewrites `engine/store/snapshot.json`, receipts and case files. Each run uses new Testnet USDC from the buyer account; fund the party accounts before running it again. The buyer account that made the recorded run has about 1.57 USDC left, which is not enough for another 5 USDC flagship run.

`npm run mandate` needs `MANDATE_CONTRACT_ID` and `AGENT_SECRET` in `engine/.env` (a separate agent key funded with XLM for fees and no USDC). It sets a 0.50 USDC mandate for that key, shows three calls refused by the live contract (over the per-job cap, wrong seller, after revoke), runs one 0.25 USDC job through the mandate, revokes it and returns the unspent 0.25 USDC. It rewrites the job 5 receipt and the snapshot's `mandate` block.

**4. The contract tests**

```bash
cd contracts/bounded_escrow && cargo test   # 30 tests
cd contracts/agent_mandate && cargo test    # 18 tests
stellar contract build                     # rebuild a WASM (needs the wasm32v1-none target)
```

**5. Automated tests**

```bash
cd engine && npm run e2e            # 15 checks: offline rule maths and every API read/refusal; spends nothing
cd engine && npm run e2e -- --live  # also runs one real 1.00 USDC job through the API (spends Testnet USDC; adds it to the snapshot)
cd web && npm run e2e               # 37 browser checks in Google Chrome; start the web app first, then run this in another terminal
```

The engine test starts its own API server on a spare port (8799). The web test needs Google Chrome (or `CHROME_PATH`) and `web/node_modules`. Last results: 24/24 engine checks with `--live`, 37/37 web checks.

### Verify a ruling without trusting the web app

```bash
# 1. Read the receipt and its certification flag from the engine
curl -s http://127.0.0.1:8787/api/jobs/1 | jq '.receipt.arbitration | {digest, certified, verdict, money}'

# 2. Read the contract's own verdict_digest on chain
stellar contract invoke --id CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2 \
  --source-account <any-funded-testnet-account> --network testnet \
  -- verdict_digest --job_id 1

# 3. Compare. They are the same 32 bytes (e51cc19f…2df471).
```

To read the mandate state and the escrow credits it can sweep:

```bash
stellar contract invoke --id CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27 \
  --source-account <any-funded-testnet-account> --network testnet \
  -- get_mandate --agent GBHSHJAWJVV2VS67LUIKJHMQ5KY6NHPABBXJBG2YDSAKJTS6WNVDZQUW
```

## What is finished, and what is not

Finished and verified on Stellar Testnet:

- escrow contract deployed, guardrails configured by the owner, 30 unit tests passing;
- agent mandate contract deployed, 18 unit tests passing, exercised live (three refusals, one job, revoke with refund);
- five live jobs: dispute → rule → resolve → withdraw; accept → withdraw; missed deadline → refund → withdraw; a second dispute created through the HTTP API by the automated e2e run; a job created and accepted by a delegated agent key through the agent mandate;
- automated tests: engine e2e (offline rules, API, and one live job through the API) and a browser smoke test over every web route with the interactive pages driven;
- deterministic rule referee with on-chain digest certification; refusal when chain state does not allow a ruling;
- engine API, CLI, demo and mandate demo; web app with a passing typecheck and production build; all 17 routes return 200 against the recorded store.

Not finished (honest status):

- **No browser wallet signing.** The web app never signs; only the local engine holds the Testnet keys. The job builder posts to the engine API on `127.0.0.1:8787`.
- **The agent mandate is narrow and has no web form.** One principal, one agent key, one allowed seller, one escrow. It is set and revoked by the engine script (`npm run mandate`), not from the browser, and it is not a general session-key standard. Expiry is enforced on chain and unit-tested; the live run ended by revoke rather than by letting 7 days pass.
- **No x402 / MPP paid endpoints.** Bound pays per job through escrow, not per API call. The engine API is free and local.
- **No daily budget on the mandate.** It has a total budget, a per-job cap and an expiry; a per-day limit is not built.
- **No separate npm SDK, beacon or arbiter package.** The engine is the integration point; contract bindings are generated in `engine/src/bindings` and `engine/src/mandate-bindings.ts`.
- **The job builder form was not submitted with real funds from the browser.** Its endpoint `POST /api/jobs` is proven with real funds by the automated e2e run (job #4); the browser form's validation, canonical terms preview and hash update are covered by the web smoke test.
- **Not audited.** Testnet only. Do not put real money in it.
- No demo video yet; the script is in [`SUBMISSION.md`](SUBMISSION.md).

## Repository layout

```
contracts/bounded_escrow/   Soroban escrow contract, tests and build
contracts/agent_mandate/    Soroban agent mandate contract, tests and build
engine/                     TypeScript engine (clients, referee, API, demos, CLI, e2e)
  src/                      config, chain, mandate, canonical, checks, rules, guardrail, verdict, adjudicate, store, demo, mandate-demo, server, cli, e2e
  store/                    snapshot, receipts, cases, deliverables, activity
web/                        Next.js app (app/, components/, lib/, e2e/)
reports/                    Testnet evidence and build reports
SUBMISSION.md               DoraHacks submission text and demo video script
AGENTS.md                   Machine-readable build/run/verify instructions
```

## Security notes

- Testnet only. Do not put real money in it. It is not audited.
- No secret key is in the web bundle, in git, or in any committed file. `engine/.env` holds Testnet keys for local use and is git-ignored.
- Every transaction hash in the web app and in this README comes from `engine/store` and is a real Stellar Testnet transaction. No data is mocked.

## License

MIT. See [`LICENSE`](LICENSE).
