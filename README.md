# OTC Derivatives Trade Lifecycle: Vanilla Interest Rate Swap

[![CI](https://github.com/SairajJadhav18/irs-trade-lifecycle/actions/workflows/ci.yml/badge.svg)](https://github.com/SairajJadhav18/irs-trade-lifecycle/actions/workflows/ci.yml)

**Live demo:** _Netlify link coming soon_ (screenshots below). Short on time? Press **▶ 60s tour** in the demo, or open the link with `?tour` added, for a 60-second guided walk through every feature. New to swaps? Open **Learn the story** (`#/learn`) for a 10-minute lesson that explains the whole project from scratch, simple enough for a student, with a switch to a detailed professional version.

A business-analysis portfolio project that follows a fixed-for-floating interest rate swap (IRS) from **execution → booking → confirmation → rate resets → settlement → maturity**, including breaks, cancellations, failed payments and early termination.

It pairs the documents a business analyst writes with a working PostgreSQL model that enforces the same rules, and a web demo where you can run the lifecycle yourself.

> Personal project by Sairaj Jadhav, December 2026. The firm (Harbourfront Markets), all counterparties, LEIs, accounts and rates are fictional. It is not based on any employer's systems or documents.

![Overview: typewriter headline and key metrics counting up](screenshots/00-hero-animation.gif)

![Overview](screenshots/01-overview.png)

## What's inside

| Deliverable | Where |
|---|---|
| **BRD / FRD** (about 8 pages): background, scope, objectives, stakeholders and RACI, 7 business requirements, 16 functional requirements, 10 user stories with Given/When/Then acceptance criteria, business rules, FpML data mapping, NFRs, risks, traceability matrix, glossary | [docs/BRD.md](docs/BRD.md) |
| **Process flows**: end-to-end flow by team, trade status state model, confirmation break sequence, end-of-day batch | [docs/process-flows.md](docs/process-flows.md) |
| **Data model**: ER diagram, data dictionary, database functions | [docs/data-model.md](docs/data-model.md) |
| **PostgreSQL schema and lifecycle engine**: 16 tables, state machine, role checks, triggers that block direct status changes and keep the audit trail append-only, schedule generation, end-of-day batch | [db/schema.sql](db/schema.sql) |
| **Sample data**: 12 trades in every status, 2021–2026 history with ~70 settlements and 200 audit events | [db/seed.sql](db/seed.sql) |
| **11 business queries**: blotter, confirmation ageing (T+1), audit trail, settlement ladder, exposure by tenor, settlement exceptions, maturities, cash-flow schedule, realised coupon cash, STP rate, data-quality rules | [db/queries.sql](db/queries.sql) |
| **UAT package**: plan (scope, approach, roles, entry/exit criteria, severity scale, sign-off), 20 scenarios traced to user stories, **two execution cycles** (cycle 1: 15/20 passed, 5 defects; cycle 2 after fixes: 20/20) and a defect log with root causes, fixes and retests | [docs/UAT-plan.md](docs/UAT-plan.md), [docs/UAT-scenarios-and-results.md](docs/UAT-scenarios-and-results.md), [docs/UAT-defect-log.md](docs/UAT-defect-log.md) |
| **67 automated tests**: 20 unit tests on the database, the 20 UAT scenarios kept as a regression suite, 11 tests for the risk heatmap, UAT dashboard and tour, and 16 for the Learn the story page: every fact checked against the BRD, schema, seed and UAT results, and the student version checked for short sentences and no jargon codes | [tests/](tests/), [uat/](uat/) |
| **Web demo** (TypeScript + Vite; PostgreSQL runs in the browser via PGlite/WebAssembly) | [web/](web/) |
| **3D cash-flow landscape** (three.js): every monthly net payment of every swap, receive vs pay, settled vs projected, with today's date marked; hover for details, click a bar to open the trade; data table alternative | [web/src/landscape.ts](web/src/landscape.ts) |
| **Overview motion**: typewriter headline, key metrics that count up as they scroll into view (table and function counts read live from the database, UAT result from the cycle 2 run), and a fade-in on page changes; all of it turns off under the system's reduce-motion setting | [web/src/motion.ts](web/src/motion.ts) |
| **Risk heatmap**: net PV01 of the open book by currency and remaining tenor, computed live from the database; buckets over a 25,000-per-bp limit pulse, click one to drill down to its trades | [web/src/risk.ts](web/src/risk.ts), [web/src/heatmap.ts](web/src/heatmap.ts) |
| **UAT dashboard**: pass/fail rings that fill in, and a before/after slider comparing cycle 1 (15/20) with cycle 2 (20/20) scenario by scenario, read from `uat/results` and the defect log | [web/src/uatdash.ts](web/src/uatdash.ts) |
| **Learn the story**: the project told as a lesson for a beginner, with a **Student / Professional** switch (Student uses everyday analogies and short sentences; Professional adds requirement IDs, database controls and audit entries). Each chapter opens with a one-line "in plain words" summary. Six chapters: what a swap is (with IRS-0004's real quarterly payments from the database, animated, plus a SOFR slider), who is involved, each lifecycle step linked to its demo action, requirement, database control and audit entry, how one problem becomes requirements and tests, the UAT result 15/20 to 20/20, and what it shows about a BA. Glossary definitions on hover or focus, a checkpoint question per chapter, a progress bar and chapter navigation; scroll animations turn off under reduce-motion | [web/src/story.ts](web/src/story.ts) |
| **Recruiter tour**: a 60-second auto-play that visits and spotlights each feature with a caption; play/pause, skip and exit (Space, → and Esc work too) | [web/src/tour.ts](web/src/tour.ts) |
| **Light and dark theme**: glass-style UI, follows the system setting until you choose, remembers the choice, cross-fades when switching, subtle parallax on the overview banner; every animation respects the reduce-motion setting | [web/src/theme.ts](web/src/theme.ts) |
| **Guide pop-up**: after each action it explains in business terms what happened and what to do next; when the database refuses something it explains the control (e.g. segregation of duties) | [web/src/guide.ts](web/src/guide.ts) |
| **CI**: loads the SQL into PostgreSQL 16, runs tests and type checks, builds the demo | [.github/workflows/ci.yml](.github/workflows/ci.yml) |

## UAT in brief

I wrote the scenarios from the acceptance criteria before testing, then executed them on the build I had delivered. Cycle 1 failed 5 of 20, and the failures were real defects: the worst (DEF-04, High) was that a payment kept the settlement instruction it was built with, so a client's SSI change made just before the value date was ignored and cash would go to a closed account. After the fixes, cycle 2 re-ran all 20 scenarios: 20 passed. One holiday-calendar item was deferred, with a workaround. The scenarios now run in CI on every change.

| Cycle | Build | Passed | Defects |
|---|---|---|---|
| 1 | `4bf5879` | 15 / 20 | DEF-01 to DEF-05 opened (1 High, 2 Medium, 2 Low), DEF-06 deferred |
| 2 | `129f4b8` | 20 / 20 | DEF-01 to DEF-05 closed |

## The lifecycle

```mermaid
stateDiagram-v2
  [*] --> EXECUTED: EXECUTION
  EXECUTED --> BOOKED: BOOK
  BOOKED --> PENDING_CONFIRMATION: SEND_CONFIRMATION
  PENDING_CONFIRMATION --> CONFIRMED: MATCHED
  PENDING_CONFIRMATION --> DISPUTED: DISPUTED
  DISPUTED --> PENDING_CONFIRMATION: AMEND + re-send
  CONFIRMED --> LIVE: ACTIVATE
  LIVE --> MATURED: MATURITY
  LIVE --> TERMINATED: EARLY_TERMINATION
  EXECUTED --> CANCELLED: CANCEL
  BOOKED --> CANCELLED: CANCEL
  PENDING_CONFIRMATION --> CANCELLED: CANCEL
```

Every status change goes through `apply_lifecycle_event()`, which checks the event is allowed from the current status and that the user's role owns it (for example only Middle Office can `BOOK`), then writes an immutable audit record.

## Try it in the demo

1. **Resolve a confirmation break.** Open IRS-0007 (client says 3.125%, we booked 3.150%). As Middle Office, amend the rate, re-send and record the match.
2. **See the controls.** Switch to a trader and try to book IRS-0008: the database refuses.
3. **Hit a validation.** Capture a trade with BLUEHERON: rejected, no ISDA Master Agreement.
4. **Repair a failed payment.** IRS-0003's November payment failed because the client's SSI had expired. As Operations, re-instruct it, then run end of day.
5. **Move time forward.** Run end of day twice: IRS-0010 goes live and IRS-0011 matures.

## Screenshots

**Learn the story**: the whole project explained as a lesson, in Student mode by default.

![Learn the story: IRS-0004's quarterly payments animated, fixed vs floating, with the net amount](screenshots/20-learn-story.png)

| | |
|---|---|
| ![Lifecycle step](screenshots/21-learn-lifecycle.png) A lifecycle step in Student mode, with a "Try it" link to the demo | ![Checkpoint](screenshots/22-learn-checkpoint.png) Glossary on hover, the netting explained, and a chapter checkpoint |
| ![Professional](screenshots/23-learn-professional.png) Professional mode: the same step with its requirement, database control and audit entry | |

![3D cash-flow landscape](screenshots/13-3d-landscape.png)

| | |
|---|---|
| ![Risk heatmap](screenshots/16-risk-heatmap.png) Risk heatmap: PV01 by currency and tenor, drill-down to trades | ![UAT dashboard](screenshots/17-uat-dashboard.png) UAT dashboard: cycle 1 vs cycle 2 slider |
| ![Dark theme](screenshots/18-dark-theme.png) Dark theme with glass-style cards | ![Recruiter tour](screenshots/19-recruiter-tour.png) 60-second recruiter tour, paused on the heatmap |


| | |
|---|---|
| ![Blotter](screenshots/02-blotter.png) Trade blotter with exceptions | ![Trade](screenshots/03-trade-detail.png) Trade detail and lifecycle actions |
| ![Flow](screenshots/04-process-flow.png) Process flows | ![BRD](screenshots/05-brd.png) BRD / FRD |
| ![Model](screenshots/06-data-model.png) Data model | ![SQL](screenshots/07-sql-workbench.png) SQL workbench |
| ![Capture](screenshots/08-capture-trade.png) Trade capture | ![Rejected](screenshots/09-role-rejected.png) Role check rejected by the database |
| ![UAT plan](screenshots/10-uat-plan.png) UAT plan | ![UAT results](screenshots/11-uat-results.png) UAT scenarios and results by cycle |
| ![Defects](screenshots/12-defect-log.png) Defect log | ![Guide](screenshots/14-guide.png) Guide pop-up after sending a confirmation |
| ![Refusal](screenshots/15-guide-refusal.png) Guide explaining a refused action | |

## Run it locally

```bash
npm install
npm test          # 67 tests against an in-memory PostgreSQL (PGlite)
npm run uat -- 3  # execute the UAT scenarios as a new cycle; writes uat/results/cycle-3.json
npm run dev       # demo at http://localhost:5173
```

Or load the SQL into your own PostgreSQL 15+:

```bash
createdb irs
psql -d irs -f db/schema.sql -f db/seed.sql
psql -d irs -f db/queries.sql
```

## Deploying

- **Netlify**: `netlify.toml` is included. In Netlify choose *Add new site → Import an existing project*, pick this repository, and it builds with `npm test && npm run build` and publishes `dist/`.

## Simplifications (documented in the BRD)

Weekend-only calendars; floating rates set from one fixing at period start (real SOFR/CORRA swaps compound daily in arrears); illustrative index fixings, not published data; no valuation, collateral, clearing or regulatory reporting.

## Sources

Public educational material from ISDA (isda.org), FpML (fpml.org), BIS OTC derivatives statistics, CPMI-IOSCO UTI guidance, the New York Fed (SOFR) and the Bank of Canada (CORRA). See section 17 of the BRD.
