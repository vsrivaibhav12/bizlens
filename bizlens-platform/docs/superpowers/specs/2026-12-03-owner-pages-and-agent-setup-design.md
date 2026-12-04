# Owner question pages and zero-touch agent setup

Date: 2026-12-03 · Status: draft for owner approval · Builds on `2026-12-03-bizlens-platform-design.md` (its goals and anti-goals still hold).

## Intent

Two independent pieces of work, built in this order:

1. **Owner question pages.** Today every page is a strip of figure cards followed by a stack of charts, with the explanation hidden behind "How is this worked out?" toggles. Owners see charts they cannot act on. The web app becomes a decision tool: each page answers one question an owner actually asks, says what it means, and says what they can do about it, with the rupee impact. Fewer charts; pies where the question is "what share". The copy, decoration and surface are then cleaned with the unslop-ui rules (github.com/felipebasurto/unslop-ui).
2. **Zero-touch agent setup.** Today the owner must install Node 22, copy `settings.example.json`, paste a long key, and type the exact Tally company name. Setup becomes: unzip, double-click, pick the company from a list, type a 6-character code shown in BizLens.

## Goals

- Every owner page follows one layout: **answer → at most one chart → what it means → what you can do**.
- Explanation sentences are produced by `packages/engine` (deterministic, rule-based, unit-tested), never by the web layer and never by AI.
- Every rupee figure in a sentence is the same number the page shows and can be traced (existing trace drawer).
- Agent: from unzip to first sync without editing a file, typing a company name, or installing anything.

## Non-goals

- New analytics. The pages reuse what the `Bundle` already computes; the engine only gains explanation functions.
- A signed Windows installer (`.msi`/Inno Setup) or a single `.exe`. Possible later on top of the portable folder.
- Weekly brief / WhatsApp delivery (the sentences are designed so it could reuse them later).
- Mobile-first redesign. Pages must remain usable on a phone, as today.

## Anti-goals (failure even if it technically works)

- A sentence whose number differs from the chart or figure beside it.
- Wording that claims a cause the data cannot show ("sales fell because…").
- Advice that implies collections workflows or chasing customers (anti-goal of the platform spec). "What you can do" stays at the owner-decision level: price, cost, credit terms, stock, borrowing.
- Charts kept only for decoration.
- The agent writing to Tally, storing books on the PC, or talking to anything but Tally and the owner's BizLens server.

## Constraints

- Monorepo as today: engine (pure TS), Fastify server, React + Vite + locally bundled ECharts, agent in plain JS ESM.
- Manual-entry companies have far less data (no ledgers, customers or items); their pages must degrade honestly.
- `npm test` and `npm run typecheck` must stay green; existing e2e (mock Tally → agent → server) must keep passing.
- Working tree currently holds a large uncommitted redesign; it is committed before this work starts.

## Approaches

UI:
- **A (chosen): shared page layout; explanations written by the engine.** Testable, keeps one source of truth for numbers and wording, reusable by a future brief. Costs new engine functions and tests per page.
- B: same layout, sentences written in React. Faster, but thresholds and wording scatter across untested components and can drift from the numbers.
- C: report-style pages with almost no charts. Overshoots "fewer charts, some pies".

Agent:
- **A (chosen): portable folder with bundled `node.exe` and a browser setup page; pairing code.** Nothing to install; no new tooling.
- B: single-executable (Node SEA). Awkward with the agent's ESM modules; more antivirus false positives.
- C: real Windows installer. Needs installer tooling and code signing; can be added over A later.

## Part 1: owner question pages

### Page set (owner decided: separate pages)

| Page (nav label) | Question it answers | Chart (at most one) | What you can do draws on |
|---|---|---|---|
| How am I doing? (`home`) | Am I making money, and what needs me first? | none, or a small sales/profit line if it adds the trend | top 3 attention items, each linking to its page |
| Where does money go? (`costs`) | Where does each ₹100 of sales go, and what sets break-even? | **pie**: variable / fixed / tax / profit per ₹100 | largest fixed and variable lines, leakage findings, break-even sensitivity |
| Who pays me? (`customers`) | Who brings profit, who pays slowly, how concentrated am I? | **pie**: share of sales, top 5 customers + "everyone else" | slow payers with money stuck, concentration risk, credit-terms decisions |
| What sells? (`products`) | Which items earn, which lose, what stock is stuck? | **pie**: stock value by age band | best/worst margin items (table), dead stock value |
| Will cash run short? (`cash`) | What is my lowest cash point in 13 weeks, and when? | **line**: 13-week cash, lowest point marked | funding gap, drawings/capex timing, bank readiness (drawing power, DSCR) |
| What if I…? (`decisions`) | What happens to profit and cash if I change price, cost or volume? | the simulator's result (existing) | the simulator itself |

