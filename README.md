# Samvidhan Atlas (`interactivePolity`)

An interactive, zero-dependency semantic graph and exam-revision atlas of the Constitution of India — built for rapid memorization of Articles 1–395, Schedules 1–12, Union–State parallels, amendments, mnemonics, and exam traps.

**Live Site:** https://swagdrivendeveloper.github.io/interactivePolity/

## Features

- **3 Interactive Views**
  - **Semantic Graph** (`1`) — Color-coded hierarchy tree with hover spotlight, labelled cross-article semantic relation arcs, hidden-link badges, branch mastery bars, and pan/zoom controls.
  - **Constitutional Atlas** (`2`) — Pillar-colored matrix of Parts and Articles with a live mastery strip, arrowheads and labels on SVG relation arcs, and instant peek-to-reveal recall mode.
  - **Union ↔ State Mirror** (`3`) — Side-by-side Part V vs Part VI comparison with a top exam cheat-sheet banner, diff highlights, and a dedicated Mirror quiz mode.
- **Exam Memorization Aids**
  - **Memory Hooks & Mnemonics** — Concise hooks (`RRCSP`, `H-M-P-C-Q`, `AMTM`, `E-F-W-P-A`, `6 mo + 6 wk`, etc.) inside the Inspector.
  - **Quick Exam Compare** — One-click comparisons for commonly confused pairs (e.g., Art. 72 ↔ 161, 32 ↔ 226, 123 ↔ 213, 352 ↔ 356 ↔ 360).
  - **3-Mode Active Recall Quiz** — *Art. → Provision*, *Provision → Art.*, and *Exam Trap Clue* drills with streak tracking and keyboard shortcuts (`1–4`, `Enter`).
  - **Color-Segmented Art. 1–395 Map** — Proportional bottom ribbon colored by constitutional pillar with landmark ticks and clickable jumping.
  - **Borrowed Source Badges** — Country flag badges for instant source retention.
- **9 Dynamic Nesting Dimensions** — Group by Bare Act Parts, Semantic Pillars, Organ of State, Governance Tier, Amendment Majority, Justiciability, Linked Schedule, Borrowed Constitutional Source, or Revision Priority.
- **Instant Bare Act Search** (`/`) — Hot exam article quick-jumps, substring highlighting, arrow-key navigation, and matching by article number, keyword, Schedule, or Amendment.
- **Dark & Light Themes** — High-contrast Archival Legal Atlas design with zero external dependencies.

## Repository Structure

```text
interactivePolity/
├── .github/
│   └── workflows/
│       └── pages.yml         # Official GitHub Actions Pages deployment workflow
├── .gitignore
├── .nojekyll                 # Bypass Jekyll processing on GitHub Pages
├── README.md
├── favicon.svg               # App emblem icon
├── index.html                # GitHub Pages entry point
├── css/
│   └── styles.css            # Archival Legal Atlas design system & layout styles
└── js/
    ├── data.js               # Constitutional dataset, pillar colors, mnemonics & compare pairs
    └── app.js                # Interactive graph, matrix, mirror, inspector, quiz & guide logic
```

## Local Preview

This project uses plain HTML, CSS, and classic JS with zero build steps. Open `index.html` directly or serve it locally:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.
