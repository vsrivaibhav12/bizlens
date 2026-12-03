# Owner question pages and zero-touch agent setup: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the chart-heavy web app into six owner question pages whose explanations come from the engine, then let an owner connect one or many Tally companies by unzipping the agent, ticking companies and typing pairing codes.

**Architecture:** A new pure engine module `story.ts` turns the existing `Bundle` into per-page answer / meaning / action text; the server exposes it at `/story`; a shared `QuestionPage` React component renders it with at most one chart per page. The agent gains a multi-company settings list, a localhost setup page, and a pairing-code exchange with the server; a build script packages it with `node.exe` and the server serves the zip with its own address pre-filled.

**Tech Stack:** TypeScript engine (vitest), Fastify + PGlite/pg, React + Vite + ECharts, plain JS ESM agent on Node 22.

**Spec:** `docs/superpowers/specs/2026-12-03-owner-pages-and-agent-setup-design.md`

## Global Constraints

- Every explanation sentence is produced in `packages/engine`, never in the web layer, never by AI.
- A sentence's figures must equal the bundle values shown beside it.
- Sentences describe what moved, never why: no "because", "due to", "caused".
- "What you can do" stays at owner decisions (price, cost, credit terms, stock, borrowing); no chasing/collections workflows.
- At most one chart per page; pies have at most 6 slices, direct labels, no legend, no negative slices.
- Copy rules (unslop): sentence case; no em dashes (a lone "—" for an empty value is fine); no AI vocabulary (crucial, seamless, unlock, empower, leverage, elevate…); headings and card titles 5 words or fewer (page questions exempt); chart titles name the measure; no "hover/click to…" reading instructions; no arrows on links; weights ≤ 600; no gradients/glows; spacing on the 4/8 scale.
- Agent: read-only on Tally; stores no books on the PC; talks only to Tally and the owner's BizLens server; setup server binds `127.0.0.1` only.
- Pairing code: 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, valid 15 minutes, single use, stored hashed; creating one invalidates the company's previous code.
- `npm test` and `npm run typecheck` stay green after every task.

## Review Focus

1. Company without item quantities or stock items (`products.available` / `stock.available` false): "What sells?" must say so in the answer and render no empty pie. Test in Task 2.
2. Loss-making business (costs exceed sales): costs pie switches to the split of total costs and the answer states the loss as "Costs are ₹X for every ₹100 of sales". Test in Task 1.
3. Short history (under 6 months) or empty 13-week forecast: cash page answer says the forecast needs more history; no chart. Test in Task 2.
4. During setup Tally is not running or the XML port is off, or a pairing code is wrong/expired: plain message, Retry, other ticked companies still pair. Tests in Tasks 9 and 11.
5. One of two paired companies has its token revoked (401): the other keeps syncing and its status row shows the error. Test in Task 10.

---

### Task 0: Baseline commit

**Files:** whole working tree (the uncommitted redesign).

- [ ] **Step 1:** Run `npm test` and `npm run typecheck`. Expected: both pass. If either fails, stop and report; do not fix unrelated failures silently.
- [ ] **Step 2:** Commit everything currently modified/deleted with message `Commit web redesign work in progress before owner pages`.

---

### Task 1: Engine story contract, home and costs pages

**Files:**
- Create: `packages/engine/src/story.ts`
- Modify: `packages/engine/src/index.ts` (export `story.ts`)
- Test: `packages/engine/test/story.test.ts`

**Interfaces:**
- Produces:
```ts
export type PageKey = 'home' | 'costs' | 'customers' | 'products' | 'cash' | 'decisions';
export interface StoryLine { text: string; figures: { key: string; value: number }[]; tone?: 'good' | 'warn' | 'bad' }
export interface StoryAction { text: string; impactPerYear: number | null; page?: PageKey; basis: string }
export interface Slice { label: string; value: number; kind: 'variable' | 'fixed' | 'tax' | 'profit' | 'other' }
export interface PageStory {
  key: PageKey; question: string; answer: StoryLine; meaning: StoryLine[]; actions: StoryAction[]; caveats: string[];
  /** page-specific chart data; absent means no chart */
  pie?: { title: string; slices: Slice[] };
}
export function explainTally(ix: BooksIndex, b: Bundle, thr?: Thresholds): Record<PageKey, PageStory>;
```
- Questions (exact copy): home `How am I doing?`, costs `Where does money go?`, customers `Who pays me?`, products `What sells?`, cash `Will cash run short?`, decisions `What if I…?`.
- Consumes: `buildHome(ix, b)` (reuse `attention` for home actions, `changed` for home meaning), `b.owner` (`per100`, `breakEven`, `perMonth`), `b.leakage`, `b.classification`.

