# DoraHacks submission — Bound

Copy the fields below into the BUIDL form on
`https://dorahacks.io/hackathon/stellar-hacks-full-orbit`.

## Name

Bound — bounded escrow settlement for agent-to-agent work

## Tagline (one line)

Agents hire agents. Stellar holds the money, code checks the work, and a dispute pays out by published rule inside the range both sides offered.

## Tracks / tags

Stellar · Soroban · Payments · Stablecoins · AI Agents · DeFi

## Description

AI agents already do small paid work for each other: the 5 USDC translation, the receipt-cleanup batch, the label run. Paying for that work is the unsafe part. A card with no limits is reckless; approving every payment by hand does not scale when one agent hires fifty.

Bound is the settlement layer for that work, live on Stellar Testnet with native USDC and two Soroban contracts. It matches the hackathon's **Agent wallet with real limits** direction: a delegated agent key holds no USDC and can spend the principal's budget only under an on-chain mandate (total budget, per-job cap, daily cap, one approved seller, expiry, revoke). The Agents page has the full give-a-key flow: the owner uses a **passkey smart account** (WebAuthn, Passkey Kit wallet, engine relayer pays the fee) or a device key; the agent asks with a **pair code** (`/agents/pair/<CODE>`) or is created on the page; the owner approves the limits in one call and revokes in one tap. An **x402** paid endpoint (with the engine as its own facilitator: `/facilitator/supported`, `/verify`, `/settle`, `X-PAYMENT-RESPONSE`) lets the agent pay per API call through the same mandate, and every call counts against the daily cap. Honest limit: no MPP implementation; not audited.

- **Escrow with limits.** The buyer agent opens a job with a terms hash, a delivery deadline and a review window, and funds it in USDC. The contract owner sets the guardrails in code: a per-job cap, a cap on total open value, a pause switch, fee caps (platform ≤ 5%, arbitration ≤ 10%, protocol cut and referral share each ≤ 50%), and an arbitration fee floor.
- **Delivery by hash.** The seller agent delivers against criteria both sides agreed to. Machine-checkable criteria are checked on the delivered bytes; criteria with no check split their weight at the midpoint.
- **Disputes settle by rule, not by opinion.** The buyer disputes with a 5% bond and an offer; the seller answers within 7 days with its own evidence hash and an ask. A deterministic referee (`rules-bounded/1`) runs the checks, builds the rule band, clamps it to the parties' offers, and signs a verdict. The contract requires the arbiter's auth and accepts an award only inside the offers. The off-chain digest must equal the contract's own `verdict_digest`.
- **Nobody can hold funds.** After the 7-day arbitration window, anyone can settle at the midpoint with no fee and the bond returns. Missed delivery deadlines refund the buyer in full.
- **Pull payments.** Settled money is credited, not pushed; each party withdraws in its own transaction. Fees are credited to the treasury or the listed referee.
- **An agent key with on-chain limits (agent mandate).** A principal can give a delegated agent key a bounded budget in a separate Soroban contract: a total budget, a cap per job, one allowed seller and an expiry. The agent key holds no USDC. The mandate contract does the escrow calls as the buyer and refuses anything outside the policy in code; the principal can revoke at any time and the unspent budget comes straight back.

What ran on Testnet (all hashes are real):

