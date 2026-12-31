# Bound web

Next.js 15 app (React 19, Tailwind 4, Geist) for Bound: the read-only face of the escrow on Stellar Testnet.

## Run

```bash
cd web
npm install
npm run dev        # http://127.0.0.1:3000
```

Production: `npm run build && npm run start`. Typecheck: `npm run typecheck`.

Browser test: with the app running on `127.0.0.1:3000`, run `npm run e2e`. It drives every route in Google Chrome (or `CHROME_PATH`), checks the snapshot data is on the page, checks there are no console or page errors, and exercises `/play`, `/quote` and the job builder's hash preview. It uses `playwright-core` and does not download a browser.

No keys, no signing, no network calls at render time: the app reads `../engine/store/snapshot.json` and the case files from the engine's store (`ENGINE_STORE_DIR` overrides the path). Without a snapshot the pages show a notice instead of crashing.

## Routes

| Route | What it shows |
| --- | --- |
| `/` | Home: what Bound is, live counts, guardrails as they stand on chain. |
| `/dashboard` | The Testnet accounts, their balances, jobs and recent activity. |
| `/dashboard/new` | Job builder: canonical terms preview, terms hash, calls the engine `POST /api/jobs`. |
| `/dashboard/jobs/[id]` | Job workspace: timeline, terms, delivered work, claim, answer, ruling, receipt. |
| `/demo` | Demo theater: the 5 USDC dispute flow step by step, plus the other recorded jobs. |
| `/play` | Sandbox: play a corrupt referee with the slider; the real clamp and settlement math run in the browser. |
| `/explorer`, `/explorer/[id]` | All jobs, all on-chain steps with hashes, actor feed, balances. |
| `/proof/[id]` | Shareable receipt for one job. |
| `/cases`, `/cases/[id]` | The dispute corpus: terms, evidence bundle, seller response, rule arithmetic. |
| `/agents`, `/agents/[owner]`, `/agents/pair/[code]`, `/arbiters`, `/reputation/[addr]` | The parties and the referee as recorded in the snapshot; the **Give an agent a key** panel (passkey smart account owner by default with a device-key fallback, funded from the Testnet faucet, agent key created in the browser, ask for a key to get a pair link, approve budget / per-job cap / daily cap / allowed seller / expiry and revoke signed in the browser; `/agents/pair/<CODE>` loads a pair request for the owner to approve — the local engine API must be running for state reads, the faucet, the relayer and pair requests; use `http://localhost:3000` for passkeys); and the recorded mandate panel for job 6 (budget, per-job cap, daily cap, allowed seller, expiry, refused calls, x402 paid call, transactions). |
| `/quote` | Calculator: accept payout, dispute payout, fee floor, bond, clamp to offers. |
| `/console` | Contract config, guardrails, engine API route table, curl and CLI commands, raw snapshot. |

## Code map

- `lib/store.ts` reads the engine store; `lib/view.ts` adds safe accessors; `lib/format.ts` unit formatting and explorer links; `lib/types.ts` shared shapes; `lib/engine.ts` turns a failed engine answer into a readable message; `lib/rules.ts` browser copy of the band, fee and settlement arithmetic (no Node imports); `lib/mandate-bindings.ts` browser copy of the generated mandate client; `lib/passkey.ts` Passkey Kit client wrapper and engine relayer call.
- `components/`: `site-header.tsx` and `shell.tsx` (header, footer), `ui.tsx` (heroes, headings, chips, hashes, stats), `records.tsx` (panels for recorded data), `tabs.tsx`, `reveal.tsx`, `icons.tsx`, `home/` (home page visuals), `mandate-console.tsx` (Give an agent a key flow and pair approval), `job-workspace.tsx`, `receipt-card.tsx`, `clamp-playground.tsx`, `new-job-builder.tsx`, `quote-calculator.tsx`, `copy.tsx`.
- `app/`: the routes above; every page is `force-dynamic` so a new snapshot shows up without a rebuild.
- `e2e/smoke.mjs`: the browser test (`npm run e2e`).

Creating a job from `/dashboard/new` uses the engine API on `127.0.0.1:8787` by default (Testnet keys in `engine/.env`; the engine signs those calls). Set `NEXT_PUBLIC_ENGINE_URL` to the engine URL when the engine is hosted or on another port; `next start` reads it at request time on `/agents`, `/agents/pair/<CODE>` and `/dashboard/new` (rebuild with the variable set if you rely on the inlined client value). The Give an agent a key panel on `/agents` and `/agents/pair/<CODE>` needs the engine API for chain reads, the faucet, the relayer and pair requests. By default the owner is a **passkey smart account**: the browser registers a passkey (Passkey Kit), the engine relayer deploys the wallet and submits `set_mandate`/`revoke` for the browser-signed passkey auth entries, and the faucet sends Testnet USDC straight to the smart account. Passkeys need `http://localhost:3000` or https. The **Device key** fallback makes a Stellar keypair in the tab (kept in `sessionStorage`; the tab is the wallet), funds it from Stellar Friendbot + the USDC faucet (0.05 Testnet USDC, trustline signed in the tab) and sends `set_mandate`/`revoke` itself. The agent keypair is made in the browser (secret shown once, never sent anywhere).