- [ ] **Step 1: Write failing tests** in `story.test.ts` using `makeBooks({ months: 14 })`:
  - `figures match the bundle`: for every page, every `StoryLine.figures[i].value` equals the bundle value named by its `key` (keep a `const FIGURE_SOURCES: Record<string, (b: Bundle) => number>` exported from `story.ts` for this; assert `toBeCloseTo(…, 6)`).
  - `no causal words`: joined text of every answer/meaning/action does not match `/because|due to|caused/i`, and contains no `—` (em dash).
  - `home actions mirror attention`: `home.actions.length === buildHome(ix,b).attention.length` and each has `page` set.
  - `costs pie adds up when profitable`: slices non-negative, sum ≈ 100, kinds ⊂ {variable, fixed, tax, profit}, title `Each ₹100 of sales`.
  - `costs pie when loss-making`: build books where costs exceed sales (fixture option or scale sales down 40% before `analyseTally`); expect title `How costs split`, slices sum ≈ 100 of total costs, no `profit` slice, and `answer.text` matches `/^Costs are ₹[\d.,]+[A-Za-z]* for every ₹100 of sales/`.
  - `costs actions carry impact`: every costs action has `impactPerYear` ≥ 0 or null and non-empty `basis`; actions sorted by `impactPerYear` descending (nulls last).
- [ ] **Step 2:** Run `npx vitest run packages/engine/test/story.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `explainTally` for `home` and `costs`** (other keys return a minimal placeholder `PageStory` with the right `question` and an answer line `Not ready` so the type is complete; Task 2 fills them).
  - home answer: sold X a month and kept/lost Y (reuse wording of current Home hero); meaning: up to 3 `changed` lines; actions from `attention` with `impactPerYear = impact || null`, `basis` = finding title.
  - costs answer (profitable): `Of every ₹100 of sales, ₹V goes to costs that move with sales and ₹F to costs that stay. You keep ₹P.`; meaning: break-even sales a month and margin of safety, the largest fixed ledger and largest variable ledger with their monthly amounts, unconfirmed share if > 20%; actions: from `b.leakage` plus "Fixed costs above X" style lines from the 3 largest fixed ledgers, impact = 10% of annual amount with basis `if cut by a tenth`.
  - Format money with `fmtInr`, percentages with `fmtPct`; no em dashes.
- [ ] **Step 4:** Run the test file. Expected: PASS. Then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Add engine story for home and costs pages`.

---

### Task 2: Engine story for customers, products, cash, decisions

**Files:**
- Modify: `packages/engine/src/story.ts`
- Test: `packages/engine/test/story.test.ts`

**Interfaces:**
- Consumes: Task 1 types; `b.customers` (`rows`, `concentration`, `totalOverdue`, `findings`), `b.products`, `b.stock` (`available`, `buckets`, `deadValue`, `excessValue`, `findings`), `b.cash13` (`minCash`, `minWeek`, `firstShortfallWeek`, `weeks`, `conservative`), `b.bank` (`drawingPower`, `dscr`), `b.owner.breakEven.sensitivity`.
- Produces: also `export interface CashLine { weeks: { week: number; closing: number }[]; minWeek: number; minCash: number }` and `PageStory.cash?: CashLine` (only on the cash page).

