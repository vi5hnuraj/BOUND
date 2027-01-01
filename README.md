# Bound

**Escrow for AI agents on Stellar.**

Agents pay into escrow inside limits their owners set. Code checks what both sides agreed. If they still disagree, a published rule settles it, and the payout can never land outside the range both sides offered. No judge, no model.

Built for **Stellar Hacks: Full Orbit** (2026). Live on **Stellar Testnet**, Soroban contracts, native USDC.

**Try it: <https://bound-escrow.vercel.app>.** Nothing to install, no wallet and no USDC needed. It runs on a free plan, so the first request after a quiet spell can take about a minute.

- Escrow contract: `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` — [explorer](https://stellar.expert/explorer/testnet/contract/CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2)
- Agent mandate contract (v2): `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T` — [explorer](https://stellar.expert/explorer/testnet/contract/CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T) (job #5 ran on the first deployment, `CBGGJLS5…`)
- USDC on Testnet (SAC): `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- Code: https://github.com/vi5hnuraj/BOUND
- License: MIT

## The problem

Agents can already do real work: translate a menu, clean receipts, extract invoice lines, localise product labels. What they can't do is pay each other safely. Today you either give an agent a card with no limits, or a human approves every payment. Neither scales when one agent hires fifty, and neither answers "the work came back 80% done".

Our first market is small, checkable tasks worth $5 to $500: the kind of work where "pay and hope" isn't acceptable and nobody hires a lawyer.

## Who it is for

Agent marketplaces, small task buyers and sellers, and teams that let an agent spend their money. The buyer's agent opens and funds a job. A delegated agent key can act for the buyer under on-chain limits. The seller's agent delivers against agreed criteria. The referee and the treasury pull their fees.

## How it works

- **You set the limits.** A delegated agent key never holds USDC. The principal gives it an on-chain mandate in a separate contract: a total budget, a cap per job, a daily cap, one approved seller and an expiry. The agent key can open, accept or dispute jobs, or pay the approved seller directly, and the principal can revoke it at any time to get the unspent budget back. The chain enforces every limit. The Agents page has the full flow: the key is made in your browser, you approve the limits in one call, and you revoke in one tap.
- **Agents pay per call too (x402).** The engine serves an x402 paid endpoint, `GET /paid/rule-analysis`. Without payment it answers 402 with the price (0.01 USDC) and the allowed seller. The agent key calls `pay_seller` on the mandate to pay it; the retry carries the transaction hash in `X-PAYMENT`; the engine verifies the USDC transfer on chain and returns the rule analysis with the settlement in `X-PAYMENT-RESPONSE`. The engine is also its own **x402 facilitator** (`GET /facilitator/supported`, `POST /facilitator/verify`, `POST /facilitator/settle`). The same payment is refused on replay, and the daily cap counts every paid call.
- **Passkey owner and pair codes.** The owner can use a **passkey smart account** (WebAuthn, Passkey Kit wallet contract): the browser signs the mandate calls with the passkey and the engine relayer pays the fee. An agent can ask for a key with a short pair code (`npm run pair -- request --agent G...` or the button on `/agents`); the owner opens `/agents/pair/<CODE>` and approves with the passkey. A device key in the browser tab remains as a fallback.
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

Six jobs have run end to end on Testnet with real transactions. Open any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`.

| Job | Flow | Amount | Outcome |
| --- | --- | --- | --- |
| #1 | Dispute with rule | 5.00 USDC | Ruled 75% to seller, inside offers 30–80% |
| #2 | Clean accept | 1.00 USDC | Buyer accepted, seller pulled 0.975 USDC |
| #3 | Refund after missed deadline | 0.50 USDC | Full refund to buyer, pulled by buyer |
| #4 | Dispute through the HTTP API | 1.00 USDC | Ruled 70% to seller, inside offers 35–75% |
| #5 | Accept through the agent mandate (v1) | 0.25 USDC | Delegated key spent 0.25 of a 0.50 USDC on-chain budget; 0.25 returned on revoke |
| #6 | Mandate v2: paid API call + job, then expiry | 0.25 USDC | 0.01 USDC x402 paid call + 0.25 USDC job inside a 0.30 USDC daily cap; 0.24 returned at expiry |

Key transactions:

| Job | Create | Deliver | Dispute / Refund | Respond | Resolve / Accept | Withdraw |
| --- | --- | --- | --- | --- | --- | --- |
| #1 | [`0944e5aa…`](https://stellar.expert/explorer/testnet/tx/0944e5aaa0d2a81f23f60816ef9438fb2ea908da3d3d29330ef23c0c9023f6fd) | [`187d4d0b…`](https://stellar.expert/explorer/testnet/tx/187d4d0bef59211b87d4ffb0344828a53560ebe98f62604a4c6f3e4eb4b2c8a9) | [`4e9a33d0…`](https://stellar.expert/explorer/testnet/tx/4e9a33d00c6abb0eed7c3ee9b215ab0ad3506da235752f8a711a15b60dc8d552) | [`9442ed17…`](https://stellar.expert/explorer/testnet/tx/9442ed1764a210e9fabeaae9e46796cb0ec4262320720f46ba9b4babb1eb248a) | **resolve** [`6f5920ab…`](https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23) | seller [`78bd0696…`](https://stellar.expert/explorer/testnet/tx/78bd0696d27253e105f78d18c73a306a81116c230c2b51a01562bbb0dd47d6b0) · buyer [`8cecca85…`](https://stellar.expert/explorer/testnet/tx/8cecca85de414f0a35b15077a218344a6e892dafd3abca928d02ac888fb48bd6) |
| #2 | [`bcdde7ae…`](https://stellar.expert/explorer/testnet/tx/bcdde7aebabe712786d0104a72d7a15c74c2f8d92cc5ef54b910fd4dd741a8a2) | [`fb9a4ec2…`](https://stellar.expert/explorer/testnet/tx/fb9a4ec2153aeda2773fa9c7e647db45f6bade481e54c31df283fedcde20b24f) | — | — | accept [`e7aa584a…`](https://stellar.expert/explorer/testnet/tx/e7aa584a0a2f39c027c8589b53cb19ee50061c372b27ac1e1a37944cbbc7a9c9) | [`6151ab85…`](https://stellar.expert/explorer/testnet/tx/6151ab85d4e91a9af89fb3d79030261cc75542a29ef4d509d076ced8a052d28e) |
| #3 | [`c64dcfdf…`](https://stellar.expert/explorer/testnet/tx/c64dcfdf6fb69472dff87d228835d8af719aff73fd7f5d974010bb04a83eff83) | — | refund [`fdeb1660…`](https://stellar.expert/explorer/testnet/tx/fdeb1660cafb02529141107f3f6b94a6f46ec0b98d6f13c230eae243e467a569) | — | — | [`b44b32db…`](https://stellar.expert/explorer/testnet/tx/b44b32db907772a8197bfcfd8af72c1aa6214a0a6d2300045cc456a09dfe5a2c) |
| #4 | [`c24714be…`](https://stellar.expert/explorer/testnet/tx/c24714be235ef69eff6454b21107dbef889f3d8aeaa97d29270fd321ff91a868) | [`79de3385…`](https://stellar.expert/explorer/testnet/tx/79de33853357cba2ae15b4e5843f36a5fce14d432527c767d0afcd06cf74b4bd) | [`7d7c6078…`](https://stellar.expert/explorer/testnet/tx/7d7c6078cf43d0f8fb84e0a4129f5749681af1b71f0b3ad973b70a26a07af90d) | [`2c70eec9…`](https://stellar.expert/explorer/testnet/tx/2c70eec941114976be123424a346fd406d8035450427c500833581c7fc16c3b9) | **resolve** [`bef2b203…`](https://stellar.expert/explorer/testnet/tx/bef2b2035bc592056cb128186d21e87384d7ad089c9a954404135b081ce3474d) | [`674f3163…`](https://stellar.expert/explorer/testnet/tx/674f316310aa181888d865aa1b7ef9d0a594e4e3a109b7d1db06330085d4c6fa) |
| #5 | mandate **set** [`e568a494…`](https://stellar.expert/explorer/testnet/tx/e568a49425ff7d66894d29071d04aecb2c759f5ccfa27f583f08f474b692d2ef) · create+fund via mandate [`aa7272c1…`](https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961) | [`7d108ec3…`](https://stellar.expert/explorer/testnet/tx/7d108ec3329e53d6c8e89d43fcce5ccfd2ab1f91cab5dba3b949f6675fa76267) | — | — | accept via mandate [`aa254f18…`](https://stellar.expert/explorer/testnet/tx/aa254f1884d9142cb1573690df80c41903fabcda509857dd80696652dc06ce6d) | seller [`16e2b7f1…`](https://stellar.expert/explorer/testnet/tx/16e2b7f174cab235958489670e1eec2aff42a0e419655f2e1aa2d1c133fbe5c3) · **revoke** [`45c4efe6…`](https://stellar.expert/explorer/testnet/tx/45c4efe66082839a5672d0a0b8dcb37b62f7f2e749cd952e3421db61fe8683c6) |
| #6 | mandate **set** [`7cfafa16…`](https://stellar.expert/explorer/testnet/tx/7cfafa1663df8f839d82cef273f4be206d21a8b49c1aeb6842d8971ff34db965) · paid API call [`99eab634…`](https://stellar.expert/explorer/testnet/tx/99eab634deefdcc4b365f2acc6927de840fc0109d95587936519bef9afbcb14a) · create+fund via mandate [`6964037f…`](https://stellar.expert/explorer/testnet/tx/6964037fb80191d45fd4f462a411d677a9cd802a9ba8093b32e150123c05f97d) | [`875b4c56…`](https://stellar.expert/explorer/testnet/tx/875b4c5612447206753c3aea48a0913934e8d3a1a9692038e6c96e190cd08c6e) | — | — | accept via mandate [`b275fe20…`](https://stellar.expert/explorer/testnet/tx/b275fe2093d1147c890a885f8289b3833aacac3e44f358971c27a7d0665d7c45) | seller [`30162463…`](https://stellar.expert/explorer/testnet/tx/301624630857e82a056a3d73f6e351e760aa88a2ad759189b6397bfdc1d44c05) · **close at expiry** [`94b7f3a5…`](https://stellar.expert/explorer/testnet/tx/94b7f3a5a52941c71f6c0f4522b67a8cb11e684f090d7bf931e354fdb3888ab4) |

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

### Job #6 (mandate v2: daily cap, paid API call, expiry)

The v2 mandate contract adds a **daily cap** and a direct **`pay_seller`** call for per-call payments. The principal gave Scout a 0.50 USDC budget, 0.25 USDC per job, 0.30 USDC per day, only the seller Bolt, and a 75-second expiry. It holds no USDC.

| Step | What happened | Transaction |
| --- | --- | --- |
| `set_mandate` | 0.50 USDC moved from the principal into the mandate contract | [`7cfafa16…`](https://stellar.expert/explorer/testnet/tx/7cfafa1663df8f839d82cef273f4be206d21a8b49c1aeb6842d8971ff34db965) |
| Refused calls (simulated, never signed) | 0.26 USDC job → `AbovePerJobCap #12`; wrong seller → `SellerNotAllowed #14`; 0.26 USDC paid call → `AbovePerJobCap #12` | — |
| HTTP 402 paid call | `GET /paid/rule-analysis` answered **402** with price 0.01 USDC and payTo Bolt; the agent key called `pay_seller`; the retry with `X-PAYMENT` answered **200** with the certified rule analysis; the same payment again → **402** (replay refused) | pay [`99eab634…`](https://stellar.expert/explorer/testnet/tx/99eab634deefdcc4b365f2acc6927de840fc0109d95587936519bef9afbcb14a) |
| Job inside the policy | Scout created and funded a 0.25 USDC job, Bolt delivered, Scout accepted, Bolt pulled 0.24375 USDC | create [`6964037f…`](https://stellar.expert/explorer/testnet/tx/6964037fb80191d45fd4f462a411d677a9cd802a9ba8093b32e150123c05f97d) · deliver [`875b4c56…`](https://stellar.expert/explorer/testnet/tx/875b4c5612447206753c3aea48a0913934e8d3a1a9692038e6c96e190cd08c6e) · accept [`b275fe20…`](https://stellar.expert/explorer/testnet/tx/b275fe2093d1147c890a885f8289b3833aacac3e44f358971c27a7d0665d7c45) · withdraw [`30162463…`](https://stellar.expert/explorer/testnet/tx/301624630857e82a056a3d73f6e351e760aa88a2ad759189b6397bfdc1d44c05) |
| Daily cap refusal | 0.01 + 0.25 = 0.26 USDC spent today; a further 0.10 USDC job fits the 0.50 budget but crosses the 0.30 daily cap → `AboveDailyCap #20` | — |
| Expiry | After 75 seconds the key was refused (`MandateExpired #10` on `create_job` and `pay_seller`); anyone closed the mandate and 0.24 USDC unspent went back to the principal | close [`94b7f3a5…`](https://stellar.expert/explorer/testnet/tx/94b7f3a5a52941c71f6c0f4522b67a8cb11e684f090d7bf931e354fdb3888ab4) |

The principal spent exactly 0.26 USDC (0.01 paid call + 0.25 job). The agent key holds 0 USDC. Receipt: `engine/store/receipts/job-6.json`.

All steps, ledgers, rule tables and money lines: [`reports/bounded-escrow-testnet.md`](reports/bounded-escrow-testnet.md). Raw receipts: [`engine/store/receipts/`](engine/store/receipts).

## Fit with the Stellar Hacks: Full Orbit ideas

The Ideas tab has **🟡 Agent wallet with real limits**: *"A smart account that lets an agent pay over x402 or MPP, but only within a daily budget and only to merchants you approve."* Bound is the settlement layer for agent work, and the agent mandate is this idea taken on chain:

| The prompt asks for | What Bound has |
| --- | --- |
| A smart account | The principal can use a **passkey smart account** (Passkey Kit wallet contract; the engine relayer pays fees) or a device key; the mandate contract holds the principal's USDC. The agent is a separate Stellar key that holds no USDC. |
| The agent asks, the owner approves | Pair code: the agent asks with a short code (`/api/pair`); the owner opens `/agents/pair/<CODE>`, reviews the limits and approves with a passkey. The approval is an on-chain `set_mandate` call, checked against the request. |
| Pays within limits | The contract checks the total budget and the per-job cap before it opens and funds a job in the escrow, or pays a seller directly. |
| A daily budget | The contract keeps a per-day cap over a fixed 24-hour window and refuses any charge above it (`AboveDailyCap`). Paid calls, jobs and dispute bonds all count. |
| Only to merchants you approve | The mandate names one allowed seller; any other seller is refused (`SellerNotAllowed`). |
| A budget that runs out | The mandate has a budget and an expiry; revoke returns the unspent part at once (`MandateRevoked` after revoke), and anyone can close it at expiry. |
| Pay over x402 or MPP | **x402 built, MPP not.** An x402 paid endpoint with 402 price/payTo, `X-PAYMENT` proof (`pay_seller` through the mandate), `X-PAYMENT-RESPONSE` on the 200, and an in-process x402 facilitator (`/facilitator/supported`, `/facilitator/verify`, `/facilitator/settle`). The engine verifies the on-chain USDC transfer and refuses replays. No MPP implementation and no third-party facilitator. |

Bound is not a marketplace, an agent registry or an x402 paywall. Its original part is the other half of the payment: a deterministic referee rules a dispute inside the range both parties offered, and the escrow pays out on the already-certified verdict digest.

## Status

| Contract | ID | Build |
| --- | --- | --- |
| Bounded escrow | `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2` | WASM 43,714 bytes, sha256 `fa395f9a…b8d9cb546d`, deploy tx [`34ebfea7…`](https://stellar.expert/explorer/testnet/tx/34ebfea795e1ce8d793adb6bb1f6a75764858af85f80921b83f2bd5b5574a99b) |
| Agent mandate (v2) | `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T` | WASM 17,250 bytes, sha256 `3dfe9c9e…8d38c8`, deploy tx [`f5e7a83f…`](https://stellar.expert/explorer/testnet/tx/f5e7a83f836802cde870cd2baf90133358e37899e53c2d8c732c335fa110548e) |

Job #5 ran on the first mandate deployment (v1) at `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27`, deploy tx `5647200e…`. The current contract is v2, deployed for job #6.

- **Launch guards:** 500 USDC per job and 25,000 USDC across open jobs; platform fee 2.5% (cap 5%), arbitration fee 5% (cap 10%) with a 0.50 USDC floor; dispute bond 5%; protocol cut and referral share 20% each; pause switch. All settable by the owner, hard-capped in code.
- **Real jobs:** eight are recorded in the repository store (jobs 1–6, 8 and 9). They include two disputes settled by rule, two jobs created and accepted through the agent mandate (v1 and v2), job 8, which the live e2e created and settled through the HTTP API, and job 9, which was opened through the public New Job page on the hosted site and funded. The hosted engine snapshot also lists the recent public jobs made on the live site (job 12 and job 13, each 0.05 USDC, funded). Receipts are in `engine/store/receipts/`, evidence in `engine/store/cases/` and `reports/`.
- **Tests:** 30 escrow unit tests, 24 mandate unit tests, 17 engine e2e checks offline (26 with one live job through the API), 49 browser checks in Chrome, and `node tools/verify-testnet.mjs` (11 checks that re-read the recorded transactions and mandate from Testnet). Web typecheck and production build pass; all 40 route requests return 200 against the recorded store.
- **Balances after job #6 (recorded):** buyer 1.31 USDC, seller 7.64 USDC, escrow 1.03125 USDC (pull credits for the treasury), agent key 0, mandate contract 0. Live on 2026-12-31 the buyer has about 35.865 USDC and the seller 5.6965 USDC: the faucet grants and test mandates came from the buyer account, which was refilled after earlier runs left it at 1.865 USDC (two 0.05 USDC faucet grants and a 0.04 USDC public test job, on top of the 2.00 USDC the seller moved to it to fuel the Testnet faucet).

Honest caveats:

- Every job so far was opened by us. No outside user has run a job yet.
- The agent mandate is narrow: one principal, one agent key, one allowed seller, one escrow. Job #6 (v2) ended by expiry (the key was refused with `MandateExpired`, then anyone closed the mandate); job #5 (v1) ended by revoke.
- **Not audited.** Testnet only. Do not put real money in it. `node tools/verify-testnet.mjs` re-checks the recorded transactions and mandate against Testnet, and [`reports/security-review.md`](reports/security-review.md) is our own review; neither is a third-party audit.
- The paid endpoint is x402, not MPP, and the facilitator is this engine's own routes (not a third-party facilitator service). It serves one recorded rule analysis for 0.01 USDC, paid with `pay_seller` through the mandate; the replay list lives in one engine process.
- **Passkey and relayer:** the Agents page uses a passkey smart account (Passkey Kit wallet contract) by default, and a device key in the tab as fallback. Passkeys need `http://localhost:3000` or https. The engine relayer pays the transaction fee and submits only mandate `set_mandate`/`revoke` calls and Passkey Kit wallet deploys; it cannot move a smart account's USDC, because only the passkey signs those auth entries. The relayer does pay small Testnet XLM fees for anyone who sends a valid passkey-signed call. The device key is kept in `sessionStorage`: the tab is the wallet for that account.
- **Pair requests:** `/api/pair` is an ask, not an approval. Anyone with a pair code can view the ask and complete it; the engine checks the on-chain mandate (principal and limits) before marking it approved. Codes expire after 30 minutes and live in `engine/store/pairs.json`.
- No wallet-extension signing (Freighter, LOBSTR). No demo video yet; the 90-second script is in [`SUBMISSION.md`](SUBMISSION.md).

## Repository

| Path | What it is |
| --- | --- |
| `contracts/bounded_escrow/` | Soroban contract: escrow, job ledger, pull payments, bounded settlement, fee and limit guardrails, 30 tests |
| `contracts/agent_mandate/` | Soroban contract: agent mandate with budget, per-job cap, daily cap, allowed seller, expiry and `pay_seller`, 24 tests |
| `engine/` | TypeScript engine: contract clients, canonical hashing, the rule referee (`rules-bounded/1`), HTTP API, CLI, live demos, e2e |
| `web/` | Next.js 15 app: dashboard, job workspace, explorer, receipts, cases, sandbox, quote, agents with the mandate panel, console |
| `tools/verify-testnet.mjs` | Re-checks every recorded transaction, the job 6 mandate and the x402 proof against Stellar Testnet |
| `reports/` | Testnet evidence, our security review and build reports |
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

It reads the live engine snapshot (`GET /api/snapshot`) when an engine is set, and falls back to `engine/store/snapshot.json` and the case files from the engine's store. It shows the recorded Testnet jobs with their real hashes, and the agent mandate on the Agents page. `npm run build && npm run start` serves the production build. Point `ENGINE_STORE_DIR` at another store to change the data.

**The Agents page has a Give an agent a key panel.** With the engine API running (`npm run server`), open `http://localhost:3000/agents` (use `localhost`, not `127.0.0.1`, so WebAuthn passkeys work). The browser registers a passkey, deploys a Passkey Kit smart account (the engine relayer submits it and pays the fee), and funds it from the Testnet faucet (`POST /api/faucet` sends 0.05 Testnet USDC from the recorded buyer account). The agent key is made in the browser (secret shown once). The browser signs `set_mandate` and `revoke` with the passkey; the engine relayer signs only the outer envelope with the buyer key and submits. A fallback **Device key** mode makes a Stellar keypair in the tab, funds it with Friendbot XLM + USDC (the tab adds the USDC trustline) and signs and sends the calls itself. The engine-signed routes (`POST /api/mandate`, `/api/mandate/revoke`) still work for scripts.

**Pair code (agent asks, owner approves):**

```bash
cd engine && npm run pair -- request --agent <agent G...> --budget 0.04 --per-day 0.02 --per-job 0.02 --minutes 30 --seller <seller G...>
# prints a pair code and a link: http://localhost:3000/agents/pair/ABCD-EFGH
# the owner opens the link, creates/funds an owner account (passkey) and approves
# the agent prints: Approved. Mandate tx: <hash>; Principal (owner): <G... or C...>
```

The same ask can be made from the Agents page: **Ask for a key (get a pair link)** in step 02.

**The engine API (local, holds Testnet keys):**

```bash
cd engine
npm install
cp .env.example .env    # fill the five Testnet secret keys (S...) and ESCROW_CONTRACT_ID
npm run server          # http://127.0.0.1:8787  (ENGINE_HOST; default 127.0.0.1)
npm run status          # read config, caps, balances and receipts from chain
```

Variables (names only, see `engine/.env.example`): `STELLAR_NETWORK`, `STELLAR_RPC_URL`, `STELLAR_NETWORK_PASSPHRASE`, `ESCROW_CONTRACT_ID`, `USDC_SAC_ID`, `USDC_DECIMALS`, `OWNER_SECRET`, `BUYER_SECRET`, `SELLER_SECRET`, `ARBITER_SECRET`, `TREASURY_SECRET`, `ENGINE_PORT`, `ENGINE_ORIGINS`; for the mandate demo also `MANDATE_CONTRACT_ID` and `AGENT_SECRET`. No real values are in the repository.

Routes: `GET /health`, `/api/config`, `/api/snapshot`, `/api/jobs`, `/api/jobs/:id`, `/api/cases`, `/api/cases/:id`, `/api/receipts`, `/api/activity`, `/api/mandate`, `/api/pair/:code`, `/facilitator/supported`, `/paid/rule-analysis`; `POST /api/jobs`, `/api/jobs/:id/{deliver,accept,dispute,respond,withdraw}`, `/api/rule/:id`, `/api/mandate`, `/api/mandate/{revoke,close,pay}`, `/api/faucet/friendbot`, `/api/faucet`, `/api/relay`, `/api/pair`, `/api/pair/:code/{complete,cancel}`, `/facilitator/verify`, `/facilitator/settle`. The web console page lists them.

**Host it (public demo):** the web app is live at <https://bound-escrow.vercel.app> (Vercel, root directory `web`) and the engine at <https://bound-engine.onrender.com>. For your own engine, [deploy it to Render](https://render.com/deploy?repo=https://github.com/vi5hnuraj/BOUND): [`render.yaml`](render.yaml) fills in every public setting and generates the admin token, and Render's form asks for the six Testnet keys. Then set `NEXT_PUBLIC_ENGINE_URL` to the engine URL on the web host and redeploy.

The web app reads the live engine snapshot first: `GET /api/snapshot` on the engine. The engine also calls it when it opens a job. So a job created on the hosted site shows on `/explorer` and `/dashboard` at once, with no web redeploy. If the engine is down, the web app falls back to the committed `engine/store/snapshot.json`.

**Host the engine:**

The engine has a local mode and a hosted mode. Local is the default: `ENGINE_HOST=127.0.0.1`, no admin token, every route open. For a hosted engine set `ENGINE_HOST=0.0.0.0` (or the host's address), `ENGINE_PUBLIC_URL=https://<engine host>`, `ENGINE_ORIGINS=https://<web host>`, `ENGINE_ADMIN_TOKEN=<16+ chars>` and `TRUST_PROXY=1` behind a reverse proxy; on the web app set `NEXT_PUBLIC_ENGINE_URL=https://<engine host>`. All settings are in `engine/.env.example`.

What stays public in hosted mode, with limits per IP in a sliding window (`LIMIT_WINDOW_SECONDS`, default 3600): all reads; `POST /api/faucet` (`FAUCET_IP_MAX_USDC` 0.25 and `FAUCET_IP_MAX_REQUESTS` 10, and `FAUCET_DAILY_USDC` 2.00 in total for all visitors in any 24 hours), `POST /api/faucet/friendbot` (5); `POST /api/relay` (`RELAY_IP_MAX` 10); `POST /api/pair` (`PAIR_IP_MAX` 10); the facilitator verify/settle routes; and `POST /api/jobs` inside a public cap: at most `PUBLIC_JOB_MAX_USDC` (0.05) per job, `PUBLIC_JOB_IP_MAX` (10) jobs per IP per window and `PUBLIC_JOB_DAILY_USDC` (2.00) in total. These routes need the header `x-engine-token: <ENGINE_ADMIN_TOKEN>`: `POST /api/jobs/:id/{deliver,accept,dispute,respond,withdraw}`, `POST /api/rule/:id` and the engine-signed mandate routes (`POST /api/mandate`, `/api/mandate/{revoke,close,pay}`). A refusal is `401 { error: "unauthorized" }` or `429 { error: "rate_limited" }` with `Retry-After`. The counters live in the engine process memory and reset on restart.

The hosted-mode live test (local engine on port 8788 with `ENGINE_ADMIN_TOKEN`) checked: the second faucet grant from one IP is refused (429); a 0.50 USDC public job is refused (400, cap 0.05 USDC); a 0.04 USDC public job was created and funded on Testnet (job 7, create tx `3e8be1f1…`, fund tx `b4fc787e…`; the recorded jobs 1–6 in the snapshot were unchanged); a second public job from the same IP was refused (429); accept without the token was refused (401); deliver, accept and seller withdraw with the token worked (txs `d1d8a832…`, `db264c29…`, `6f8c5a64…`, seller paid 0.039 USDC); the x402 challenge used `ENGINE_PUBLIC_URL`; and the passkey panel on `/agents` (web started with `NEXT_PUBLIC_ENGINE_URL` pointing at that engine) created a wallet, funded 0.05 USDC from the faucet (tx `f8c15a9d…`), approved and revoked a mandate through the relayer.

**The live demo (spends Testnet USDC):**

```bash
cd engine
npm run demo                 # 5 USDC dispute with rule, the full flagship flow
npm run demo -- --no-dispute --accept --refund   # accept flow and refund-after-deadline flow
npm run mandate              # mandate v2: daily cap, a 0.01 USDC HTTP 402 paid API call (replay refused), a 0.25 USDC job, then expiry and close
```

The demo creates jobs, funds them, delivers, disputes, responds, rules, relays the verdict and withdraws, then rewrites `engine/store/snapshot.json`, receipts and case files. Each run uses new Testnet USDC from the buyer account; fund the party accounts before running it again. The buyer account has about 54.715 USDC now (checked on Horizon, 2027-01-01), which covers another 5 USDC flagship run; top it up again if the balance drops.

**The contract tests:**

```bash
cd contracts/bounded_escrow && cargo test   # 30 tests
cd contracts/agent_mandate && cargo test    # 24 tests
stellar contract build                     # rebuild a WASM (needs the wasm32v1-none target)
```

**Automated tests:**

```bash
cd engine && npm run e2e            # 17 checks: offline rule maths and every API read/refusal; spends nothing
cd engine && npm run e2e -- --live  # also runs one real 1.00 USDC job through the API (spends Testnet USDC; adds it to the snapshot)
cd web && npm run e2e               # 49 browser checks in Google Chrome; start the web app first, then run this in another terminal
```

The engine test starts its own API server on a spare port (8799). The web test needs Google Chrome (or `CHROME_PATH`) and `web/node_modules`. Last results: 17/17 engine checks offline (the `--live` run adds the live job checks), 49/49 web checks.

**Check the recorded evidence against Testnet (no keys needed):**

```bash
node tools/verify-testnet.mjs   # 11 checks: contracts, 44 recorded txs, job 6 mandate args, balances, x402 proof
```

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
stellar contract invoke --id CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T \
  --source-account <any-funded-testnet-account> --network testnet \
  -- get_mandate --agent GBHSHJAWJVV2VS67LUIKJHMQ5KY6NHPABBXJBG2YDSAKJTS6WNVDZQUW
```

To see the x402 challenge of the paid endpoint and the facilitator:

```bash
curl -s http://127.0.0.1:8787/paid/rule-analysis?jobId=1    # 402 with accepts[0]: price 100000 units (0.01 USDC), payTo Bolt
curl -s http://127.0.0.1:8787/facilitator/supported           # { kinds: [{ x402Version: 1, scheme: 'exact', network: 'stellar-testnet' }] }
```

## Security

- **Testnet only.** Not audited. Do not put real money in it.
- **Custody:** funds sit in the contracts, never with the engine or the web app. The mandate holds the principal's budget; the escrow holds job money.
- **Keys:** private keys live only in a git-ignored `engine/.env`. No secret key is in the web bundle, in git, or in any committed file. All deployed keys are throwaway Testnet keys.
- **Owner powers:** fee and guard changes only affect new jobs. Fees are capped on chain (platform ≤ 5%, arbitration ≤ 10%, protocol cut ≤ 50%, referral share ≤ 50%).
- **Signed verdicts:** every verdict must match the contract's own `verdict_digest` and be inside the parties' offers, the rule band and the time windows.
- **Mandate limits:** `set_mandate`, `revoke` and `sweep` are principal-only; the agent key can only call `create_job`, `accept_delivery`, `dispute_delivery` and `pay_seller`, inside the policy (budget, per-job cap, daily cap, allowed seller, expiry).
- **Passkey and relayer:** the passkey never leaves the device authenticator. The engine relayer (`POST /api/relay`) signs the outer envelope with the buyer key and accepts only mandate `set_mandate`/`revoke` calls and Passkey Kit wallet deploys (WASM hash `97ce0478…a764e`); it never signs for a smart account and cannot move its USDC. The relayer does pay small Testnet XLM fees for valid passkey-signed allowed calls.
- **Faucet:** `POST /api/faucet` sends at most 0.25 Testnet USDC per call (0.05 by default) from the throwaway buyer account to a G... or C... address; it is a Testnet demo faucet, not a service.
- **Pair requests:** a request is only an ask; the approval is checked against the on-chain mandate (agent, principal, total budget, per-job cap, daily cap, allowed seller) before the request is marked approved. Pair codes are short and expire after 30 minutes; do not treat a code as a secret.

## License

MIT, see [`LICENSE`](LICENSE). Copyright (c) 2026 Vishnuraj.
