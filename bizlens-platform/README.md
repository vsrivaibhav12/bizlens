# BizLens platform

Financial intelligence for small businesses, as a website. Numbers come straight from TallyPrime (read-only) or are typed in for companies without Tally. Every figure can be traced to the ledger and voucher behind it, and is reconciled against Tally's own closing balances.

```
packages/engine   pure TypeScript analytics — the single source of truth for every number
apps/server       Fastify API + Postgres (embedded PGlite in dev, DATABASE_URL in production), serves the web app
apps/agent        the office agent: reads TallyPrime (read-only) and pushes to the server
apps/web          React + Vite + locally bundled ECharts (no CDN, no external links)
```

## Try it in two minutes (no Tally needed)

```powershell
npm install
npm run build:web
npm run demo
```

Open http://127.0.0.1:8080 and sign in as `demo@bizlens.test` / `demo-password-1` (team-member view: `client@bizlens.test`). The demo loads a sample trading company with planted problems (a slow-paying customer, supplier rate creep, a duplicate bill, dead stock) and a manual-entry company.

## Run for real

```powershell
npm run build:web      # once, and after every web change
npm start              # http://localhost:8080
```

| Variable | Meaning |
|---|---|
| `PORT`, `HOST` | listen address (default 8080 / 0.0.0.0) |
| `DATABASE_URL` | Postgres connection string. Without it, data is kept in `./data/pgdata` (PGlite) — fine for trying out, use real Postgres for production |
| `BIZLENS_DATA_DIR` | where PGlite keeps its files |
| `ALLOW_SIGNUP=1` | allow further self sign-ups (the first sign-up creates the firm; later ones are closed by default) |

Set `PUBLIC_URL` (the https address people use) so the agent download points at it, and `TRUST_PROXY=1` when a reverse proxy sits in front. Put the server behind HTTPS (a reverse proxy such as Caddy or nginx) before exposing it. Sign-in tokens are bearer tokens.

## Connect a Tally company

1. Add the company in BizLens (source: TallyPrime). On the server, run `npm run build:agent-zip` once.
2. On the PC running TallyPrime: enable the XML server (port 9000) and open your companies.
3. In BizLens, open **Data & trust → Connect Tally**, download the agent and unzip it on that PC. Open `BizLens Agent.cmd`; a setup page opens in your browser.
4. In BizLens choose **Create pairing code**, type the code into the setup page next to the company, and press Connect. Repeat for each company. It syncs at once and then on a schedule; **Sync now** in BizLens requests a refresh. Status page: http://127.0.0.1:4318.

The agent only reads from Tally, stores nothing locally, and talks only to your BizLens server and Tally.

## Tests

```powershell
npm test            # engine + server + agent (mock Tally → agent → server → analysis)
npm run typecheck
```

## Known limits

- Not yet exercised against a live TallyPrime — only against the bundled mock Tally. Expect to tune field mappings on the first real company.
- The production `pg` path is written but only the embedded PGlite path is tested.
- Customer payment days prefer Tally bill references and fall back to FIFO only for receipts without a reference.
