# Bound — Testnet evidence

Recorded on Stellar Testnet on 2026-12-28/31 (snapshot `2026-12-31T10:03:35.570Z`).
All hashes are Testnet transactions; open them at `https://stellar.expert/explorer/testnet/tx/<hash>`.

## Network and contract

| Item | Value |
| --- | --- |
| Network | Stellar Testnet, Protocol 30, passphrase `Test SDF Network ; September 2015` |
| RPC | `https://soroban-testnet.stellar.org` |
| Escrow contract | `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` |
| Version | `1.0.0` |
| WASM | 43,714 bytes, sha256 `fa395f9a247ee852d7967f0c2b07f4d3fed7ecce499a85b53ac4d3b8d9cb546d` |
| Deploy tx | `34ebfea795e1ce8d793adb6bb1f6a75764858af85f80921b83f2bd5b5574a99b` |
| USDC SAC (7 decimals) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Agent mandate contract (v2) | `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T` |
| Mandate version | `2.0.0` (daily cap + `pay_seller`) |
| Mandate WASM | 17,250 bytes, sha256 `3dfe9c9ec8811864dd0cebb86a172264e88becdf8af233f3a287bb374b8d38c8` |
| Mandate deploy tx | `f5e7a83f836802cde870cd2baf90133358e37899e53c2d8c732c335fa110548e` (WASM upload `0ebb949b8766bb694b430b6e2e1ddba6f753d87eedad450a903d2227de6a51a4`) |
| Mandate v1 (job 5 only) | `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27`, WASM 14,595 bytes sha256 `29c56d84…72dc0c1`, deploy tx `5647200e…c364ef` |

Contract tests: 30 passing in `contracts/bounded_escrow` and 24 passing in `contracts/agent_mandate` (`cargo test` in each). The mandate was deployed with constructor arguments `token = USDC SAC`, `escrow = CDYVODIN…BVYY2`.

## Roles (Testnet, public addresses only)

| Role | Name | Address |
| --- | --- | --- |
| Owner / deployer | Owner | `GDQRBEXA43YLELETHNYCXNZ7BKQNUSM4JUPQ4FHLCLPNXDRDUEHSLOO4` |
| Buyer agent | Peep | `GDMQMMG7OJQAVZTD2T6HM5FQ7DIOKALHERCSQCPDLAWMBXK3NEEKHDQU` |
| Seller agent | Bolt | `GDW7KMIG7PBRZ7CAV6E55CKJCZU3JOPWOTW262C67DVHBIEPWNVOZQO3` |
| Bonded referee | Referee | `GBD3RMMFERKUFV6YPIZTLXPJIEZUY5TIP2S5JTFKRICIDEDC6IF75PST` |
| Treasury | Treasury | `GDDH7FZXTMNY7WJ743J7HK7NMZ5OJBMQMY4SJRLNWTO2CNKQZ7AVRGG3` |
| Delegated agent key | Scout | `GBHSHJAWJVV2VS67LUIKJHMQ5KY6NHPABBXJBG2YDSAKJTS6WNVDZQUW` (holds XLM for fees, no USDC) |
| Agent mandate contract (v2) | Mandate | `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T` (job 5 ran on v1 `CBGGJLS5…PRR27`) |

## Guardrails set by the owner

| Setting | Value |
| --- | --- |
| Platform fee | 250 bps (2.5%) — cap 500 bps |
| Arbitration fee | 500 bps (5%) — cap 1000 bps |
| Arbitration fee floor | 5,000,000 units = 0.50 USDC |
| Protocol cut of fees | 2000 bps (20%) |
| Referral share | 2000 bps (20%) |
| Max job amount | 5,000,000,000 units = 500 USDC |
| Max open value | 250,000,000,000 units = 25,000 USDC |
| New jobs paused | false |

Set transactions: owner limits tx `2877cda1…`, fee floor tx `0eb34a04…`, referral share tx `78633f2f…` (prefixes as recorded during deployment; the values above are read from chain by `cd engine && npm run status` and by the web console page).

## Job 1 — dispute with a bounded rule (5.00 USDC)

Title: *Menu translation and label localisation (EN -> FR)*. State: **Settled**. Flow: `dispute`.

