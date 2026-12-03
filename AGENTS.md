# AGENTS.md — BizLens

> This file is for AI coding agents. It describes the project as it actually exists today, not as a generic Electron/PDF app.

## Project Overview

**BizLens** is a single-user desktop financial intelligence dashboard for small businesses. Users enter P&L and balance-sheet figures for a client, and the app generates:

- Operating-performance KPIs (sales, contribution margin, fixed/variable costs, break-even, margin of safety, operating profit).
- A business-health assessment across five areas: Liquidity, Discipline, Structure, Concentration, Networth.
- Automated insights (red flags / watch areas / strengths), priority actions, and next steps.
- Scenario simulator with break-even, optimum-path, Monte-Carlo, and working-capital-impact analysis.
- Period-on-period trend analysis when prior periods are saved.
- Executive summary and a printable PDF report.

The UI is designed for Indian accounting conventions: amounts are formatted with the Indian numbering system (lakhs/crores) and the currency is the Indian Rupee (`₹` / `Rs.`).

## Technology Stack

| Layer | Technology |
|-------|------------|
| Runtime / shell | Electron (`main.js`) |
| Alternative shell | `main.py` — a pywebview wrapper around `index.html` (legacy/alternative, not the primary build target) |
| Frontend | Plain HTML, CSS, vanilla JavaScript (no framework) |
| Charts | ECharts 5.5.0 loaded from CDN |
| PDF export | jsPDF 2.5.1 loaded from CDN |
| Build tooling | `electron-builder` (Windows portable target) |
| Package manager | npm |
| Storage | Browser `localStorage` (`bizlens_data_v4`) |

`package.json` declares `electron-prebuilt-compile` as the only devDependency and no runtime dependencies; `electron-builder` is present in `node_modules` and used by the build script.

## File Organization

```
.
├── package.json           # npm scripts and electron-builder config
├── main.js                # Electron main process entry point
├── main.py                # Optional pywebview entry point
├── index.html             # Single-page application markup
├── styles.css             # All UI styles (modern light theme, ~2,200 lines)
├── finance.js             # Core financial calculations and utilities module
├── insights.js            # Insight generation and executive summary module
├── ui.js                  # DOM rendering helpers for report sections
├── pdf.js                 # jsPDF-based report generation
├── bizlens-app.js         # Main orchestrator: state, event listeners, charts
├── test.js                # Minimal Node.js smoke test for finance.js
├── replace_script.js      # One-off patch script used during prior-period editing refactor
├── BizLens.exe            # Pre-built Windows portable executable
└── dist/                  # Output directory when running npm run build
```

### Module Responsibilities

- **`finance.js`** — Pure calculation module exposed as the global `Finance` object. Contains input parsing, validation, report computation, risk assessment, scenario simulation, working-capital cycle, break-even-days, debt-freedom, opportunities, BizLens score, trend analysis, Monte Carlo, and future projections. No DOM access.
- **`insights.js`** — Global `Insights` object. Generates red flags, watch areas, strengths, priority actions, next steps, and the executive summary from a computed report.
- **`ui.js`** — Global `UI` object. Low-level DOM helpers (`setText`, `setHtml`, `toast`, `showLoading`) and renderers for the operating dashboard, simulator, optimum paths, health section, and executive summary.
- **`pdf.js`** — Global `PDF` object. Uses `window.jspdf.jsPDF` to build a multi-page A4 PDF (cover, executive summary, operating performance, business health, SWOT, insights/trends, recommendations, action items).
- **`bizlens-app.js`** — Main application controller. Holds `State`, manages client data in `localStorage`, wires all event listeners, renders ECharts charts, handles modals, import/export, scenarios, and prior periods.
- **`index.html`** — Loads the five script modules in order: `finance.js`, `insights.js`, `ui.js`, `pdf.js`, `bizlens-app.js`.

## Build, Run, and Package Commands

All commands run from the project root.

```bash
# Install dependencies
npm install

# Start the Electron app in development mode
npm start                 # electron-forge start

# Package the app (unpackaged)
npm run package           # electron-forge package

# Build a Windows portable executable
npm run build             # electron-builder --win

# Build using electron-forge
npm run make              # electron-forge make
```

The `build` script produces `dist/BizLens.exe` as a portable Windows app (`win.target: portable`).

### Alternative Python Runner

For quick local testing without Electron:

```bash
python main.py
```

This opens `index.html` in a pywebview window. It is not the supported deployment target.

## Runtime Architecture

1. **Electron main process** (`main.js`) creates a single `BrowserWindow` (1280×800, menu bar hidden) and loads `index.html`.
2. **Renderer process** runs the single-page app.
   - `contextIsolation: true` and `nodeIntegration: false` are set in `main.js`.