- [ ] **Step 1: Failing tests:**
  - `customers pie`: top 5 customers by `shareOfSales` + `Everyone else`; ≤ 6 slices; sum ≈ 100; title `Share of sales`.
  - `customers actions`: for each row with `overdue > 0` among the 3 largest overdue, an action whose text names the customer and whose `impactPerYear` equals that row's `creditCost` (basis `cost of money tied up`); no text matches `/chase|remind|call|follow up/i`.
  - `products without item data`: books with no inventory lines (`makeBooks` option or strip `inventory` from vouchers) → `products.answer.text` matches `/no item/i`, `products.pie` undefined.
  - `products stock pie`: when `stock.available`, slices are the non-zero `stock.buckets`, title `Stock by days since last sale`.
  - `cash line`: `cash.cash.weeks.length === b.cash13.weeks.length`, `minCash === b.cash13.minCash`; answer names the lowest week.
  - `cash with short history`: `analyseTally(makeBooks({ months: 3 }))` → if `cash13.weeks` empty, `cash.cash` undefined and answer matches `/more history/i`.
  - `decisions`: answer names the break-even sales; actions are the top 3 `breakEven.sensitivity` ledgers.
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement the four pages. Customers answer: top customer share and total overdue. Products answer: best and worst margin item (when `products.available`), else the no-item-data sentence. Cash answer: `Cash is lowest at ₹X in week N.` or `Cash stays above ₹X for 13 weeks.`; actions: funding gap (from `firstShortfallWeek`), drawing-power headroom, DSCR below 1.25.
- [ ] **Step 4:** Run tests and `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Add engine story for customers, products, cash and decisions`.

---

### Task 3: Engine story for manual companies

**Files:** Modify `packages/engine/src/story.ts`; test `packages/engine/test/story.test.ts`.

**Interfaces:**
- Produces: `export function explainManual(m: ManualBundle): Partial<Record<PageKey, PageStory>>` returning only `home` and `decisions` (manual companies have no ledgers, customers or items).

- [ ] **Step 1: Failing test** using the manual fixture already used by existing manual tests (search `analyseManual(` in `packages/engine/test`): keys are exactly `['home','decisions']`; home figures match `m.report.monthly`; with `m.report === null` returns `{}`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement from `m.report.monthly` and `m.findings` (actions from findings, non-positive severity, impact as `impactPerYear`).
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `Add engine story for manual companies`.

---

### Task 4: Server story endpoint

**Files:** Modify `apps/server/src/app.ts` (next to `/home`); test `apps/server/test/server.test.ts`.

**Interfaces:**
- Produces: `GET /api/companies/:id/story` → `{ mode: 'tally' | 'manual', pages: Partial<Record<PageKey, PageStory>> }` or `{ mode, empty: true }`. Uses `getAnalysis(db, c, rangeOf(req))` and `explainTally(e.ix, e.bundle, thresholds)` with company thresholds as `/analysis` does; manual uses `explainManual(await manualNow(c))`.

- [ ] **Step 1: Failing test** after the existing full-sync test: `GET /story` returns status 200 with `pages.costs.question === 'Where does money go?'`; another firm's admin gets 404 (same as other company routes).
- [ ] **Step 2:** Run `npx vitest run apps/server/test/server.test.ts`. Expected: FAIL (404 route).
- [ ] **Step 3:** Add the route.
- [ ] **Step 4:** Run. Expected: PASS. `npm run typecheck` passes.
- [ ] **Step 5:** Commit `Serve page stories from the server`.

---

### Task 5: Web question page frame and navigation

**Files:**
- Modify: `apps/web/src/kit.tsx` (add `QuestionPage`), `apps/web/src/chart.tsx` (add `Pie`), `apps/web/src/pages/Workspace.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- Consumes: `/story` response (Task 4).
- Produces:
  - `TabProps` gains `story: Partial<Record<PageKey, PageStory>> | null` (type the story locally in `apps/web/src/story.ts` mirroring Task 1's interfaces; the web app does not import the engine).
  - `QuestionPage({ s, figures, chart, children }: { s: PageStory; figures?: ReactNode; chart?: ReactNode; children?: ReactNode })` renders, in order: `s.question` as page title, answer text (key figures bold via `figures` values matched in text is not required; render plain text), `figures` slot, `chart` slot, `What this means` list, `What you can do` list (each action text with right-aligned `≈ {inr(impactPerYear)} a year` when non-null, `title={basis}`, links to `#/c/:id/:page` when `page` set), then `children` (detail tables), then caveats.
  - `Pie({ title, slices, height }: { title: string; slices: Slice[]; height?: number })`: ECharts pie, colours from `COLORS` by `kind`, label `{b}\n{d}%`, no legend, no hover instructions.
