# BizLens Platform — Design

Date: 2026-12-03 · Status: approved by owner ("go with A, build all") · Supersedes the desktop BizLens app (kept untouched alongside for reference).

## Intent
BizLens becomes a hosted website for accountants/advisors and their clients. Figures come straight from TallyPrime through a local **agent** (the merged Tally Connector); companies without Tally use a manual-entry form on the same site. The differentiator versus "paste a trial balance into an AI chat": numbers that are **verified and traceable** to vouchers, **history over time**, **peer benchmarks**, **advisor-confirmed judgement**, and **proactive alerts**.

## Goals
1. Tally → server sync with no typing; manual entry for non-Tally companies.
2. All agreed analyses: auto cost classification, drill-down to vouchers + reconciliation to Tally balances, cash bridge ("where did profit go"), customer/product profitability, price-volume-mix, payment behaviour, leakage finder, stock ageing, bank readiness (drawing power, DSCR), 13-week cash forecast, 12-month forecast with bands, budget vs actual, decision simulator, stress test, goal planner, peer benchmarks, alerts, action tracker, presentation mode. (Ask-your-books was built, then removed at the owner's request.)
3. Server-side storage with accounts, roles (admin / advisor / client).

## Non-goals (for now)
Packaged desktop installer / auto-update; payments/billing; writing anything back to Tally; GST filing; multi-currency; non-Windows agent packaging.

## Anti-goals
Numbers an advisor cannot trace; AI-invented figures; one firm's data visible to another; any write to Tally.

## Approach (chosen: A)
TypeScript monorepo (npm workspaces):
- `packages/engine` — pure, deterministic analytics library (no I/O). Single source of truth for every number.
- `apps/server` — Fastify API, Postgres. **Dev/test uses PGlite (real Postgres in-process); production uses `pg`** behind one adapter, so no local Postgres install is needed to run or test.
- `apps/agent` — the Tally Connector merged in (kept as plain JS ESM because its translator is already proven), plus a sync loop that **pushes** to the server and polls for "sync now" requests. Pushing (rather than the browser pulling) means the site works while the client's Tally PC is off, and alerts/benchmarks run server-side.
- `apps/web` — React + Vite, ECharts bundled locally (works offline), presentation mode, drill-down drawer.
Rejected: B (vanilla JS + SQLite: UI/benchmark ceiling), C (Python analytics: two languages, existing logic is JS).

## Data model
Signed amounts everywhere: **debit = +, credit = −** (rupees, JS numbers). Dates are `YYYY-MM-DD` text.
`orgs, users, company_members, companies(source tally|manual), agent_tokens, ledger_groups, ledgers, vouchers(entries/inventory/bills as JSONB), pending_bills, stock_items, cost_class, manual_periods, budgets, metric_snapshots, alerts, actions, sync_runs`.
Vouchers are replaced per sync window: rows in the window not seen in the sync are deleted (handles deletions/edits in Tally).

## Key decisions / my calls
- Cost classification: regress monthly ledger spend on monthly sales (needs ≥6 months) + name priors; classes variable/fixed/semi/interest/depreciation/ignore; semi is split by the regression. Advisor confirms once; confirmations override and persist. Confidence shown.
- Verification: engine recomputes every ledger's closing balance from vouchers and compares with Tally's reported closing balance; mismatches are listed and drive a "verified" badge.
- Customer payment days use FIFO matching of receipts to invoices (shown as an approximation in the UI, `method: "fifo"`). Matching by Tally bill reference is a planned refinement.
- Benchmarks: only within the same org and industry, shown only when ≥5 peers; no identities.
- Taxes are not modelled in the simulator (flagged in UI).
- Stock movement is only known at period level (opening/closing stock values); monthly direct-cost series use purchases + direct expenses.

## Left to the builder
Exact thresholds/weights (documented in code), UI layout details, SQL indexes.

## Verification plan
Engine unit tests on deterministic fixtures with known answers; end-to-end test: mock Tally → agent → server → analysis API; real-Tally validation is the owner's next step.
