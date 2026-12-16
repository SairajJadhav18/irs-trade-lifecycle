# UAT defect log

Personal portfolio project, December 2026. Defects found by executing the UAT scenarios on my own project. Plan: [UAT-plan.md](UAT-plan.md) · Results: [UAT-scenarios-and-results.md](UAT-scenarios-and-results.md)

| ID | Title | Scenario | Requirement | Severity | Priority | Status | Found | Fixed in | Retest |
|---|---|---|---|---|---|---|---|---|---|
| DEF-01 | Trade with a Saturday trade date is accepted | UAT-07 | FR-01, BRL-04 | Medium | P2 | Closed | Cycle 1 | `129f4b8` | Pass |
| DEF-02 | Bad dates and zero notional show a technical database error | UAT-06 | FR-01 | Low | P3 | Closed | Cycle 1 | `129f4b8` | Pass |
| DEF-03 | Duplicate UTI shows a technical unique-key error | UAT-08 | FR-03 | Low | P3 | Closed | Cycle 1 | `129f4b8` | Pass |
| DEF-04 | Payment uses the SSI found when it was built, not the SSI in force on the value date | UAT-17 | FR-11, BRL-09 | **High** | P1 | Closed | Cycle 1 | `129f4b8` | Pass |
| DEF-05 | Unwind fee on early termination is not created as a settlement | UAT-18 | FR-07, FR-11 | Medium | P2 | Closed | Cycle 1 | `129f4b8` | Pass |
| DEF-06 | Ageing and date rolling ignore public holidays | UAT-14 (observation) | BRD A1 | Medium | P3 | **Deferred** | Cycle 1 | n/a | n/a |

---

## DEF-04 (High): Payment uses an out-of-date SSI

- **Scenario:** UAT-17
- **Steps:** 1) Business date 15-Dec; settlement for IRS-0004 value 18-Dec is already built (built up to 5 days ahead). 2) Reference data closes ATLASFREIGHT's USD SSI `AF-USD-551234` on 16-Dec and adds `AF-USD-NEW-777` from 17-Dec. 3) Run end of day to 18-Dec.
- **Expected:** Payment settles to `AF-USD-NEW-777`, the SSI valid on the value date (BRL-09).
- **Actual:** Settled to `AF-USD-551234`, an account that had already been closed.
- **Impact:** Cash sent to a closed or wrong account: a failed payment at best, misdirected funds at worst. No warning to Operations.
- **Root cause:** `run_end_of_day()` attached the SSI when the settlement was built and never checked it again.
- **Fix:** At settlement time the SSI is re-resolved for the value date (or the repair date for a re-instructed payment). If none is valid the payment is marked FAILED and appears on the exception report.
- **Retest:** Cycle 2 PASS. UAT-16 (repair flow) also re-run: PASS.

## DEF-05 (Medium): Unwind fee not settled

- **Scenario:** UAT-18
- **Steps:** Apply EARLY_TERMINATION to IRS-0002 with an unwind fee of 250,000 USD that we pay.
- **Expected:** A settlement of -250,000 USD exists for Operations.
- **Actual:** Fee recorded only in the audit event details; no settlement.
- **Impact:** Operations would have to read audit details to know a fee is due; risk of missing the payment.
- **Fix:** Early termination with a fee creates a `FEE` settlement, value date T+2 business days, with the counterparty SSI. End of day settles fee payments for terminated trades. Reports that reconcile coupons to cash flows (Q4, Q9, DQ4) now filter on `settlement_type = 'COUPON'`.
- **Retest:** Cycle 2 PASS; data-quality checks 0 breaks.

## DEF-01 (Medium): Non-business trade date accepted

- **Scenario:** UAT-07. Trade date 12-Dec-2026 (Saturday) was saved.
- **Impact:** Wrong ageing, reporting and effective-date calculations.
- **Fix:** `book_irs_trade()` rejects a trade date or effective date that is not a business day: "Trade date 2026-12-12 is not a business day".
- **Retest:** Cycle 2 PASS.

## DEF-02 (Low): Technical error text for invalid dates and notional

- **Scenario:** UAT-06. Users saw `new row for relation "trade" violates check constraint "trade_check2"`.
- **Fix:** Explicit checks with business messages, e.g. "Maturity date 2026-12-01 must be after effective date 2026-12-17" and "Notional must be greater than zero". Database constraints remain as a second line of defence.
- **Retest:** Cycle 2 PASS.

## DEF-03 (Low): Technical error text for a duplicate UTI

- **Scenario:** UAT-08. Reference `IRS0007` produces the same UTI as `IRS-0007`; users saw `duplicate key value violates unique constraint "trade_uti_key"`.
- **Fix:** Booking checks the UTI first: "UTI DEMO00HARBOURFRNT001IRS0007 already exists (trade IRS-0007); choose a different trade reference".
- **Retest:** Cycle 2 PASS.

## DEF-06 (Deferred): Public holidays ignored

- **Observed in:** UAT-14. Ageing counts business days as weekdays only; payment dates roll over weekends only.
- **Decision:** Deferred. Holiday calendars are out of scope (BRD assumption A1) and need a reference-data source per currency (New York, Toronto).
- **Workaround:** Middle Office reviews the ageing report manually in weeks with a public holiday.
