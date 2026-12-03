# BizLens Platform — Design

Date: 2026-12-03 · Status: approved by owner (owner-first website, no AI, no financial-statement screens) · Supersedes the desktop BizLens app (kept untouched alongside for reference).

## Intent

BizLens becomes a hosted website that a business owner uses directly to understand their company. Figures come straight from TallyPrime through a local **agent** (the merged Tally Connector); companies without Tally use a manual-entry form on the same site. The differentiator versus "paste a trial balance into a spreadsheet": numbers that are **verified and traceable** to vouchers, **history over time**, an owner-friendly cost model (fixed vs variable), and forward-looking tools the owner can act on.

## Goals

1. Tally → server sync with no typing; manual entry for non-Tally companies.
2. Owner-facing analyses: auto cost classification, drill-down to vouchers + reconciliation to Tally balances, cash bridge ("where did profit go"), customer/product profitability, price-volume-mix, payment behaviour, leakage finder, stock ageing, bank readiness (drawing power, DSCR), 13-week cash forecast, 12-month forecast with bands, decision simulator, stress test, goal planner.
3. Costs are shown to the owner as **Fixed vs Variable** with non-cash and interest overlays, because these drive break-even and loan-cover calculations without asking the owner to read financial statements.
4. Server-side storage with accounts and roles (admin / manager / team member).

## Non-goals (for now)

Packaged desktop installer / auto-update; payments/billing; writing anything back to Tally; GST filing; multi-currency; non-Windows agent packaging.

## Anti-goals

Numbers the owner cannot trace; AI-invented figures; one firm's data visible to another; any write to Tally; financial-statement screens; customer follow-up / collections workflows; advisor-only workflows that the owner cannot use themselves.

## Approach (chosen: A)

TypeScript monorepo (npm workspaces):

- `packages/engine` — pure, deterministic analytics library (no I/O). Single source of truth for every number.
- `apps/server` — Fastify API, Postgres. **Dev/test uses PGlite (real Postgres in-process); production uses `pg`** behind one adapter, so no local Postgres install is needed to run or test.
- `apps/agent` — the Tally Connector merged in (kept as plain JS ESM because its translator is already proven), plus a sync loop that **pushes** to the server and polls for "sync now" requests. Pushing means the site works while the owner's Tally PC is off.
- `apps/web` — React + Vite, ECharts bundled locally (works offline), drill-down drawer.

Rejected: B (vanilla JS + SQLite: UI ceiling), C (Python analytics: two languages, existing logic is JS).

## Data model

Signed amounts everywhere: **debit = +, credit = −** (rupees, JS numbers). Dates are `YYYY-MM-DD` text.

`orgs, users, company_members, companies(source tally|manual), agent_tokens, ledger_groups, ledgers, vouchers(entries/inventory/bills as JSONB), pending_bills, stock_items, cost_class, manual_periods, metric_snapshots, sync_runs`.

Vouchers are replaced per sync window: rows in the window not seen in the sync are deleted (handles deletions/edits in Tally).

## Key decisions / my calls

- Cost classification: regress monthly ledger spend on monthly sales (needs ≥6 months) + name priors; tags ledgers as variable/fixed plus interest/non-cash/tax/one-off/ignore; semi is split by the regression. The owner confirms once; confirmations override and persist. Confidence is shown.
- Verification: engine recomputes every ledger's closing balance from vouchers and compares with Tally's reported closing balance; mismatches are listed and drive a "verified" badge.
- Customer payment days prefer Tally bill references where they exist; receipts without a reference are matched to the oldest open invoice (FIFO) and marked as estimated.
- Taxes are not modelled in the simulator (flagged in UI).
- Stock movement is only known at period level (opening/closing stock values); monthly direct-cost series use purchases + direct expenses.

## Left to the builder

Exact thresholds/weights (documented in code), UI layout details, SQL indexes.

## Verification plan

Engine unit tests on deterministic fixtures with known answers; end-to-end test: mock Tally → agent → server → analysis API; real-Tally validation is the owner's next step.