Secondary nav keeps My goals, Data & trust, and the Business review report. Manual-entry companies keep: How am I doing?, Enter figures, What if I…?, Data & trust.

Old hash addresses (`#/c/:id/pl`, etc.) keep resolving through the existing alias map.

### Page layout

```
<Question as page title>                         Books as of 2 hours ago
<Answer: one or two sentences, key figure bold>

[ 2–3 key figures, the first one given more weight ]

[ one chart, neutral title naming the measure, direct labels ]

What this means
  • 2–4 plain sentences, each with its figure

What you can do
  • action sentence ............................ ≈ ₹1.2L a year
  • action sentence ............................ ≈ ₹40k a year

[ detail table where the owner acts on names (customers, items, ledgers) ]
```

Tables replace charts wherever the owner acts on specific names. Figures stay clickable into the trace drawer as today.

### Engine: explanation contract

New module `packages/engine/src/story.ts`:

```ts
interface Line { text: string; figures: { key: string; value: number }[]; tone?: 'good' | 'warn' | 'bad' }
interface Action { text: string; impactPerYear: number | null; page?: PageKey; basis: string }
interface PageStory { key: PageKey; answer: Line; meaning: Line[]; actions: Action[]; caveats: string[] }
explainTally(ix, bundle): Record<PageKey, PageStory>
explainManual(manualBundle): Partial<Record<PageKey, PageStory>>
```

- Sentences are built from bundle values with the existing `fmtInr`/`fmtPct`; each `Line.figures` lists the numbers it quotes so tests can assert the sentence matches the bundle.
- `impactPerYear` uses the same impact logic as existing findings (`insights.ts`, `leakage.ts`, `customers.ts`); `basis` is one short phrase saying how it was estimated, shown on hover/expand.
- Thresholds come from `DEFAULT_THRESHOLDS` / company settings; no new magic numbers without a comment.
- Existing `buildHome` text (`changed`, `attention`) is reused for the home page rather than rewritten.
- Wording rules: describe what moved, never why; sentence case; no em dashes; one idea per sentence (unslop writing rules).

Server: `GET /api/companies/:id/story` returns `explainTally`/`explainManual` output for the company (same range handling and caching as `/analysis`). Pages fetch it alongside the data they already load.

### Web

- New `QuestionPage` component in `kit.tsx` rendering the layout above from a `PageStory` plus page-specific chart/table slots.
- Tabs `Home`, `ProfitCosts`, `Customers`, `ProductsStock`, `CashOutlook`, `Decisions` rewritten onto it. Charts that do not answer the page's question are removed (their data remains reachable via tables or the trace drawer where it matters).
- Pie charts: ECharts `pie`, at most 6 slices, slices labelled directly with label and share, no legend.
- `How` toggles are removed where their content moves into "What this means"; kept only for method notes ("how is this estimated").

### Unslop pass (after the restructure)

Apply unslop-ui to the new pages, default + surface rules: no eyebrows or decorative numbering, no subtitles that repeat headings, chart titles name the measure, no reading instructions ("hover for…"), one encoding per quantity, light hairline gridlines only, direct labels over legends, no arrows on links, link text names the destination, no decorative icons in tinted boxes, no edge accent stripes unless they mark real state (severity), no gradients/glows, font weights capped at 600, spacing snapped to the 4/8 scale, no `transition-all` or count-up animations, edges aligned. Writing rules on every string: no em dashes, sentence case, no AI vocabulary, plain words. Unslop's "never change layout" guardrail is waived for this work because the restructure is the owner's request; palette and type family stay.

## Part 2: zero-touch agent setup

### Owner flow

1. In BizLens: add company (source TallyPrime) → **Data & trust → Connect Tally** shows a 6-character pairing code (valid 15 minutes, single use) and a download link for the agent zip.
2. On the Tally PC: unzip anywhere, double-click `BizLens Agent.cmd`.
3. The browser opens `http://127.0.0.1:4318/setup`:
   - Server address (pre-filled if the zip was downloaded from the server; see below).
   - Checks Tally on `127.0.0.1:9000`. If unreachable: one plain instruction to enable TallyPrime's XML server on port 9000 and open the company, with a Retry button.
   - Lists the open Tally companies (`fetchCompanies`); owner ticks one or more.
   - Owner types a pairing code next to each ticked company; the agent exchanges each for that company's agent token.
   - Offers "Start automatically with Windows" (default on).
