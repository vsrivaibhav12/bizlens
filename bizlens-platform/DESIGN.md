# BizLens design

How BizLens should look, read and behave. Values come from `apps/web/src/styles.css`; where a rule is not built yet it says **Planned**. Each rule carries its reason, so a case this file never mentions can still be decided the same way.

## Who it is for

A business owner in India reading their own books, often on a phone, often without an accountant beside them. They want to know *how am I doing* and *what should I do next*, in words they use. They do not want to learn accounting.

Every screen should answer a question the owner would actually ask. If a screen only shows data, it is not finished.

## Feel

Calm, precise, trustworthy. Closer to Wise (clear about money) and Stripe (precise type, no decoration) than to a trading screen. Money is serious; the interface should not shout. Nothing animates unless the motion explains something (a number loading, a state changing).

## Colour

Neutral surfaces carry the page. Colour is spent only on meaning.

| Job | Token | Value |
|---|---|---|
| Page background | `--bg` | `#eff2f5` |
| Card surface | `--surface` | `#ffffff` |
| Text | `--ink` / `--ink2` / `--muted` / `--faint` | `#121a2a` / `#364152` / `#5d6b82` / `#8794a8` |
| Lines | `--line` / `--line2` | `#dfe5ec` / `#edf1f5` |
| Brand accent (one only) | `--accent` | `#0b6e63` |
| Good / warning / bad / info | `--good` `--warn` `--bad` `--info` | `#0b7a4b` / `#9a5b06` / `#b42318` / `#1a5fb4` |

Rules:
- **One accent.** The teal accent marks the current location and the main action. A second accent would make "what matters" ambiguous.
- **Red, amber and green mean status only.** Never use them as decoration or to colour a chart series. A red number must be something the owner should act on.
- **Chart colours are fixed by job, never by rank**: variable cost `--c-var` blue, fixed cost `--c-fix` orange, profit `--c-profit` green, tax `--c-tax` purple, other `--c-other` amber, everything else `--c-grey`. The same cost is the same colour on every page, so the owner learns the colours once.
- Text on a coloured soft background uses the matching `--t-*` or tone colour, so contrast holds.

## Type

- **Inter Variable** for everything. **Bricolage Grotesque Variable** (`--display`) for headings, the big figure values, the page hero and the answer line. Never for body text or tables.
- Base size 14px, line height 1.5. Headings: page 20px, section 16px, card 14px, weight 600, slight negative tracking.
- **Numbers use tabular figures** (`font-variant-numeric: tabular-nums`) so columns line up and digits do not jitter when they change.
- Sentence case everywhere: labels, buttons, headings, tags. No title case, no all caps for emphasis.
- **No em dashes** in interface copy. Use a full stop, a comma or the word "to".

## Money and numbers

- Rupees with Indian grouping (`12,50,000`). Above a lakh use `L` and `Cr` (`₹4.56 L`, `₹1.07 Cr`); below a lakh write the exact amount (`₹76,500`). Never `K`. `inr()` and `fmtInr()` do this and must agree. Chart axes follow the same units (`₹15 L`). Never a bare number where money is meant.
- A yearly impact says so: "about ₹1.52 L a year".
- **Missing or not applicable shows `n/a`**, never a dash, a zero or a blank. A zero is a claim; `n/a` is honest.
- Negative money is shown with a minus and the `neg` style, not in brackets.
- **No invented numbers.** Every figure comes from Tally, from something the owner typed, or from a stated calculation. The explanation text is written by rules in the engine (`packages/engine/src/story.ts`), not by an AI, so it cannot make up a figure. Every number a sentence quotes is also listed in that line's `figures`, and a test checks it.
- **Estimates and forecasts are always tagged.** Use `<Est>` for estimated values and `<Fcst>` for forecasts. A projected number must never be mistaken for a figure that came from Tally.

## Layout

- Desktop: a 232px sidebar and one content column. Mobile: a bottom tab bar.
- **Question pages.** Six owner questions, each page built the same way and in the same order: the question, the plain-language answer, a strip of figures, one chart when the data supports it, then detail. The same answer sits in the same place every time. This is why we do not use a masonry or free-form grid: owners need predictability more than variety.
- **One job per card.** A card gives one answer, one number or one chart. If a card needs a table, the table is behind "show details".
- Cards use `--radius` 12px, a 1px `--line` border and a barely visible shadow. No heavy shadows, no gradients.
- Charts: at most one per question, and only when the data supports it (for example the monthly trend needs at least four complete months). A pie is used only for a share of a whole that adds up.
- Every chart has a title that says what it shows and an accessible label. A chart that needs reading help (the monthly trend, the cash line) also gets one plain line under the title.

## Showing the work

Every sentence on a question page that quotes numbers can be opened in place: "Show the numbers" lists each figure with a plain label and the same unit the sentence used. The answer line works the same way, and each action has "How this is worked out". Where a figure comes from the books, "See where it comes from" opens the existing trace down to the ledger, stock item or vouchers. The card grows; the owner never leaves the page.

The labels, units and trace targets are written by the engine (`figureInfo` in `packages/engine/src/story.ts`), never by the web app, and a test checks that every figure a story quotes has them.

## Confirming destructive actions

Plain confirmation, not hold-to-confirm. Say exactly what will go and that it cannot be undone, in concrete counts ("this removes 2,233 vouchers"), with a clearly named button ("Remove company"), and a Cancel that is the default. Red is used only on the destructive button.

## Copy

- Talk like a helpful person, not a system. "Customers pay you in 62 days on average" beats "DSO: 62".
- Use the owner's words: sales, profit, cash, who owes you, who you owe. Accounting terms go in the glossary ("What the words mean") and the "How is this calculated?" disclosure.
- Be concrete: name the customer, the amount and the number of days. Avoid "some", "several", "significant".
- Say what to do next when something is wrong. An error names the cause and the fix: "Cannot reach BizLens at http://127.0.0.1:8080. Check the address and the internet connection."
- No marketing language, no exclamation marks, no emoji.

## States

- **Loading:** a skeleton the size of the content, not a spinner in empty space.
- **Empty:** say why it is empty and what puts data here ("Nothing read yet. Connect the agent below.").
- **Error:** inside the page, in a notice, with the fix. A failed load on a question page shows the error, never an endless skeleton.
- **Out of date:** show how old the data is ("last verified read 3 hours ago"), because a calm screen with stale numbers is worse than a loud one.

## Trust rules that shape the design

- BizLens only **reads** from Tally and never writes to it. The interface says so wherever the connection is set up.
- A read is published only after it is complete and checked against Tally's own counts. If it fails, the owner keeps seeing the last complete read, and the screen says that.
- The agent's setup page runs only on this PC (127.0.0.1) and follows the same copy and colour rules as the web app.

## Accessibility

- Text contrast at least 4.5:1 against its background. Status is never colour alone: pair it with a word or icon.
- Everything reachable by keyboard; visible focus.
- Charts have a text label and the numbers are available elsewhere on the page.
- Touch targets at least 40px on mobile (a target; not yet checked across every control).

## Checking a change against this file

1. Does the screen answer a question an owner would ask, in their words?
2. Is colour used only for meaning, with the single accent?
3. Is every figure real, traceable and, if projected, tagged?
4. Sentence case, no em dashes, `n/a` for missing values?
5. Does it still read well on a phone?