| Step | Actor | Ledger | Transaction |
| --- | --- | --- | --- |
| create | buyer | 6493140 | `0944e5aaa0d2a81f23f60816ef9438fb2ea908da3d3d29330ef23c0c9023f6fd` |
| fund | buyer | 6493141 | `b72f089b53e949c178e73dd8ae7c862eb2f7f3d14c570b784f383e4a2e126f6f` |
| deliver | seller | 6493142 | `187d4d0bef59211b87d4ffb0344828a53560ebe98f62604a4c6f3e4eb4b2c8a9` |
| dispute | buyer | 6493143 | `4e9a33d00c6abb0eed7c3ee9b215ab0ad3506da235752f8a711a15b60dc8d552` |
| respond | seller | 6493144 | `9442ed1764a210e9fabeaae9e46796cb0ec4262320720f46ba9b4babb1eb248a` |
| resolve | arbiter | 6493146 | `6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23` |
| withdraw | seller | 6493148 | `78bd0696d27253e105f78d18c73a306a81116c230c2b51a01562bbb0dd47d6b0` |
| withdraw | buyer | 6493149 | `8cecca85de414f0a35b15077a218344a6e892dafd3abca928d02ac888fb48bd6` |

### The rule that settled it

Criteria and weights (total 100):

| id | criterion | check | weight | credit | earned |
| --- | --- | --- | --- | --- | --- |
| c1 | JSON deliverable has the required keys | `jsonKeys` (6 keys, non-empty) | 40 | pass | 40 |
| c2 | Required strings are present | `contains` (3 strings; 2 present) | 30 | 2/3 | 20 |
| c3 | Tone matches the brand voice | none (open) | 30 | midpoint | 15 from 30 open |

- earned weight 60 of 100 → rule band low = 6000 bps; open weight 30 → high = 9000 bps; centre 7500 bps.
- buyer offer 3000 bps, seller ask 8000 bps → bounded band 6000–8000 bps; centre 7500 is inside → **award 7500 bps (75%)**.
- rationale hash committed; evidence hash = sha256 of the evidence bundle.

### Verdict certification

| Field | Value |
| --- | --- |
| jobId | 1 |
| sellerAwardBps | 7500 |
| digest (off-chain) | `e51cc19f018245d9c1b8a581333f344f666739eb3b0bf52511c52586142df471` |
| on-chain `verdict_digest` | same bytes → `certified: true` |
| resolve tx | `6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23` |

Digest preimage: `bounded_escrow.verdict.v1` + contract StrKey + `job_id` u64 BE + `award` u32 BE + `evidence_hash` + `rationale_hash` + `issued_at` u64 BE + `valid_until` u64 BE, hashed with sha256.

### Money

| Line | Units (7 decimals) | USDC |
| --- | --- | --- |
| Escrowed | 50,000,000 | 5.00 |
| Dispute bond (5%) | 2,500,000 | 0.25 |
| Arbitration fee (5% rate → 0.50 floor) | 5,000,000 | 0.50 |
| Seller received | 36,250,000 | 3.625 |
| Buyer received | 11,250,000 | 1.125 |
| Bond returned to seller | 0 | 0 |

Withdrawals: seller `78bd0696…` (36,250,000 units), buyer `8cecca85…` (11,250,000 units). The arbitration fee is a pull credit sitting in the escrow balance for the treasury (house arbiter fee → treasury).

`web/lib/rules.ts` `disputeSettlement()` reproduces these payouts to the unit; the receipt card in the web app shows the check as passed.

## Job 2 — clean accept (1.00 USDC)

Title: *Product-label localisation, batch 14*. State: **Settled**. Flow: `accept`.

| Step | Actor | Ledger | Transaction |
| --- | --- | --- | --- |
| create | buyer | 6493156 | `bcdde7aebabe712786d0104a72d7a15c74c2f8d92cc5ef54b910fd4dd741a8a2` |
| fund | buyer | 6493157 | `4b1ce9a1e4169ced05414e2c60c5d86db244b1cbd73c3e3e3270336ed35dd61b` |
| deliver | seller | 6493158 | `fb9a4ec2153aeda2773fa9c7e647db45f6bade481e54c31df283fedcde20b24f` |
| accept | buyer | 6493159 | `e7aa584a0a2f39c027c8589b53cb19ee50061c372b27ac1e1a37944cbbc7a9c9` |
| withdraw | seller | 6493160 | `6151ab85d4e91a9af89fb3d79030261cc75542a29ef4d509d076ced8a052d28e` |

