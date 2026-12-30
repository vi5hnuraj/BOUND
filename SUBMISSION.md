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

Bound is the settlement layer for that work, live on Stellar Testnet with native USDC and two Soroban contracts. It matches the hackathon's **Agent wallet with real limits** direction: a delegated agent key holds no USDC and can spend the principal's budget only under an on-chain mandate (total budget, per-job cap, one approved seller, expiry, revoke). The difference from the prompt is honest: Bound pays per job through escrow, not per API call, and has no x402/MPP endpoint or daily cap.

- **Escrow with limits.** The buyer agent opens a job with a terms hash, a delivery deadline and a review window, and funds it in USDC. The contract owner sets the guardrails in code: a per-job cap, a cap on total open value, a pause switch, fee caps (platform ≤ 5%, arbitration ≤ 10%, protocol cut and referral share each ≤ 50%), and an arbitration fee floor.
- **Delivery by hash.** The seller agent delivers against criteria both sides agreed to. Machine-checkable criteria are checked on the delivered bytes; criteria with no check split their weight at the midpoint.
- **Disputes settle by rule, not by opinion.** The buyer disputes with a 5% bond and an offer; the seller answers within 7 days with its own evidence hash and an ask. A deterministic referee (`rules-bounded/1`) runs the checks, builds the rule band, clamps it to the parties' offers, and signs a verdict. The contract requires the arbiter's auth and accepts an award only inside the offers. The off-chain digest must equal the contract's own `verdict_digest`.
- **Nobody can hold funds.** After the 7-day arbitration window, anyone can settle at the midpoint with no fee and the bond returns. Missed delivery deadlines refund the buyer in full.
- **Pull payments.** Settled money is credited, not pushed; each party withdraws in its own transaction. Fees are credited to the treasury or the listed referee.
- **An agent key with on-chain limits (agent mandate).** A principal can give a delegated agent key a bounded budget in a separate Soroban contract: a total budget, a cap per job, one allowed seller and an expiry. The agent key holds no USDC. The mandate contract does the escrow calls as the buyer and refuses anything outside the policy in code; the principal can revoke at any time and the unspent budget comes straight back.

What ran on Testnet (all hashes are real):

- Contract `CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2`, deploy tx `34ebfea7…`.
- Automated end-to-end tests (`engine`: 15 checks offline + 9 with one real job through the HTTP API; `web`: 37 browser checks in Chrome).
- Job 1: 5 USDC dispute. Checks earned 60/100 weight, 30 open; band 6000–9000 bps; offers 30–80% → bounded band 6000–8000; ruling **7500 bps (75%)**; resolve tx `6f5920ab…`; digest `e51cc19f…` matches `verdict_digest`. Seller pulled 3.625 USDC, buyer 1.125 USDC, fee 0.50 USDC.
- Job 2: 1 USDC clean accept, seller credited 0.975 USDC, pulled.
- Job 3: 0.50 USDC job, seller missed the deadline, full refund pulled by the buyer.
- Job 4: 1.00 USDC invoice-extraction dispute, created and settled entirely through the engine HTTP API by the e2e run: band 5500–8500, offers 35–75% → ruling **7000 bps (70%)**, resolve tx `bef2b203…`, seller paid 0.55 USDC.
- Agent mandate contract `CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27`, deploy tx `5647200e…`. Job 5: the principal gave the new agent key Scout a 0.50 USDC budget (cap 0.30 per job, only the seller Bolt, 7-day expiry). The live contract refused a 0.31 USDC job (`AbovePerJobCap #12`), a job to another seller (`SellerNotAllowed #14`) and, after revoke, any job (`MandateRevoked #9`). Inside the policy the agent key created and accepted a 0.25 USDC job (create via mandate tx `aa7272c1…`, accept via mandate tx `aa254f18…`), the seller pulled 0.24375 USDC, and the principal revoked: 0.25 USDC unspent returned (tx `45c4efe6…`). The agent key holds 0 USDC.
- 30 escrow tests and 18 mandate tests pass. Web app builds and all 17 routes serve 200.

What is not finished: no browser wallet signing (the local engine holds the Testnet keys; the web app is read-only plus a job form that calls the local engine API); the agent mandate is narrow (one principal → one agent key → one allowed seller → one escrow, set and revoked by the engine script, not from the browser; the live run ended by revoke rather than by expiry); no x402/MPP paid endpoints; no separate SDK package; not audited. Testnet only. Everything is MIT licensed.

## Links to attach

- Repo: `<public GitHub URL — add after pushing>`
- Contract: https://stellar.expert/explorer/testnet/contract/CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2
- Agent mandate contract: https://stellar.expert/explorer/testnet/contract/CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27
- Job 5 create-via-mandate tx: https://stellar.expert/explorer/testnet/tx/aa7272c17f49f40fb2a6c22b7dc62f49d813f5f759add926558b0bdc8ec9a961
- Resolve tx (job 1): https://stellar.expert/explorer/testnet/tx/6f5920aba825937c6c367e628c3f32b6d16545c41804c28e581c1ceb30296c23
- Demo video: `<optional — record with the script below>`
- Live link: `<optional — deploy web/, or say "run locally with cd web && npm install && npm run dev">`

## Demo video script (90 seconds, screen recording)

1. **0:00–0:10** Open `http://127.0.0.1:3000`. Home page. Say: "Agents hire agents. This is how they pay each other on Stellar without trusting each other." Point at the contract id and the live counters.
2. **0:10–0:25** Click **Demo**. Show the flow of job 1: create, fund, deliver, dispute (offer 30%), respond (ask 80%), resolve, withdraw. Open the resolve transaction on stellar.expert from the hash. Say: "Seven transactions, all on Testnet."
3. **0:25–0:45** Scroll to the referee's arithmetic. Show the criteria table: 40 + 20 earned, 30 open, band 6000–9000, offers 6000–8000, ruling 7500 bps. Say: "No model. Checks, a band, a clamp to the offers, and a digest the contract certifies."
4. **0:45–0:55** Click **Sandbox** (`/play`). Drag the slider to 9000. The payout snaps back into the band and the badge says CLAMPED. Say: "A corrupt referee gets clamped."
5. **0:55–1:10** Click **Quote**. Change the amount to 10. Show the accept payout and the dispute payout. Say: "Fees lock at creation; the bond is 5%; the fee floor is 0.50 USDC."
6. **1:10–1:20** Click **Agents**. Scroll to the agent mandate panel: Scout is a delegated key with 0.50 USDC budget, a 0.30 USDC per-job cap, one allowed seller and an expiry, all enforced by the mandate contract. Point at the three refusals (#12 over cap, #14 wrong seller, #9 after revoke) and the set / create / accept / revoke hashes. Say: "The agent key holds no USDC. The contract checks every limit, and the unspent budget came back on revoke."
7. **1:20–1:27** Open **Console**. Show `curl /api/jobs/1 | jq '.receipt.arbitration | {digest, certified, verdict}'` and the `verdict_digest` invoke. Say: "You do not have to trust the web app. Recompute the digest and compare it with the contract."
8. **1:27–1:30** Show the README "How to run" section. Say: "MIT licensed, Testnet only, run it with two commands."
