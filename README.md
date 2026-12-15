# OTC Derivatives Trade Lifecycle: Vanilla Interest Rate Swap

[![CI](https://github.com/SairajJadhav18/irs-trade-lifecycle/actions/workflows/ci.yml/badge.svg)](https://github.com/SairajJadhav18/irs-trade-lifecycle/actions/workflows/ci.yml)

**Live demo:** https://sairajjadhav18.github.io/irs-trade-lifecycle/

A business-analysis portfolio project that follows a fixed-for-floating interest rate swap (IRS) from **execution → booking → confirmation → rate resets → settlement → maturity**, including breaks, cancellations, failed payments and early termination.

It pairs the documents a business analyst writes with a working PostgreSQL model that enforces the same rules, and a web demo where you can run the lifecycle yourself.

> Personal project by Sairaj Jadhav, December 2026. The firm (Harbourfront Markets), all counterparties, LEIs, accounts and rates are fictional. It is not based on any employer's systems or documents.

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
| **20 automated tests** mapped to the acceptance criteria | [tests/db.test.ts](tests/db.test.ts) |
| **Web demo** (TypeScript + Vite; PostgreSQL runs in the browser via PGlite/WebAssembly) | [web/](web/) |
| **CI**: loads the SQL into PostgreSQL 16, runs tests and type checks, builds and deploys the demo | [.github/workflows/ci.yml](.github/workflows/ci.yml) |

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

| | |
|---|---|
| ![Blotter](screenshots/02-blotter.png) Trade blotter with exceptions | ![Trade](screenshots/03-trade-detail.png) Trade detail and lifecycle actions |
| ![Flow](screenshots/04-process-flow.png) Process flows | ![BRD](screenshots/05-brd.png) BRD / FRD |
| ![Model](screenshots/06-data-model.png) Data model | ![SQL](screenshots/07-sql-workbench.png) SQL workbench |
| ![Capture](screenshots/08-capture-trade.png) Trade capture | ![Rejected](screenshots/09-role-rejected.png) Role check rejected by the database |

## Run it locally

```bash
npm install
npm test          # 20 tests against an in-memory PostgreSQL (PGlite)
npm run dev       # demo at http://localhost:5173
```

Or load the SQL into your own PostgreSQL 15+:

```bash
createdb irs
psql -d irs -f db/schema.sql -f db/seed.sql
psql -d irs -f db/queries.sql
```

## Deploying

- **GitHub Pages**: the CI workflow deploys `dist/` on every push to `main`.
- **Netlify**: `netlify.toml` is included. In Netlify choose *Add new site → Import an existing project*, pick this repository, and it builds with `npm test && npm run build` and publishes `dist/`.

## Simplifications (documented in the BRD)

Weekend-only calendars; floating rates set from one fixing at period start (real SOFR/CORRA swaps compound daily in arrears); illustrative index fixings, not published data; no valuation, collateral, clearing or regulatory reporting.

## Sources

Public educational material from ISDA (isda.org), FpML (fpml.org), BIS OTC derivatives statistics, CPMI-IOSCO UTI guidance, the New York Fed (SOFR) and the Bank of Canada (CORRA). See section 17 of the BRD.