3. All application state lives in the renderer and is persisted to `localStorage` under key `bizlens_data_v4`.
4. External CDNs provide ECharts and jsPDF. If either fails to load, the app degrades gracefully:
   - Charts are skipped if ECharts is unavailable.
   - PDF export is disabled if jsPDF is unavailable.

## Data Model

- **Client** — `id`, `name`, `inputs` object, `createdAt`.
- **Inputs** — P&L fields, balance-sheet fields, ageing buckets, concentration percentages, strategic toggles, custom priority actions / next steps, and `priorPeriods`.
- **Thresholds** — User-editable risk thresholds stored under `State.thresholds` and persisted to `localStorage`.
- **Saved Scenarios** — Array attached to `State.savedScenarios`, filtered per client.

Field naming uses two conventions:
- HTML input IDs (e.g. `bsCash`, `inputR`).
- Canonical keys used by `Finance.computeReport` (e.g. `BS_CASH`, `R`). Mapping is defined in `bizlens-app.js` (`fieldToKey`).

## Development Conventions

### Language and Style

- JavaScript is plain ES5/ES6-ish without a transpiler or bundler.
- Modules are written as IIFEs assigned to globals (`Finance`, `Insights`, `UI`, `PDF`).
- Use `const` and `let`; `var` appears in older code.
- Amount formatting:
  - Indian numbering system via `en-IN` locale.
  - Currency prefix is `Rs.` in code and `₹` in the UI/PDF.
- No linting, formatting, or TypeScript configuration is present.

### Code Patterns

- Finance calculations are kept pure and DOM-free in `finance.js`.
- DOM rendering is split between `ui.js` (reusable renderers) and `bizlens-app.js` (chart init and view orchestration).
- Event listeners are wired in `setupEventListeners()` inside `bizlens-app.js`.
- Auto-save: input changes debounce to `saveFormToClient()` (~800 ms) and update `localStorage`.

### Important Business Rules

- `FC_INCLUDES_INT` toggle determines whether entered fixed costs already include interest.
- Zero is a valid, often positive, business signal (e.g., zero debt, zero interest). Do not treat zero as missing data unless the field is required non-zero.
- Validation in `Finance.validateInputs` requires `M`, `R`, and `BS_EQ` to be non-zero.
- The BizLens Score ranges from 0–1000 across five weighted categories.
- Prior periods are limited to 12 snapshots for trend analysis.

## Testing

There is no formal test framework in the project.

### Existing Smoke Test

`test.js` is a minimal Node.js script that loads `finance.js` into a fake DOM-less environment and exercises `computeBreakEvenDays` and `computeWCCycle`:

```bash
node test.js
```

Expected output:

```
computeBreakEvenDays OK
computeWCCycle OK
```

### Manual Testing Checklist

When modifying financial logic, verify at least:

1. Input validation accepts zero for Interest, Purchases, Debt, etc.
2. Report generation shows operating KPIs and the revenue-composition waterfall.
3. Health section renders five numbered sections with correct tags.
4. Simulator updates results live when Sales / VC / FC inputs change.
5. Saving/loading scenarios works and survives app restart.
6. PDF export completes and includes trend tables when prior periods exist.
7. Import/Export JSON preserves all clients, thresholds, and scenarios.

## Security Considerations

- **Content Security Policy:** There is no CSP defined in `index.html`. The app loads third-party scripts (`echarts`, `jspdf`, Google Fonts) from CDN. Adding a strict CSP would break the current architecture.
- **Node integration disabled:** `main.js` sets `nodeIntegration: false` and `contextIsolation: true`, so renderer scripts cannot directly access Node.js APIs.
- **No server or network layer:** All data is local. There is no authentication or authorization.
- **XSS surface:** The app constructs HTML from user input in several places (client names, scenario names, editable actions). `escapeHtml` is used in most places, but review any new DOM insertion carefully.
- **Data loss risk:** All state lives in `localStorage`. Large datasets or browser storage clearing can lose data. The app provides JSON export/import as the only backup mechanism.
- **Trusted local files only:** When importing JSON, the app merges `clients`, `thresholds`, and `savedScenarios` without schema validation. Only import files from trusted sources.

## Common Gotchas

- `bizlens-app.js` is the canonical source of truth for the app. `bizlens-app.js.bak` and `bizlens_temp.js` are old/draft copies; do not edit them unless asked.
- `replace_script.js` was a one-time patch for prior-period editing. It is not part of the build.
- Charts require internet access (ECharts CDN). Offline use still works, but charts will be blank.
- PDF export requires internet access (jsPDF CDN). If unavailable, the PDF button is disabled.
- The Indian number formatter strips commas and re-applies them on every keystroke; be careful when reading raw values — always use `Finance.toNum` or strip commas before parsing.

## Deployment

1. Run `npm run build` to generate `dist/BizLens.exe`.
2. Distribute the single portable executable.
3. No installer or auto-updater is configured.
