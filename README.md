# Samvidhan Atlas (`interativePolity`)

An interactive, zero-dependency semantic graph and study atlas of the Constitution of India — built for rapid revision of Articles 1–395, Schedules 1–12, Union–State parallels, amendments, and exam traps.

**Live Site:** https://swagdrivendeveloper.github.io/interativePolity/

## Features

- **3 Interactive Views**
  - **Semantic Graph** (`1`) — Pan/zoom hierarchy tree with cross-article semantic relation arcs.
  - **Constitutional Atlas** (`2`) — Matrix grid of Parts and Articles with live SVG arcs linking related provisions.
  - **Union ↔ State Mirror** (`3`) — Side-by-side comparison of Part V (Union) and Part VI (State) counterparts with key differences highlighted.
- **9 Dynamic Nesting Dimensions** — Group by Bare Act Parts, Semantic Pillars, Organ of State, Governance Tier, Amendment Majority, Justiciability, Linked Schedule, Borrowed Constitutional Source, or Revision Priority.
- **Active Recall & Mastery Tracking** — Cycle Study / Hide Provisions / Hide Numbers (`R`), mark articles *Unseen* / *Revise* / *Mastered* (persisted in `localStorage`), and run auto-generated 5-question branch drills (`Quiz Branch`).
- **Instant Bare Act Search** (`/`) — Search by article number (e.g., `21`, `123`, `243D`), keyword, Schedule, or Amendment.
- **Dark & Light Themes** — Archival legal atlas palette with zero external dependencies.

## Repository Structure

```text
interativePolity/
├── .gitignore
├── .nojekyll                 # Bypass Jekyll processing on GitHub Pages
├── README.md
├── favicon.svg               # App emblem icon
├── index.html                # GitHub Pages entry point
├── css/
│   └── styles.css            # Archival Legal Atlas design system & layout styles
└── js/
    ├── data.js               # Constitutional knowledge base (Parts, Schedules, Articles, Mirror pairs)
    └── app.js                # Interactive graph, matrix, mirror, inspector, quiz & guide logic
```

## Local Preview

Since this project uses plain HTML, CSS, and classic JS with zero build steps, you can open `index.html` directly in a browser or serve it locally:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.
