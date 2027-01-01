# Bound: security review and known limits

Date: 2026-12-31. Scope: the escrow contract (`CDYVODINLK4EZQ7KMZBQTK62F23HYO3VNADQFRNYEXHGVSBXRX6BVYY2`),
the agent mandate contract v2 (`CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T`), the engine HTTP
API and the Agents page flows (passkey, device key, pair codes, faucet, relayer, x402).

**This is our own review, not a third-party audit.** No auditor has reviewed this code. Testnet only. Do
not put real money in it.

## How to check the evidence yourself

```bash
node tools/verify-testnet.mjs
```

This reads Stellar Testnet directly (no keys): both contracts answer `version()`; all 35 recorded transaction
hashes in `engine/store/snapshot.json` succeed; the job 6 `set_mandate` transaction arguments match the
recorded principal, agent, caps, budget, expiry and allowed seller; the recorded agent key holds no USDC; the
x402 paid transaction carries a USDC transfer from the mandate contract to the allowed seller for at least
0.01 USDC at the recorded ledger. Result on 2026-12-31: 11 passed, 0 failed.

## What we reviewed

### Contracts

- **Mandate limits are enforced in the contract, not in the agent software.** Every spend path
  (`create_job`, `dispute_delivery`, `pay_seller`) goes through the same checks: amount > 0, per-job cap,
  total budget, daily cap over a fixed 24-hour window, allowed seller, expiry, not revoked. Errors 1–20 are
  distinct and covered by 24 unit tests.
- **The agent key cannot withdraw.** It is not the principal; `set_mandate`, `revoke` and `sweep` are
  principal-only. After the expiry anyone may call `close_expired`, but it pays the unspent budget only to the
  principal. The agent key holds 0 USDC (it has no USDC trustline).
- **Re-entrancy / state order.** The mandate updates `spent`/`day_spent` before calling the escrow or the
  token, and the escrow only accepts calls from the configured mandate/parties. No cross-contract callback
  path back into the mandate was found.
- **Integer math.** Amounts are `i128`; cap and window arithmetic uses checked helpers; `MathOverflow` (#16)
  is returned instead of wrapping.
- **Escrow.** Fees and guardrails are hard-capped on chain; verdicts must match `verdict_digest`; the
  referee relays only after re-reading chain state. 30 unit tests cover settlement, refunds and refusals.
- **Trust assumptions.** The contract owner (a throwaway Testnet key) can change fees and limits for new
  jobs and pause new jobs; it cannot move funds of open jobs. The arbiter can rule only inside the bounded
  band with a matching digest.

### Engine API

- The engine listens on `ENGINE_HOST` (default `127.0.0.1`). CORS is limited to `ENGINE_ORIGINS`. For a public engine set
  `ENGINE_ADMIN_TOKEN`: routes that sign with a role key (deliver/accept/dispute/respond/withdraw, rule, engine-signed
  mandate writes) then need the header `x-engine-token`. The faucet, Friendbot, relayer, pair asks and small public
  jobs stay open with in-memory per-IP limits (faucet 0.25 USDC and 10 requests per hour, and 2.00 USDC
  per day for all visitors together, because an address can be faked behind some proxies; relayer and pair asks 10 per
  hour; public jobs at most 0.05 USDC each, 10 per IP per hour, 2.00 USDC in total per day). Hosted mode only reduces
  what a stranger can spend: the throwaway buyer key still holds a small balance, so do not put real money in it.
  The counters live in memory and reset on restart.
- `POST /api/relay` (passkey relayer) accepts only one host function per request: mandate `set_mandate` or
  `revoke` on the configured mandate contract, or a `createContractV2` deploy of the Passkey Kit wallet WASM
  (`97ce0478…a764e`). It simulates first and refuses anything else. It signs the outer envelope with the
  buyer key (fee payer) and never signs a smart account's auth entry. It cannot move any user's USDC.
- `POST /api/faucet` sends at most 0.25 Testnet USDC per call (0.05 by default) from the throwaway buyer
  account to a `G...` or `C...` address; `POST /api/faucet/friendbot` only calls Stellar Friendbot for a new
  account. This is a demo faucet, not a service; the buyer account is finite (about 1.87 USDC left after the seller moved 2.00 USDC to it; each
  faucet grant is 0.05 USDC, and the hosted faucet limits each IP).
- `POST /api/pair` stores an ask, not an approval. `complete` checks the mandate on chain (agent, principal,
  total budget, per-job cap, daily cap, allowed seller active) before marking it approved. A pair code is
  not a secret: anyone with the code can view the ask or complete it, but only the principal account can
  create the on-chain mandate in the first place.
- x402: the engine verifies the USDC transfer event from the mandate contract to the allowed seller for at
  least the price, fresh within 5 minutes, and marks the proof spent. One proof buys one response across
  `/paid/rule-analysis`, `/facilitator/verify` and `/facilitator/settle`. The used-proof set lives in one
  engine process's memory (restarting the engine forgets it, but the chain age limit of 5 minutes still
  applies).
- Secrets: only in git-ignored `engine/.env`. No secret key is in the web bundle, in git, or in a committed
  file. Passkey private keys never leave the device authenticator.

### Web flows

- **Passkey owner.** A WebAuthn passkey controls a Passkey Kit smart account (a Soroban contract). The
  browser signs the `set_mandate`/`revoke` auth entries; the engine relayer pays the fee and submits.
  The engine never sees the passkey. Origin and challenge are checked by the wallet contract and the
  WebAuthn ceremony (rpId is the page origin: `localhost` or https).
- **Device-key fallback.** A Stellar keypair is made in the tab and kept in `sessionStorage` for the tab
  session. The tab is the wallet for that owner account; the key is never sent to the engine.
- **Agent key.** Made in the browser; the secret is shown once and never sent anywhere. The engine only
  ever sees the agent public key.

## Known limits (not fixed)

1. **No third-party audit.** This review is internal.
2. **No outside user has run a job yet.** All recorded jobs were opened by us. Anyone can try the Agents
   page and the engine API on Testnet, but that has not happened yet.
3. **No MPP implementation.** x402 only; one paid resource; the facilitator is the engine's own routes.
4. **No wallet-extension signing** (Freighter, LOBSTR). Passkey smart account + device key cover browser
   signing.
5. **Relayer griefing.** The relayer pays small Testnet XLM fees for any valid passkey-signed allowed call
   (`set_mandate`/`revoke`/wallet deploy). It cannot move funds. On mainnet this would need rate limits and
   a fee budget.
6. **Pair code store.** `engine/store/pairs.json` is local to one engine process; a code is an ask, not a
   credential.
7. **Faucet.** Testnet demo only; the buyer account can run out of Testnet USDC.
8. **Narrow mandate.** One principal → one agent key → one allowed seller → one escrow.
9. **Engine-signed routes.** `POST /api/mandate` and `/api/mandate/revoke` still sign with the engine's
   principal key for scripts; they are meant for local operation only.

## Good practices kept

- Testnet only; throwaway keys; funds live in contracts.
- Every limit refusal is simulated first: nothing is signed and no fee is paid on a refused call.
- Receipts and the snapshot keep the full transaction hashes so anyone can re-check them.
- `node tools/verify-testnet.mjs` re-checks the recorded evidence without trusting the web app.
