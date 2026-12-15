# Business & Functional Requirements: Vanilla IRS Trade Capture, Confirmation and Lifecycle

| | |
|---|---|
| **Document** | BRD / FRD, combined |
| **Product** | Vanilla fixed-for-floating interest rate swap (IRS), single currency |
| **Version** | 1.0 |
| **Date** | 15 December 2026 |
| **Author** | Sairaj Jadhav |
| **Status** | Personal portfolio project. The firm, counterparties and data are fictional. Not based on any employer's systems or documents. |

---

## 1. Purpose

This document defines the business and functional requirements for a small trade-capture, confirmation and lifecycle-management capability for vanilla interest rate swaps. It is written for a fictional sell-side firm, *Harbourfront Markets Ltd.*, and is used to:

1. Agree **what** the business needs (business requirements, section 6).
2. Specify **how the system must behave** (functional requirements, user stories and acceptance criteria, sections 7–9).
3. Define the **data** that has to be captured and how it maps to the industry FpML standard (section 11).
4. Give developers and testers a **traceable** set of requirements (section 15). Each requirement is implemented in the PostgreSQL model in [`db/schema.sql`](../db/schema.sql) and checked by the automated tests in [`tests/`](../tests).

## 2. Business background

### 2.1 What a vanilla interest rate swap is

An interest rate swap is an over-the-counter (OTC) derivative in which two parties agree to exchange interest payments on a **notional** amount for a fixed period. In the *vanilla* version:

- One party pays a **fixed rate** (for example 3.40% a year) on the notional.
- The other pays a **floating rate** linked to a benchmark index (here USD **SOFR** or CAD **CORRA**), plus an optional spread.
- The notional itself is **never exchanged**. Only the interest amounts are paid, and on dates when both legs pay they are usually **netted** into one payment.

Firms use swaps to hedge interest-rate risk. A corporate borrower with a floating-rate loan can pay fixed on a swap to lock in its cost. A pension fund or insurer with long-dated liabilities can receive fixed to match them. Dealers make markets in swaps and hedge the resulting risk.

Since the end of LIBOR (June 2023) and CDOR (June 2024), new USD and CAD swaps reference overnight risk-free rates such as SOFR and CORRA. This is why the model uses those two indices.

### 2.2 The trade lifecycle

A swap lives for years after it is traded. Every stage involves a different team, and an error at any stage creates financial, legal or regulatory risk.

| Stage | What happens | Owner |
|---|---|---|
| **Execution** | Trader agrees economic terms with the client or another dealer. | Front Office (trader) |
| **Capture / booking** | Trade entered into the booking system and validated (counterparty, legal agreement, settlement instructions, rate limits). | Middle Office |
| **Confirmation** | Terms sent to the counterparty (electronically, as FpML, or on paper) and matched. A mismatch is a *break* that must be investigated and resolved. | Middle Office |
| **Activation** | On the effective date the swap starts accruing interest. | System |
| **Rate resets** | For each floating period, the index rate is fixed and the coupon is calculated. | System |
| **Settlement** | On each payment date the two legs are netted and the net amount is paid or received using the counterparty's standing settlement instructions (SSI). | Operations |
| **Maturity / termination** | The swap ends at its maturity date, or earlier if both parties agree to unwind it. | System / Trader |

### 2.3 Current-state problems (fictional case)

Harbourfront's rates desk is growing and still tracks parts of the post-trade process in spreadsheets. The following issues are assumed for this case study:

