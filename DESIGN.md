# AutoKufe Design System

Source of truth for the look of the landing and the app. Reference prototype:
`~/.claude/pages/autokufe-f3.html` (direction "F3", picked by Juan 2026-12-02).

## Idea

An accountant's desk, not a SaaS template. The hero object is **the Excel the
product delivers**: real sheet names, real columns, clickable. Around it, paper
things an accountant already uses: a ledger, a Post-it with client progress.
Serious like a tax office (E1), with color (E4).

Rules that follow from it:
- Show the real output, never an illustration of it. Sample data must come from
  the real core writer (columns, sheet names, colors).
- Every number on screen states its basis (footnote) or is not shown.
- Never claim a form, speed or limit the product does not have today.
- No rounded "cards in 3 columns", no blue-violet gradients, no solid blue
  "Get Started" button, no Inter/Roboto/Arial/system-sans.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--green` | `#0f3d3e` | dark bands (hero, pricing), primary dark text button |
| `--paper` | `#f4eddc` | page background, cards on dark |
| `--ink` | `#18302a` | body text on paper |
| `--mango` | `#ffc93c` | highlight words in headlines, brand, Post-it |
| `--coral` | `#e8573a` | the one action color (CTA), kicker labels, "a mano" pain numbers |
| `--leaf` | `#2a9d6b` | positive numbers, "done" |
| Excel green | `#217346` / `#2d6a4f` / `#1b4d3a` | only inside spreadsheet views |
| Exogena blue | `#4472C4` / `#2f528f` | only for Exogena format sheets (matches core output) |
| Review orange | `#FFCC99` | "valor por defecto, revisar" (matches core) |
| Heuristic yellow | `#FFFF99` | "dato heuristico" (matches core) |
| Footer | `#0b2e2f` | |

Corners are square (0 radius) everywhere. Shadows are soft and long
(`0 18px 40px rgba(0,0,0,.3)` on dark, `0 6px 16px rgba(24,48,42,.08)` on paper).

## Type

| Role | Font | Notes |
|---|---|---|
| Headlines, big numbers, plan names | Fraunces 900 | letter-spacing -0.02 to -0.03em, line-height ~1.05 |
| Body, buttons | Archivo 400/600 | |
| Labels, kickers, small facts, sublines | DM Mono 400/500 | kickers uppercase, letter-spacing 1.5-2px |
| Spreadsheet cells | Carlito | metric-compatible with Calibri, so it reads as Excel |
| Handwriting (Post-it, hints) | Kalam | only for notes a person would write by hand |

## Components

- **Spreadsheet window**: title bar with file name, formula bar showing the real
  formula of the selected cell, column letters, row numbers, section band above
  headers, sticky header, sheet tabs at the bottom. Click a cell: formula bar
  updates. "Abrir en grande" opens the same window over the page (95vw x 94vh,
  Esc / click outside closes), so the user never leaves the page.
- **Post-it**: mango paper, tape on top, curled corner, slight rotation (2deg desktop,
  -1.5deg mobile), Kalam. Per-client progress: green "87 ✓" done, coral "760 / 1.204" running.
- **Case card**: paper card on the dark band, coral tag, two columns "A mano" (coral)
  vs "Con AutoKufe" (leaf), footnote with the assumptions.
- **Chip button** (e.g. "Exogena incluida · 6 formatos"): dashed border on dark,
  opens a panel over the page with a live list from the product.
- **Ledger (pricing)**: one paper sheet, one row per plan; clients big (Fraunces 40),
  documents small (DM Mono); the recommended row has a mango left bar.
  Monthly/annual toggle is a square segmented control.
- **Steps**: numbered columns separated by dashed rules, each with a small real
  artifact (listing Excel, Post-it, sheet tabs).
- **FAQ**: `<details>` rows with hairlines, Fraunces question, coral +/–.
- **CTA**: coral fill, white text, square. One CTA per screen.

## Layout

- Max width 1280px, side padding `clamp(20px,4vw,56px)`.
- Desktop first screen (1366x657) must show: headline, CTA, case card and the
  spreadsheet tabs. Mobile (390 wide): headline, CTA, start of the case card.
- Under 760px everything is one column; the Post-it moves below the spreadsheet.

## App (dashboard, jobs, clients)

Same tokens and type. Paper background, green top bar, square elements.
- Job progress uses the Post-it pattern: one line per client, done/running counts.
- Job results open in the spreadsheet window component, not a download-only link.
- Status colors: leaf = done, coral = needs attention, mango = running. No red
  walls for failed jobs; a failed job says what to do next in one line.