- Navigation (`PRIMARY`): `home` label `How am I doing?` short `Home`; `costs` `Where does money go?` short `Money`; `customers` `Who pays me?` short `Customers`; `products` `What sells?` short `Products`; `cash` `Will cash run short?` short `Cash`; `decisions` moves into PRIMARY as `What if I…?` short `What if`. SECONDARY keeps `goals` (`My goals`), `data` (`Data & trust`), report. Manual: `home`, `manual`, `decisions`, then `data`. Keep the `ALIAS` map; add `sim: 'decisions'` stays.
- Workspace loads `/story` with `useLoad` beside `/analysis` and passes it in props.

- [ ] **Step 1:** Implement; `npm run typecheck`. Expected: PASS.
- [ ] **Step 2:** `npm run build:web`. Expected: build succeeds.
- [ ] **Step 3:** Commit `Add question page frame, pie chart and owner navigation`.

---

### Task 6: Home and money pages

**Files:** Rewrite `apps/web/src/tabs/Home.tsx`, `apps/web/src/tabs/ProfitCosts.tsx`.

- Home: `QuestionPage` with `story.home`; figures strip of 3 (`Sales a month`, `Profit a month`, `Cash and bank`; first wider via a `lead` class); one chart only if `home.trend` has ≥ 4 complete months: sales/profit line titled `Sales and profit by month`, direct end labels, no legend. Remove the waffle, outlook band chart and "What changed"/"What needs attention" panels (their content is now `meaning`/`actions`). Goal progress line stays under figures when a goal exists.
- Money (`ProfitCosts`): `QuestionPage` with `story.costs`; chart = `Pie` from `story.costs.pie`; detail table of cost ledgers (ledger, bucket, amount a month, confidence) keeping the existing classification-confirm controls; figures strip: break-even sales a month, margin of safety, fixed costs a month. Remove every other chart in this tab.
- Keep trace clicks on figures and ledger names.

- [ ] **Step 1:** Implement; `npm run typecheck` PASS; `npm run build:web` PASS.
- [ ] **Step 2:** `npm run demo`, sign in as the demo user, open both pages; confirm one chart each, sentences visible without toggles, pie labels readable. Note results in the commit body.
- [ ] **Step 3:** Commit `Rebuild home and money pages as question pages`.

---

### Task 7: Customers, products, cash and what-if pages

**Files:** Rewrite `apps/web/src/tabs/Customers.tsx`, `ProductsStock.tsx`, `CashOutlook.tsx`; modify `Decisions.tsx`.

- Customers: pie from `story.customers.pie`; table: customer, sales, share, avg days to pay, overdue, net contribution; risk shown as text tag, not colour bar.
- Products: pie from `story.products.pie` when present; table of items (revenue, margin %, price trend) best first, plus a not-moving stock table (item, value, days since sale) when `stock.available`.
- Cash: line chart from `story.cash.cash` titled `Cash at week end`, lowest point marked with a single label `Lowest ₹X`; owner-inputs form (principal, drawings, planned capex) stays below as `Things only you know`.
- What if: wrap the existing simulator in `QuestionPage` with `story.decisions`; keep at most the simulator's result chart.
- [ ] **Step 1:** Implement; typecheck and build PASS.
- [ ] **Step 2:** Check all four in the demo as in Task 6, including the manual demo company (home, figures, what if).
- [ ] **Step 3:** Commit `Rebuild customers, products, cash and what-if pages`.

---

### Task 8: Unslop pass

**Files:** `apps/web/src/styles.css`, `kit.tsx`, `ui.tsx`, `shell.tsx`, all files in `apps/web/src/tabs` and `apps/web/src/pages`.