4. First sync starts; the page becomes the status page.

### One agent, many companies (owner decided)

One agent on a Tally PC syncs any number of Tally companies.
- Setup lists every open Tally company with a tick box. Each ticked company is paired separately: the owner types the pairing code of the matching BizLens company next to it. Companies can be added or removed later from the same page.
- `settings.json` holds `serverUrl`, `tallyUrl` and a list `companies: [{ tallyCompany, agentToken }]`. The old single `tallyCompany`/`agentToken` form is still read and treated as a one-item list.
- The poll/sync loop runs per company, one sync at a time (Tally handles one heavy export at a time); a "sync now" request for one company does not wait for the schedule of the others.
- The status page shows one row per company: last result, last sync time, error if any.
- Port 4318, one Startup shortcut, one process, regardless of company count.

### Agent changes

- Bundle `node.exe` (Node 22 LTS, win-x64) in the zip; `BizLens Agent.cmd` runs `node.exe src\index.js` from its own folder.
- No `settings.json` → start in setup mode (serve `/setup`, open the default browser) instead of exiting. Settings written to `settings.json` next to the agent after setup.
- Setup page and its POST handlers listen on `127.0.0.1` only; reject requests whose `Host`/`Origin` is not `127.0.0.1:4318`/`localhost:4318`.
- Autostart: a shortcut in the user's Startup folder that runs the agent minimised (no admin rights needed).
- Existing env-var and `settings.json` paths keep working for advanced users and tests.

### Server changes

- `POST /api/companies/:id/pairing-code` (any user who can open the company; see calls below): returns a 6-character code from an unambiguous alphabet (no 0/O/1/I), stored hashed with company id and expiry; creating one invalidates the previous code.
- `POST /api/agent/pair { code, tallyCompany }` (unauthenticated, rate-limited): on a valid unused unexpired code, issues an agent token exactly like today's `agent-token` endpoint, stores `tallyCompany` on the company, marks the code used. Wrong codes count toward a per-IP limit.
- `GET /agent/bizlens-agent.zip`: served by the server with `serverUrl` pre-filled in a `defaults.json` inside the zip. Build script `npm run build:agent-zip` assembles the zip (agent src + `node.exe` downloaded once from nodejs.org into a cache folder, checksum verified against the published SHASUMS).

## Calls made after the builder check (builder's calls, owner may override)

- **Tracing in sentences.** Sentences are not inline-clickable. The key figures strip and tables stay clickable into the trace drawer as today. `Line.figures` is for tests (the sentence quotes the bundle value), not for trace targets. Estimates (`impactPerYear`) are not traceable; each shows its `basis` phrase instead.
- **Who can create a pairing code.** Same rule as today's `/agent-token`: any user who can open the company. There is no "manager" role; roles are admin, advisor, client. Restricting it would stop an owner on a client login from connecting Tally alone.
- **Pie when there is a loss or other income.** The pie shows only non-negative parts of each ₹100 of sales: variable, fixed, tax, and profit when profit is positive. When costs exceed sales, the pie shows how total costs split (variable, fixed, tax) and the answer line states the loss plainly ("Costs are ₹112 for every ₹100 of sales"). Other income is shown as a separate figure, never a slice. The chart title says which of the two it shows.
- **Re-pairing.** Pairing a company that already has synced data from a different Tally company name is refused with a plain message ("This BizLens company holds books from <name>. Add a new company for <other name>."). Pairing a company with no data, or with the same Tally name, is allowed. A successful pairing revokes the company's earlier agent tokens (new PC or reinstall), so two agents never push into one company.

## Testing

- Engine: `story.ts` tests on the existing fixtures: every `Line.figures` value equals the bundle figure; known planted problems (slow payer, rate creep, duplicate bill, dead stock) appear as actions with non-zero impact; manual companies produce only the pages they can support.
- Server: pairing code happy path, expiry, reuse, wrong-code limit, cross-firm isolation.
- Agent: e2e extended to run setup mode against mock Tally (list companies → pair two companies → first sync of each) without a `settings.json`; old single-company `settings.json` still loads. The mock Tally gains a second company to make this possible.
- Web: typecheck; build; render each page against the demo data and read it as an owner.

## Left to the builder

- Exact sentence templates and thresholds (documented in `story.ts`).
- Which existing secondary charts survive on a page, within the "one chart per page" rule.
- Styling details within the existing palette and type.
- Zip layout and build script details.