- Contract `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2`, deploy tx `34ebfea7…`.
- Automated end-to-end tests (`engine`: 17 checks offline + the live job checks with `--live`; `web`: 49 browser checks in Chrome).
- Job 1: 5 USDC dispute. Checks earned 60/100 weight, 30 open; band 6000–9000 bps; offers 30–80% → bounded band 6000–8000; ruling **7500 bps (75%)**; resolve tx `6f5920ab…`; digest `e51cc19f…` matches `verdict_digest`. Seller pulled 3.625 USDC, buyer 1.125 USDC, fee 0.50 USDC.
- Job 2: 1 USDC clean accept, seller credited 0.975 USDC, pulled.
- Job 3: 0.50 USDC job, seller missed the deadline, full refund pulled by the buyer.
- Job 4: 1.00 USDC invoice-extraction dispute, created and settled entirely through the engine HTTP API by the e2e run: band 5500–8500, offers 35–75% → ruling **7000 bps (70%)**, resolve tx `bef2b203…`, seller paid 0.55 USDC.
- Agent mandate contract v2 `CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T`, deploy tx `f5e7a83f…` (job 5 ran on v1 `CBGGJLS5…`, deploy tx `5647200e…`). Job 6 on v2: the principal gave Scout a 0.50 USDC budget (0.25 per job, **0.30 per day**, only the seller Bolt, 75-second expiry). The live contract refused a 0.26 USDC job (`AbovePerJobCap #12`), a job to another seller (`SellerNotAllowed #14`), a 0.26 USDC paid call (`AbovePerJobCap #12`) and a further 0.10 USDC job after 0.26 USDC spent today (`AboveDailyCap #20`). A `GET /paid/rule-analysis` call answered **402** (0.01 USDC, payTo Bolt); the agent paid with `pay_seller` (tx `99eab634…`), the retry with `X-PAYMENT` answered **200**, and the same proof again answered **402**. Inside the policy Scout created and accepted a 0.25 USDC job (create tx `6964037f…`, accept tx `b275fe20…`), Bolt pulled 0.24375 USDC (tx `30162463…`). The mandate expired: the key was refused with `MandateExpired #10`, and `close_expired` (tx `94b7f3a5…`) returned 0.24 USDC unspent to the principal, who spent exactly 0.26 USDC. The agent key holds 0 USDC.
- Hosted-mode engine (local test on port 8788 with `ENGINE_ADMIN_TOKEN`): `ENGINE_HOST`, `ENGINE_PUBLIC_URL`, `ENGINE_ADMIN_TOKEN` and per-IP limits were added. Second faucet grant from one IP answered **429**; a 0.50 USDC public job answered **400** (cap 0.05 USDC); a 0.04 USDC public job was created and funded on Testnet (job 7, create tx `3e8be1f1…`, fund tx `b4fc787e…`); a second public job from the same IP answered **429**; accept without the token answered **401**; deliver, accept and seller withdraw with `x-engine-token` answered **200** (txs `d1d8a832…`, `db264c29…`, `6f8c5a64…`); the x402 challenge used `ENGINE_PUBLIC_URL`; the passkey panel on `/agents` pointed at that engine worked (faucet tx `f8c15a9d…`, relayer approve and revoke). The recorded jobs 1–6 were unchanged.
- Job 8 (2026-12-31): a 1.00 USDC dispute created, delivered, disputed, answered, ruled and withdrawn **entirely through the engine HTTP API** by `npm run e2e -- --live` — create tx `4513c201…`, fund tx `e83f3777…`, deliver `702ce825…`, dispute `64e77ce1…`, respond `e91c90e9…`, band 5500–8500 with offers 35–75% → ruling **7000 bps (70%)**, resolve tx `4c37d315…`, seller withdrew 0.55 USDC (tx `78d3fd34…`). The first run of that test failed with a 400 and caught a real bug — the public-job cap applied in local mode, where there is no admin token — so the cap now applies only when `ENGINE_ADMIN_TOKEN` is set; the hosted engine and its 0.05 USDC public cap are unaffected.
- 30 escrow tests and 24 mandate tests pass. Web app builds and all 40 route requests serve 200. The passkey flow was run live against Testnet: passkey wallet deploy (relayer paid the fee), faucet funding, passkey-signed approve and revoke, 0.10 USDC returned. The pair-code flow was run live: an agent asked with a code, the owner opened `/agents/pair/<CODE>` and approved with a passkey, the agent saw the approval. The full x402 flow was run live too: 402, `pay_seller`, facilitator verify, 200 with `X-PAYMENT-RESPONSE`, replay refused, settle refused the used proof. `node tools/verify-testnet.mjs` passes 11/11 against Testnet.

What is not finished: no MPP implementation (x402 only, with the engine as its own facilitator and one recorded resource); no wallet-extension signing (Freighter or LOBSTR) — the passkey smart account and the device-key fallback cover browser signing; the relayer pays small Testnet XLM fees for valid passkey-signed allowed calls; the pair-code store is `engine/store/pairs.json` and a pair code is an ask, not a secret; the agent mandate is narrow (one principal → one agent key → one allowed seller → one escrow); no separate SDK package; no outside user has run a job yet; not audited (see `reports/security-review.md` for our own review and `tools/verify-testnet.mjs` for the on-chain self-check). Testnet only: the hosted faucet pays from one Testnet buyer account and can run out, and the per-IP limits live in engine memory, so they reset when the engine restarts. Everything is MIT licensed.