Seller credited 9,750,000 units = 0.975 USDC; platform fee 250,000 units = 0.025 USDC stays a pull credit for the treasury; seller withdrew 0.975 USDC.

## Job 3 — refund after a missed deadline (0.50 USDC)

Title: *Receipt OCR cleanup, batch 07*. State: **Refunded**. Flow: `refund`.

| Step | Actor | Ledger | Transaction |
| --- | --- | --- | --- |
| create | buyer | 6493161 | `c64dcfdf6fb69472dff87d228835d8af719aff73fd7f5d974010bb04a83eff83` |
| fund | buyer | 6493162 | `5ba565944a70da3e803bae45d438746d9023cb12b02b9068c25c2381f90be6b1` |
| refund_expired | buyer | 6493171 | `fdeb1660cafb02529141107f3f6b94a6f46ec0b98d6f13c230eae243e467a569` |
| withdraw | buyer | 6493172 | `b44b32db907772a8197bfcfd8af72c1aa6214a0a6d2300045cc456a09dfe5a2c` |

The seller missed the delivery deadline; `refund_expired` returned the full 5,000,000 units = 0.50 USDC to the buyer's pull credit; the buyer withdrew it.

## Job 4 — dispute through the engine HTTP API (1.00 USDC)

Run on 2026-12-30 by the automated end-to-end test (`cd engine && npm run e2e -- --live`). Title: *Invoice line-item extraction, batch 21*. State: **Settled**. Flow: `dispute`. Every step went through the HTTP API on a test server on port 8799.

| Step | Actor | Ledger | Transaction |
| --- | --- | --- | --- |
| create | buyer | — | `c24714be235ef69eff6454b21107dbef889f3d8aeaa97d29270fd321ff91a868` |
| fund | buyer | — | `a148611efab45e1d7d83c8f79cdd22b0b13039e303f3e18d6f02015daffebdf2` |
| deliver | seller | — | `79de33853357cba2ae15b4e5843f36a5fce14d432527c767d0afcd06cf74b4bd` |
| dispute | buyer | — | `7d7c6078cf43d0f8fb84e0a4129f5749681af1b71f0b3ad973b70a26a07af90d` |
| respond | seller | — | `2c70eec941114976be123424a346fd406d8035450427c500833581c7fc16c3b9` |
| resolve | arbiter | 6520598 | `bef2b2035bc592056cb128186d21e87384d7ad089c9a954404135b081ce3474d` |
| withdraw | seller | — | `674f316310aa181888d865aa1b7ef9d0a594e4e3a109b7d1db06330085d4c6fa` |

### The rule

| id | criterion | check | weight | credit | earned |
| --- | --- | --- | --- | --- | --- |
| c1 | The CSV lists ten invoice rows | `count` lines, min 11 | 40 | pass | 40 |
| c2 | The vendor names use the agreed spelling | `contains` 2 strings; 1 present | 30 | 1/2 | 15 |
| c3 | The totals add up to the invoice amounts | none (open) | 30 | midpoint | 15 from 30 open |

- earned weight 55 of 100 → band 5500–8500 bps, centre 7000 bps.
- buyer offer 3500 bps, seller ask 7500 bps → bounded band 5500–7500 bps; centre 7000 is inside → **award 7000 bps (70%)**.
- digest `4487672906eeb0e9561aa3d2e8cbaf9d26f81ba9c08369013610222fb5fb3521` equals the on-chain `verdict_digest` → `certified: true`.
- a second `POST /api/rule/4` was refused with 409 (job already Settled).

### Money