- **P1.** Trade status is updated by hand, so nobody can prove who changed what and when.
- **P2.** Unconfirmed trades are found late. Confirmation backlogs are a recognised source of legal and operational risk in OTC markets.
- **P3.** Confirmation breaks (for example a fixed rate of 3.150% versus the client's 3.125%) are emailed around with no record of the resolution.
- **P4.** Payments fail because counterparty SSIs expire or change without anyone noticing.
- **P5.** There is no single view of upcoming cash flows, maturities and exposures by counterparty.

## 3. Scope

### 3.1 In scope

- Single-currency, fixed-for-floating IRS with a constant notional, in USD or CAD (EUR and GBP allowed as reference data).
- Lifecycle events: execution, booking, amendment, confirmation (send, match, dispute), activation, floating-rate reset, settlement, settlement repair, early termination, maturity and cancellation.
- Generation of fixed and floating cash-flow schedules.
- Net settlement per payment date using SSIs.
- Operational reporting: blotter, confirmation ageing, settlement ladder, exceptions, exposures and data-quality checks.
- An immutable audit trail of every lifecycle event.

### 3.2 Out of scope

- Pricing, valuation (mark-to-market), risk sensitivities (DV01) and P&L attribution.
- Collateral and margin calls under a Credit Support Annex (the model only records whether a CSA exists).
- Central clearing workflows (the field exists, but clearing-house messaging is not modelled).
- Regulatory trade reporting to a trade repository. Required fields such as the UTI are captured so that reporting could be added later.
- Holiday calendars (weekends only), compounding-in-arrears of overnight rates, amortising notionals, cross-currency and basis swaps.

## 4. Business objectives and success measures

| ID | Objective | Measure | Target |
|---|---|---|---|
| OBJ-1 | Every trade is confirmed on time | Share of trades confirmed by T+1 business day | ≥ 95% |
| OBJ-2 | Confirmations match first time | Straight-through processing (STP) rate: first confirmation matched electronically | ≥ 80% |
| OBJ-3 | Full auditability | Status changes without an audit record | 0 |
| OBJ-4 | Fewer payment failures | Failed settlements caused by SSI problems, per month | 0, and every failure visible on the day it occurs |
| OBJ-5 | One version of the truth | Users who can see blotter, cash ladder and exceptions in one place | Front Office, Middle Office, Operations, Risk |

## 5. Stakeholders

| Role | Interest | RACI for this change |
|---|---|---|
| Rates traders (Front Office) | Fast capture, see the status of their trades | Consulted |
| Middle Office (trade support) | Booking validation, confirmations, break resolution | Responsible |
| Operations (settlements) | Correct payments on time, SSI management | Responsible |
| Market / Credit Risk | Exposure by counterparty and tenor | Informed |
| Compliance / Audit | Evidence of controls and who did what | Consulted |
| Technology | Build and support the solution | Responsible |
| Head of Derivatives Operations (sponsor) | Reduced operational risk and cost | Accountable |

## 6. Business requirements

| ID | Requirement | Addresses | Priority |
|---|---|---|---|
| BR-01 | The firm must capture each IRS once, with complete and validated economic and static data. | P1, P4 | Must |
| BR-02 | Trade status must follow a controlled lifecycle. Only permitted transitions, made by authorised roles, are allowed. | P1 | Must |
| BR-03 | Every trade must be confirmed with the counterparty, and breaks must be recorded and resolved with a full history. | P2, P3 | Must |
| BR-04 | The firm must know every cash flow of every live trade and settle the net amount on the right date with valid SSIs. | P4, P5 | Must |
| BR-05 | Every change to a trade must be auditable: who, what, when, before and after. | P1 | Must |
| BR-06 | Management must see unconfirmed trades, failed payments, upcoming maturities and exposures without manual work. | P2, P5 | Should |
| BR-07 | Data must be consistent with the industry FpML representation so that it can be exchanged with platforms and counterparties. | P3 | Should |

## 7. Functional requirements

| ID | Functional requirement | BR | Priority |
|---|---|---|---|
| FR-01 | The system shall let a trader capture an IRS with: book, counterparty, trade, effective and maturity dates, notional, currency, direction (pay or receive fixed), fixed rate, floating index, spread, payment frequencies and day-count conventions. | BR-01 | Must |
| FR-02 | The system shall create two legs (one FIXED, one FLOAT) whose payer and receiver mirror each other. | BR-01 | Must |
| FR-03 | The system shall generate a Unique Transaction Identifier (UTI) for each trade from the firm's LEI followed by the trade reference (alphanumerics only). | BR-01, BR-07 | Must |
| FR-04 | The system shall reject a trade if there is no ISDA Master Agreement on file with the counterparty. | BR-01 | Must |
| FR-05 | The system shall reject a trade if the counterparty has no SSI valid for the trade currency on the effective date. | BR-01 | Must |
| FR-06 | The system shall reject a fixed rate outside the tolerance band (−5% to 20%) and an unknown floating index. | BR-01 | Must |
| FR-07 | The system shall allow a status change only through a defined lifecycle event, only when the transition is permitted from the current status, and only by the role that owns the event. | BR-02 | Must |
| FR-08 | The system shall create a confirmation record when a confirmation is sent, update it on match or dispute, record the break field and detail, and supersede older confirmations when a new one is sent. | BR-03 | Must |
| FR-09 | The system shall report confirmation ageing in business days and flag trades past T+1. | BR-03, BR-06 | Must |
| FR-10 | The system shall generate the cash-flow schedule for both legs, apply the business-day convention and day-count fraction, and fix floating rates on reset. | BR-04 | Must |
| FR-11 | The end-of-day process shall activate trades on their effective date, apply rate resets, build netted settlements, instruct payments due within two business days, settle payments due, and mature trades. | BR-04 | Must |
| FR-12 | The system shall write an append-only audit record for every lifecycle event, including the actor, timestamp, from-status, to-status and event details. | BR-05 | Must |
| FR-13 | The system shall mark a settlement FAILED when no valid SSI exists, show it on an exception report, and let Operations repair and re-instruct it. | BR-04, BR-06 | Must |
| FR-14 | The system shall provide a trade blotter showing direction, rates, status and next payment date. | BR-06 | Should |
| FR-15 | The system shall allow amendment of the fixed rate on an unconfirmed or disputed trade, increment the trade version and regenerate the schedule. | BR-03 | Should |
| FR-16 | The system shall provide data-quality checks that return zero breaks on a healthy database. | BR-05, BR-07 | Should |

## 8. User stories and acceptance criteria

**US-01 Capture a swap** *(FR-01, FR-02, FR-03)*
As a **trader**, I want to capture a swap with its economic terms so that it is booked once and flows to Middle Office.
- *Given* a counterparty with an ISDA and a valid SSI, *when* I submit a valid IRS, *then* the trade is saved with status `EXECUTED`, version 1, a UTI, one FIXED and one FLOAT leg, and a full cash-flow schedule.
- *Given* I chose "pay fixed", *then* the firm is payer on the FIXED leg and receiver on the FLOAT leg.
- *And* an `EXECUTION` event is written to the audit trail with my user ID.

**US-02 Block trades without legal documentation** *(FR-04, FR-05)*
As a **Middle Office analyst**, I want trades without an ISDA or SSI to be stopped at capture so that we never confirm or pay on undocumented terms.
- *Given* counterparty BLUEHERON has no ISDA, *when* a trader books with them, *then* the booking fails with "No ISDA Master Agreement on file" and nothing is saved.
- *Given* CEDARPOINT has no CAD SSI, *when* a trader books a CAD trade with them, *then* the booking fails with "No valid SSI".

**US-03 Validate and book** *(FR-07)*
As a **Middle Office analyst**, I want to validate an executed trade and mark it booked so that confirmation can start.
- *Given* a trade in `EXECUTED`, *when* I apply `BOOK`, *then* the status becomes `BOOKED` and an audit event records `EXECUTED → BOOKED`.
- *Given* I am logged in as a trader, *when* I try `BOOK`, *then* it is rejected because the role does not own the event.

**US-04 Send and match a confirmation** *(FR-08)*
As a **Middle Office analyst**, I want to send a confirmation and record the counterparty's response so that the trade is legally confirmed.
- *Given* a `BOOKED` trade, *when* I send the confirmation, *then* a confirmation record is created with status `SENT`, the trade version and an FpML message ID, and the trade moves to `PENDING_CONFIRMATION`.
- *When* the counterparty affirms, *then* the confirmation becomes `MATCHED` and the trade `CONFIRMED`.

**US-05 Resolve a confirmation break** *(FR-08, FR-15)*
As a **Middle Office analyst**, I want to record a break, amend the trade and re-send so that disputes are resolved with a full history.
- *Given* a `PENDING_CONFIRMATION` trade, *when* the counterparty disputes the fixed rate, *then* the trade becomes `DISPUTED` and the confirmation `MISMATCHED` with break field `fixed_rate`.
- *When* I amend the fixed rate, *then* the trade version increases by 1, the schedule is regenerated and the old and new values are in the audit event.
- *When* I re-send, *then* the previous confirmation is `SUPERSEDED` and a new `SENT` one exists for version 2.

**US-06 See confirmation ageing** *(FR-09)*
As a **Head of Middle Office**, I want a list of unconfirmed trades with their age so that I can chase anything past T+1.
- *Given* a trade executed on 11-Dec-2026 and still unconfirmed on 15-Dec-2026, *then* it shows 2 business days outstanding and `BREACH`.

**US-07 Run end of day** *(FR-10, FR-11)*
As an **Operations analyst**, I want the end-of-day batch to fix rates, build and settle payments and mature trades so that cash is right without manual work.
- *Given* a `CONFIRMED` trade whose effective date is today, *when* end of day runs, *then* it becomes `LIVE`.
- *Given* a floating period whose fixing date has arrived, *then* its rate and amount are fixed and a `RATE_RESET` event is logged.
- *Given* a payment date where both legs are fixed, *then* one netted settlement is created, positive when the firm receives.
- *Given* the last payment has settled and the maturity date has arrived, *then* the trade becomes `MATURED`.
- *When* end of day runs twice for the same date, *then* no duplicate settlements are created.

**US-08 Handle a failed payment** *(FR-13)*
As an **Operations analyst**, I want failed payments flagged and repairable so that we pay the counterparty quickly once the SSI is fixed.
- *Given* the counterparty's SSI expired before the value date, *then* the settlement becomes `FAILED` with reason "No valid SSI on value date" and appears on the exception report.
- *When* a new SSI is on file and I re-instruct, *then* the settlement returns to `PENDING` with the new SSI and a `SETTLEMENT_REPAIR` event is logged; the next end of day settles it.

**US-09 Unwind early** *(FR-07)*
As a **trader**, I want to terminate a live swap early so that the client can exit the hedge.
- *Given* a `LIVE` trade, *when* I apply `EARLY_TERMINATION` with an unwind fee, *then* the trade becomes `TERMINATED` and all unpaid future cash flows are `CANCELLED`.

**US-10 Trust the audit trail** *(FR-12)*
As an **auditor**, I want the lifecycle history to be complete and unchangeable so that I can rely on it.
- *When* anyone tries to update the status column directly, *then* the database rejects it.
- *When* anyone tries to update or delete an audit event, *then* the database rejects it.
- *Then* for every trade the latest audit event's to-status equals the trade's status (data-quality rule DQ3).

## 9. Business rules

| ID | Rule |
|---|---|
| BRL-01 | Status transitions follow the state model in the process-flow document. Terminal statuses are `MATURED`, `TERMINATED` and `CANCELLED`. |
| BRL-02 | `CANCEL` is allowed only before confirmation. A confirmed trade can only end by `EARLY_TERMINATION` or `MATURITY`. |
| BRL-03 | Each event is owned by one role (for example `BOOK` by Middle Office, `CANCEL` by a trader). The SYSTEM user may perform any event. |
| BRL-04 | Payment dates are adjusted by Modified Following: move to the next business day unless that crosses into the next month, in which case move back. |
| BRL-05 | Fixed-leg accrual uses 30/360 or ACT/360; floating legs use ACT/360 (USD) or ACT/365F (CAD). Amount = notional × rate × year fraction, rounded to cents. |
| BRL-06 | The floating rate for a period is the latest published fixing on or before the period start, plus the spread. *(A simplification: overnight-index swaps compound daily in arrears. See section 13.)* |
| BRL-07 | On a payment date, the firm's receipts and payments for one trade are netted into a single settlement. |
| BRL-08 | A trade is confirmed late (breach) when it is still unconfirmed more than one business day after the trade date. |
| BRL-09 | A settlement can be instructed only with an SSI valid on its value date; a repaired settlement uses the SSI valid on the repair date. |

## 10. Process flows

The detailed swim-lane flow, the trade status state model and the confirmation sequence are in [process-flows.md](process-flows.md) and on the live demo site. In summary:

1. Trader executes → trade `EXECUTED`.
2. Middle Office validates → `BOOKED` → sends confirmation → `PENDING_CONFIRMATION`.
3. Counterparty matches → `CONFIRMED`; or disputes → `DISPUTED` → amend → re-send.
4. Effective date → `LIVE`; resets and settlements each period.
5. Final payment and maturity date → `MATURED`; or early unwind → `TERMINATED`.

## 11. Data requirements

### 11.1 Key entities

| Entity | Purpose |
|---|---|
| `party` | Legal entities identified by LEI (ISO 17442), including the firm itself. |
| `legal_agreement` | ISDA Master Agreement (1992 or 2002), CSA flag and governing law per counterparty. |
| `ssi` | Standing settlement instructions per counterparty and currency, with validity dates. |
| `trade` | Trade header: references, UTI, dates, notional, currency, status, version. |
| `irs_leg` | The two legs: payer, receiver, fixed rate or index and spread, frequency, day count, business-day convention. |
| `cashflow` | One row per leg per period: dates, rate, year fraction, amount, status. |
| `confirmation` | Each confirmation attempt with method, platform, FpML message ID and break details. |
| `settlement` | Netted payment per trade and value date with SSI and status. |
| `lifecycle_event` | Append-only audit trail. |
| `rate_fixing` | Benchmark index fixings (illustrative values in this project). |

A full entity-relationship diagram and data dictionary are in [data-model.md](data-model.md).

### 11.2 Mapping to FpML

FpML (Financial products Markup Language) is the XML standard used for confirming OTC derivatives. The table maps the model to FpML 5.x confirmation view elements of an interest rate swap.

| Model field | FpML element (path within `trade`) |
|---|---|
| `trade.trade_date` | `tradeHeader/tradeDate` |
| `trade.uti` | `tradeHeader/partyTradeIdentifier` (UTI issuer + `tradeId`) |
| `party.lei` | `party/partyId` with LEI scheme |
| `irs_leg` (one per leg) | `swap/swapStream` |
| `irs_leg.payer_party_id` / `receiver_party_id` | `swapStream/payerPartyReference`, `receiverPartyReference` |
| `trade.effective_date` | `swapStream/calculationPeriodDates/effectiveDate` |
| `trade.maturity_date` | `swapStream/calculationPeriodDates/terminationDate` |
| `irs_leg.pay_freq_months` | `swapStream/paymentDates/paymentFrequency` |
| `irs_leg.bdc` | `…/dateAdjustments/businessDayConvention` (e.g. `MODFOLLOWING`) |
| `trade.notional`, `trade.currency` | `calculationPeriodAmount/calculation/notionalSchedule/notionalStepSchedule/initialValue`, `currency` |
| `irs_leg.fixed_rate` | `calculation/fixedRateSchedule/initialValue` |
| `irs_leg.float_index` | `calculation/floatingRateCalculation/floatingRateIndex` |
| `irs_leg.spread_bps` | `floatingRateCalculation/spreadSchedule/initialValue` (as a decimal) |
| `irs_leg.day_count` | `calculation/dayCountFraction` (e.g. `ACT/360`, `30/360`) |
| `cashflow.fixing_date` | `swapStream/resetDates` |

## 12. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | **Integrity.** Business rules are enforced in the database (constraints, triggers, functions), not only in the user interface. |
| NFR-02 | **Auditability.** Audit records are append-only and kept for the life of the trade plus the retention period. |
| NFR-03 | **Performance.** End of day for 10,000 live trades completes within 15 minutes; blotter queries return in under 2 seconds. |
| NFR-04 | **Security.** Role-based permissions per event; no shared logins. |
| NFR-05 | **Testability.** Every Must requirement has at least one automated test, run on every change (CI). |
| NFR-06 | **Portability.** Standard PostgreSQL 15+ SQL with PL/pgSQL; no vendor extensions. |

## 13. Assumptions, constraints and dependencies

- **A1.** Weekends are the only non-business days. Production needs holiday calendars per currency (e.g. New York and Toronto).
- **A2.** Floating rates are set from a single fixing at the start of each period. Real SOFR and CORRA swaps compound the daily rate in arrears; this changes the amount but not the lifecycle.
- **A3.** Fixing values are illustrative and shaped like the 2021–2026 rate cycle; they are not published market data.
- **A4.** The firm is always one of the two parties (no third-party or give-up trades).
- **D1.** Counterparty static data (LEI, ISDA, SSIs) is maintained by a reference-data team.
- **D2.** Electronic confirmation platform and FpML messaging are simulated.

## 14. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Users bypass the workflow and edit status directly | Unauditable changes | Database trigger blocks direct status updates (FR-07, FR-12) |
| Stale SSIs cause failed payments | Late payment, claims, reputational damage | Validation at capture (FR-05), failure detection and repair (FR-13) |
| Unconfirmed trades build up | Legal and operational risk | Ageing report and T+1 breach flag (FR-09) |
| Simplified rate logic used for real payments | Wrong amounts | Documented assumption A2; compounding is a follow-up requirement |

## 15. Traceability matrix

| BR | FR | User story | Implemented in | Verified by |
|---|---|---|---|---|
| BR-01 | FR-01, 02, 03 | US-01 | `book_irs_trade()`, `irs_leg` checks | test "books a valid trade" |
| BR-01 | FR-04, 05, 06 | US-02 | `book_irs_trade()` validations | tests "rejects no ISDA", "rejects no SSI" |
| BR-02 | FR-07 | US-03, US-09 | `apply_lifecycle_event()`, `allowed_transition` | tests "illegal transition", "role check" |
| BR-03 | FR-08, 15 | US-04, US-05 | confirmation side effects, `amend_fixed_rate()` | test "break, amend, re-send, match" |
| BR-03 | FR-09 | US-06 | Query Q2 | test "ageing flags breach" |
| BR-04 | FR-10, 11 | US-07 | `generate_schedule()`, `run_end_of_day()` | tests "day count", "MODFOLLOWING", "EOD idempotent" |
| BR-04 | FR-13 | US-08 | `run_end_of_day()`, `reinstruct_settlement()`, Q6 | test "failed settlement repair" |
| BR-05 | FR-12 | US-10 | `guard_status` and `audit_append_only` triggers | tests "direct update blocked", "audit immutable" |
| BR-06 | FR-14 | — | `v_trade_blotter`, Q1, Q4, Q5, Q7 | demo site |
| BR-07 | FR-16 | US-10 | Query Q11 (DQ1–DQ7) | test "data quality all zero" |

## 16. Glossary

| Term | Meaning |
|---|---|
| BDC | Business-day convention: how a date falling on a non-business day is moved. |
| CORRA | Canadian Overnight Repo Rate Average, the CAD risk-free rate. |
| CSA | Credit Support Annex to the ISDA Master Agreement, governing collateral. |
| Day count | Convention that turns a date range into a year fraction (e.g. ACT/360). |
| FpML | Financial products Markup Language, XML standard for OTC derivatives. |
| ISDA Master Agreement | Standard legal agreement governing OTC derivatives between two parties. |
| LEI | Legal Entity Identifier, 20-character ISO 17442 code. |
| Notional | Amount on which interest is calculated; not exchanged in an IRS. |
| SOFR | Secured Overnight Financing Rate, the USD risk-free rate. |
| SSI | Standing settlement instructions: where a party wants to be paid. |
| STP | Straight-through processing: a trade flowing end to end with no manual touch. |
| UTI | Unique Transaction Identifier used in regulatory trade reporting. |

## 17. References

Public, educational sources used for background:

- ISDA, *2006 ISDA Definitions* and *ISDA Master Agreement* overviews, and ISDA educational material on OTC derivatives: <https://www.isda.org>
- FpML 5.x specifications, interest rate derivatives and confirmation view: <https://www.fpml.org>
- Bank for International Settlements, OTC derivatives statistics: <https://www.bis.org/statistics/derstats.htm>
- CPMI-IOSCO, *Technical Guidance: Harmonisation of the Unique Transaction Identifier* (2017)
- Federal Reserve Bank of New York, SOFR: <https://www.newyorkfed.org/markets/reference-rates/sofr>
- Bank of Canada, CORRA: <https://www.bankofcanada.ca/rates/interest-rates/corra/>