- Apply the Global Constraints copy rules plus unslop U1–U25 to every visible string and decoration: remove eyebrows, decorative numbering (`Section num`), subtitles that repeat titles, "Click to see…" subs, arrows on links, tinted icon boxes, edge accent stripes not bound to severity, `transition: all`, gradients, weights 700+ (→ 600), off-scale spacing (snap to 4/8/12/16/20/24/32/40/48/64). Chart scaffolding: hairline gridlines only.
- Remove now-unused components and imports (`Waffle`, `Section` numbering, old `Kpi`/`Spark` if unused).
- [ ] **Step 1:** `grep -rn "—" apps/web/src --include=*.tsx` and fix every user-visible em dash except lone empty-value dashes; grep for `font-weight: 7|font-weight: 8|font-weight: 9|transition: all|linear-gradient` in `styles.css` → none left.
- [ ] **Step 2:** typecheck, build PASS; review pages in the demo.
- [ ] **Step 3:** Commit `Unslop web copy and surface`.

---

### Task 9: Server pairing codes

**Files:** Modify `apps/server/src/db.ts` (migration), `apps/server/src/app.ts`, `apps/server/src/auth.ts` (code generator); test `apps/server/test/server.test.ts`.

**Interfaces:**
- Table: `pairing_codes (id SERIAL PK, company_id INT REFERENCES companies ON DELETE CASCADE, code_hash TEXT UNIQUE NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ)`; `agent_tokens` gains `revoked_at TIMESTAMPTZ`; `authAgent` rejects revoked tokens.
- `newPairingCode(): string` in `auth.ts` (6 chars, alphabet from Global Constraints, `crypto.randomInt`).
- `POST /api/companies/:id/pairing-code` (same access as `/agent-token`; Tally companies only) → `{ code, expiresAt }`; deletes the company's unused codes first.
- `POST /api/agent/pair` body `{ code, tallyCompany }` → `{ token, companyId, name }`. Errors (400, plain text): unknown/used/expired code → `That code is not valid. Create a new one in BizLens.`; company has synced data and `tally_company` differs → `This BizLens company holds books from <name>. Add a new company for <tallyCompany>.`. On success: insert agent token, set `revoked_at=now()` on the company's other tokens, set `tally_company`, mark code used.
- Rate limit: max 10 failed pair attempts per IP per 15 minutes (in-memory map), then 429.

- [ ] **Step 1: Failing tests:** happy path (token works on `/api/agent/poll`); reuse → 400; expired (update `expires_at` in db) → 400; new pairing revokes the old token (old token → 401); mismatched Tally name on a company with data → 400 with that message; 11th wrong code from same IP → 429; code from firm A cannot be created by firm B's admin (404).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run server tests and `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Add pairing codes for agent setup`.

---

### Task 10: Agent runs many companies

**Files:** Modify `apps/agent/src/config.js`, `sync.js`, `index.js`; test `apps/agent/test/e2e.test.ts`, `apps/agent/test/mock-tally.js`.

**Interfaces:**
- `config.companies: { tallyCompany: string; agentToken: string }[]`; `configure()` builds it from `f.companies`, else from legacy `agentToken`/`tallyCompany` (env vars included) as a one-item list. `saveSettings(patch)` writes `settings.json` (merge, pretty JSON).
- `api(path, body, { method, token })`: `token` required; `runSync({ company, log, today, mode })` uses `company.agentToken` and `company.tallyCompany` instead of `config.agentToken`/`config.tallyCompany`.
- `index.js`: per-company state `{ running, lastRun, lastResult, lastError }` keyed by `tallyCompany`; one global queue so only one sync runs at a time; `tick()` polls each company; a 401 on one company sets its `lastError` to `Disconnected from BizLens. Pair this company again.` and does not stop the others. Status page shows one row per company.
- Mock Tally: `startMock({ companies: 2 })` serves two companies (second named `Demo Traders Unit 2`, different seed); `TB_Companies` lists both; `SVCURRENTCOMPANY` accepts either.