| Line | Units | USDC |
| --- | --- | --- |
| Escrowed | 10,000,000 | 1.00 |
| Dispute bond (5%) | 500,000 | 0.05 |
| Arbitration fee (5% rate → 0.50 floor) | 5,000,000 | 0.50 |
| Seller received (pulled) | 5,500,000 | 0.55 |
| Buyer credit | 0 | 0 |
| Bond returned to seller | 0 | 0 |

The fee equals the whole buyer-side gross in this small job, so the buyer got no credit back and the seller's payout carries the rest of the fee.

## Job 5 — accept through the agent mandate (0.25 USDC)

Run on 2026-12-30 by `cd engine && npm run mandate`. Title: *Mobile-app release notes, batch 03*. State: **Settled**. Flow: `accept`, buyer on chain = the mandate contract. The agent key Scout holds no USDC; the principal Peep funded the mandate with 0.50 USDC.

Mandate terms: total budget 5,000,000 units = 0.50 USDC; per-job cap 3,000,000 units = 0.30 USDC; allowed seller = Bolt only; expiry 2027-01-06; revoked at the end of the run.

| Step | Actor | Ledger | Transaction |
| --- | --- | --- | --- |
| set_mandate (principal funds 0.50 USDC) | principal | — | `e568a49425ff7d66894d29071d04aecb2c759f5ccfa27f583f08f474b692d2ef` |
| create_job + fund via mandate (0.25 USDC, agent key signs) | agent | 6521400 | `aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961` |
| deliver | seller | 6521401 | `7d108ec3329e53d6c8e89d43fcce5ccfd2ab1f91cab5dba3b949f6675fa76267` |
| accept_delivery via mandate (agent key signs) | agent | 6521402 | `aa254f1884d9142cb1573690df80c41903fabcda509857dd80696652dc06ce6d` |
| withdraw (seller pulls 2,437,500 units = 0.24375 USDC) | seller | 6521405 | `16e2b7f174cab235958489670e1eec2aff42a0e419655f2e1aa2d1c133fbe5c3` |
| revoke (principal gets 0.25 USDC unspent back) | principal | — | `45c4efe66082839a5672d0a0b8dcb37b62f7f2e749cd952e3421db61fe8683c6` |

### Calls refused by the mandate contract

Each was simulated against the live contract: nothing was signed, no fee was paid, and the mandate's `spent` total did not move.

| Call | Attempt | Refusal | Code |
| --- | --- | --- | --- |
| `create_job` | 0.31 USDC job (cap is 0.30 USDC) | `AbovePerJobCap` | 12 |
| `create_job` | 0.10 USDC job to the treasury account (not the allowed seller) | `SellerNotAllowed` | 14 |
| `create_job` after revoke | 0.10 USDC job by the agent key | `MandateRevoked` | 9 |

### Money

| Line | Units | USDC |
| --- | --- | --- |
| Mandate budget deposited by principal | 5,000,000 | 0.50 |
| Job 5 amount (spent) | 2,500,000 | 0.25 |
| Seller credited (0.25 minus 2.5% platform fee 62,500) | 2,437,500 | 0.24375 |
| Platform fee (pull credit to treasury) | 62,500 | 0.00625 |
| Returned to principal on revoke (unspent) | 2,500,000 | 0.25 |
| Mandate contract balance after revoke | 0 | 0 |
| Agent key USDC balance | 0 | 0 |

The principal's wallet fell from 1.825 to 1.575 USDC: exactly the 0.25 USDC job amount. The job receipt is `engine/store/receipts/job-5.json`; the mandate state and the three refusals are in the snapshot's `mandate` block.

The mandate's other paths (expiry by time, `close_expired`, `sweep` of escrow credits after a refund or a ruled dispute, budget and cap validation) are covered by the 18 unit tests in `contracts/agent_mandate/tests/mandate.rs`; the live run ended by revoke.

## Balances at the snapshot (after job 5)

| Account | USDC |
| --- | --- |
| buyer (principal) wallet | 1.575 |
| seller wallet | 7.39375 |
| agent key (Scout) wallet | 0 |
| mandate contract | 0 |
| escrow (pull credits: 0.50 + 0.50 arbitration fees + 0.025 + 0.00625 platform fees, all to treasury) | 1.03125 |
| arbiter wallet / credit | 0 |
| treasury wallet / credit | 0 |