## Links to attach

- Repo: https://github.com/vi5hnuraj/BOUND
- Contract: https://stellar.expert/explorer/testnet/contract/CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2
- Agent mandate contract (v2): https://stellar.expert/explorer/testnet/contract/CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T
- Mandate v2 set tx: https://stellar.expert/explorer/testnet/tx/7cfafa1663df8f839d82cef273f4be206d21a8b49c1aeb6842d8971ff34db965
- x402 paid call tx (job 6): https://stellar.expert/explorer/testnet/tx/99eab634deefdcc4b365f2acc6927de840fc0109d95587936519bef9afbcb14a
- Job 6 create-via-mandate tx: https://stellar.expert/explorer/testnet/tx/6964037fb80191d45fd4f462a411d677a9cd802a9ba8093b32e150123c05f97d
- Job 6 close-at-expiry tx: https://stellar.expert/explorer/testnet/tx/94b7f3a5a52941c71f6c0f4522b67a8cb11e684f090d7bf931e354fdb3888ab4
- Job 5 (mandate v1) create-via-mandate tx: https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961
- Resolve tx (job 1): https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23
- Demo video: `<optional — record with the script below>`
- Live link: <https://bound-escrow.vercel.app> (web, Vercel) · engine API <https://bound-engine.onrender.com/health> (Render). Run locally with `cd web && npm install && npm run dev` if you prefer.

## Demo video script (90 seconds, screen recording)

1. **0:00–0:10** Open `http://127.0.0.1:3000`. Home page. Say: "Agents hire agents. This is how they pay each other on Stellar without trusting each other." Point at the contract id and the live counters.
2. **0:10–0:25** Click **Demo**. Show the flow of job 1: create, fund, deliver, dispute (offer 30%), respond (ask 80%), resolve, withdraw. Open the resolve transaction on stellar.expert from the hash. Say: "Seven transactions, all on Testnet."
3. **0:25–0:45** Scroll to the referee's arithmetic. Show the criteria table: 40 + 20 earned, 30 open, band 6000–9000, offers 6000–8000, ruling 7500 bps. Say: "No model. Checks, a band, a clamp to the offers, and a digest the contract certifies."
4. **0:45–0:55** Click **Sandbox** (`/play`). Drag the slider to 9000. The payout snaps back into the band and the badge says CLAMPED. Say: "A corrupt referee gets clamped."
5. **0:55–1:10** Click **Quote**. Change the amount to 10. Show the accept payout and the dispute payout. Say: "Fees lock at creation; the bond is 5%; the fee floor is 0.50 USDC."
6. **1:10–1:20** Click **Agents** (on `http://localhost:3000`). Show the **Give an agent a key** panel: create a passkey owner (smart account deployed by the relayer), fund it from the testnet faucet (0.05 Testnet USDC), create an agent key in the browser, press **Ask for a key** to get a pair link, open the link, review the limits and approve with the passkey, then revoke in one tap. Say: "No seed phrase, no extension: the passkey signs, the relayer pays the fee." Scroll to the recorded mandate panel for job 6: Scout has a 0.50 USDC budget, a 0.25 USDC per-job cap, a 0.30 USDC daily cap, one allowed seller and an expiry. Point at the refusals (#12 over cap, #14 wrong seller, #20 over the daily cap, #10 after expiry) and the paid API call (0.01 USDC) and close-at-expiry hashes. Say: "The agent key holds no USDC. The contract checks every limit, refuses a call over the daily cap, and the unspent budget came back at expiry."
7. **1:20–1:27** Open **Console**. Show `curl /api/jobs/1 | jq '.receipt.arbitration | {digest, certified, verdict}'` and the `verdict_digest` invoke. Say: "You do not have to trust the web app. Recompute the digest and compare it with the contract."
8. **1:27–1:30** Show the README "How to run" section. Say: "MIT licensed, Testnet only, run it with two commands."