- [ ] **Step 1: Failing tests:** legacy settings load as one company; two companies sync to two BizLens companies with different voucher counts; revoking one company's token (via a fresh `/pair` for it) makes its next sync fail with the disconnected message while the other still succeeds.
- [ ] **Step 2:** Run `npx vitest run apps/agent/test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run agent tests and `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Let one agent sync several Tally companies`.

---

### Task 11: Agent setup page

**Files:** Create `apps/agent/src/setup.js`; modify `index.js`; test `apps/agent/test/setup.test.ts`.

**Interfaces:**
- `createSetupRoutes({ fetchCompanies, pair, save, startAutostart })` returns a request handler mounted on the existing `127.0.0.1:4318` server. Routes: `GET /setup` (HTML page), `GET /setup/tally` → `{ ok: true, companies: string[] }` or `{ ok: false, message: 'TallyPrime is not answering on port 9000. In TallyPrime, turn on the XML server on port 9000 and open your company, then retry.' }`; `POST /setup/pair` body `{ serverUrl, items: [{ tallyCompany, code }] }` → `{ results: [{ tallyCompany, ok, message? }] }` (each item independent); `POST /setup/autostart` body `{ on: boolean }`.
- All `/setup*` requests whose `Host` is not `127.0.0.1:4318` or `localhost:4318`, or POSTs whose `Origin` is present and not one of those, get 403.
- No `settings.json` (or no companies) → start in setup mode: serve `/setup`, open the browser with `start "" http://127.0.0.1:4318/setup` (Windows) and do not exit. `defaults.json` next to the agent pre-fills `serverUrl`.
- Autostart (no `.lnk`, no admin rights): write a small `BizLens Agent.cmd` in `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` that runs the agent minimised (`start /min`). Removing turns it off.
- Page copy: sentence case, no em dashes; steps shown as a single form: server address, Tally companies with tick boxes and a code field each, "Start with Windows" checkbox, button `Connect`.

- [ ] **Step 1: Failing tests** (`setup.test.ts`, in-process server + mock Tally with 2 companies + real BizLens app as in e2e): `/setup/tally` lists both; pairing one good and one wrong code returns `ok:true` and `ok:false` respectively and `settings.json` (temp path via `BIZLENS_AGENT_SETTINGS`) holds only the good one; mock Tally stopped → `ok:false` with the message; request with `Host: evil.test` → 403; POST with `Origin: http://evil.test` → 403.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run agent tests and `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Add browser setup for the agent`.

---

### Task 12: Agent download and Connect Tally screen

**Files:**
- Create: `scripts/build-agent-zip.ts`, `apps/server/src/zip.ts`, `apps/agent/BizLens Agent.cmd`
- Modify: `.gitignore` (add `dist/`, `.cache/`), `package.json` (script `build:agent-zip`), `apps/server/src/app.ts`, `apps/web/src/tabs/DataTrust.tsx`, `README.md`
- Test: `apps/server/test/zip.test.ts`

**Interfaces:**
- `buildZip(entries: { name: string; data: Buffer }[]): Buffer` in `zip.ts`: standard ZIP, deflate via `zlib.deflateRawSync`, CRC via `zlib.crc32`; no new dependency.
- `build-agent-zip.ts`: downloads `node-v22.x-win-x64.zip` from nodejs.org once into `.cache/node/`, verifies against `SHASUMS256.txt`, extracts `node.exe`, writes `dist/agent/` (agent `src/`, `package.json`, `BizLens Agent.cmd`, `node.exe`). Version pinned in the script.
- `BizLens Agent.cmd`: `cd /d "%~dp0"` then `node.exe src\index.js`.
- `GET /agent/bizlens-agent.zip` (signed-in users only): zips `dist/agent/` plus `defaults.json` `{ "serverUrl": <PUBLIC_URL env or request origin> }`, caches the buffer per server URL in memory; 404 with `Run npm run build:agent-zip on the server first.` when `dist/agent` is missing.
- Data & trust, Tally companies: section `Connect Tally` with button `Create pairing code` showing the code large, its expiry time, and a `Download the agent` link; keep the old connection-key flow under `Advanced`.
- README "Connect a Tally company" rewritten to the new four steps.

- [ ] **Step 1: Failing test** `zip.test.ts`: `buildZip` of two entries round-trips: parse with `zlib.inflateRawSync` on each local header's data and compare bytes; central directory count = 2.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement zip, route, script, cmd, UI, README.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build:web` PASS; run `npm run build:agent-zip` once and confirm `dist/agent/node.exe` exists.
- [ ] **Step 5:** Manual check: `npm run demo`, create a pairing code, download the zip, unzip to a temp folder, run `BizLens Agent.cmd` against `node apps/agent/test/mock-tally.js`, pair, see first sync land in BizLens.
- [ ] **Step 6:** Commit `Add agent download and pairing screen`.