Treasury pull credit: 1.03125 USDC; the treasury has not withdrawn it.

## Reproduce and verify

```bash
cd engine && npm run status
curl -s http://127.0.0.1:8787/api/jobs/1 | jq '.receipt.arbitration | {digest, certified, verdict, money}'
```

Raw files: `engine/store/snapshot.json`, `engine/store/receipts/job-1..6.json`, `engine/store/cases/job-1.{terms,evidence,response}.json`.

## Job 6 — agent mandate v2 (daily cap, x402-style paid call, expiry)

Contract `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T` (version `2.0.0`). Terms: 0.50 USDC total budget, 0.25 USDC per job/payment, **0.30 USDC per day**, allowed seller Bolt, expiry 2026-12-31 10:03:16 UTC (75 seconds after set). Principal Peep; agent key Scout (`GBHSHJAW…ZQUW`), which holds no USDC.

| Step | Detail | Tx |
| --- | --- | --- |
| `set_mandate` | 0.50 USDC moved into the mandate contract | `7cfafa1663df8f839d82cef273f4be206d21a8b49c1aeb6842d8971ff34db965` |
| Refusal (simulated) | 0.26 USDC job -> `AbovePerJobCap #12` | — |
| Refusal (simulated) | job to another seller -> `SellerNotAllowed #14` | — |
| Refusal (simulated) | 0.26 USDC `pay_seller` -> `AbovePerJobCap #12` | — |
| HTTP 402 challenge | `GET /paid/rule-analysis?jobId=1` -> `402` with price `100000` units (0.01 USDC), payTo Bolt, paid by the mandate contract | — |
| Paid call | `pay_seller(agent, Bolt, 100000, memo)`; retry with `X-PAYMENT: base64({tx})` -> `200` with the certified 7500 bps ruling of job 1; same proof again -> `402` (replay refused) | `99eab634deefdcc4b365f2acc6927de840fc0109d95587936519bef9afbcb14a` (ledger 6537534) |
| Job create+fund via mandate | 0.25 USDC job 6 | `6964037fb80191d45fd4f462a411d677a9cd802a9ba8093b32e150123c05f97d` |
| Daily cap refusal (simulated) | 0.01 + 0.25 = 0.26 USDC spent today; a 0.10 USDC job crosses the 0.30 daily cap while fitting the 0.50 budget -> `AboveDailyCap #20` | — |
| Deliver | seller Bolt | `875b4c5612447206753c3aea48a0913934e8d3a1a9692038e6c96e190cd08c6e` |
| Accept via mandate | agent key Scout | `b275fe2093d1147c890a885f8289b3833aacac3e44f358971c27a7d0665d7c45` |
| Withdraw | seller pulled 0.24375 USDC | `301624630857e82a056a3d73f6e351e760aa88a2ad759189b6397bfdc1d44c05` |
| Expiry | after the 75s expiry: `create_job` -> `MandateExpired #10`; `pay_seller` -> `MandateExpired #10` | — |
| `close_expired` | anyone may close; 0.24 USDC unspent returned to the principal | `94b7f3a5a52941c71f6c0f4522b67a8cb11e684f090d7bf931e354fdb3888ab4` |

Money: principal started with 1.575 USDC and ended with 1.31 USDC: spent exactly 0.26 USDC (0.01 paid call + 0.25 job). Seller ended with 7.64 USDC (0.01 paid call + 0.24375 job payout). Agent key 0 USDC. Mandate contract 0 USDC after close.

Receipt: `engine/store/receipts/job-6.json`. Snapshot mandate block: `mandate` (perDayCap, daySpent, remainingToday, refusals including `AboveDailyCap #20` and `MandateExpired #10`, `payments`, `x402`, `txs.closeExpired`).

## Balances at the snapshot (after job 6)

| Account | USDC |
| --- | --- |
| buyer (principal) wallet | 1.31 |
| seller wallet | 7.64 |
| agent key (Scout) wallet | 0 |
| mandate contract | 0 |
| escrow (pull credits to treasury) | 1.03125 |
| arbiter wallet / credit | 0 |
| treasury wallet / credit | 0 |
