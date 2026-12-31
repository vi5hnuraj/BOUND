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
| `/agents`, `/agents/[owner]`, `/arbiters`, `/reputation/[addr]` | The parties and the referee as recorded in the snapshot; the **Give an agent a key** panel (owner account made in the browser, funded from the Testnet faucet, agent key created in the browser, approve budget / per-job cap / daily cap / allowed seller / expiry and revoke signed in the browser — the local engine API must be running for state reads and the faucet); and the recorded mandate panel for job 6 (budget, per-job cap, daily cap, allowed seller, expiry, refused calls, x402 paid call, transactions). |
| `/quote` | Calculator: accept payout, dispute payout, fee floor, bond, clamp to offers. |
| `/console` | Contract config, guardrails, engine API route table, curl and CLI commands, raw snapshot. |

## Code map

- `lib/store.ts` reads the engine store; `lib/view.ts` adds safe accessors; `lib/format.ts` unit formatting and explorer links; `lib/types.ts` shared shapes; `lib/rules.ts` browser copy of the band, fee and settlement arithmetic (no Node imports).
- `components/`: `site-header.tsx` and `shell.tsx` (header, footer), `ui.tsx` (heroes, headings, chips, hashes, stats), `records.tsx` (panels for recorded data), `tabs.tsx`, `reveal.tsx`, `icons.tsx`, `home/` (home page visuals), `mandate-console.tsx` (Give an agent a key flow), `job-workspace.tsx`, `receipt-card.tsx`, `clamp-playground.tsx`, `new-job-builder.tsx`, `quote-calculator.tsx`, `copy.tsx`.
- `app/`: the routes above; every page is `force-dynamic` so a new snapshot shows up without a rebuild.
- `e2e/smoke.mjs`: the browser test (`npm run e2e`).

Creating a job from `/dashboard/new` uses the engine API on `127.0.0.1:8787` (Testnet keys in `engine/.env`; the engine signs those calls). The Give an agent a key panel on `/agents` needs the engine API only for chain reads and the faucet: it makes an owner key in the browser tab (kept in `sessionStorage` for the tab session; the tab is the wallet for that owner account), funds it from Stellar Friendbot and the Testnet USDC faucet, makes the agent keypair in the browser (secret shown once, never sent anywhere), and signs `set_mandate` and `revoke` with the owner key in the browser. `lib/mandate-bindings.ts` is the browser copy of the generated mandate client.
