# UAT test scenarios and results

Personal portfolio project, December 2026. Executed against the fictional sample data (business date 15-Dec-2026).
Plan: [UAT-plan.md](UAT-plan.md) · Defects: [UAT-defect-log.md](UAT-defect-log.md)

| Cycle | Build | Executed | Passed | Failed |
|---|---|---|---|---|
| 1 | `4bf5879` | 2026-12-16 | 15 / 20 | 5 |
| 2 (retest + full regression) | `129f4b8` | 2026-12-16 | 20 / 20 | 0 |

## Summary

| ID | Scenario | Story | Cycle 1 | Defect | Cycle 2 |
|---|---|---|---|---|---|
| UAT-01 | Capture a valid USD pay-fixed swap | US-01 | PASS |  | PASS |
| UAT-02 | Capture a CAD receive-fixed swap with mirrored legs | US-01 | PASS |  | PASS |
| UAT-03 | Reject a counterparty with no ISDA Master Agreement | US-02 | PASS |  | PASS |
| UAT-04 | Reject a currency with no valid SSI | US-02 | PASS |  | PASS |
| UAT-05 | Reject a fixed rate outside tolerance | US-02 | PASS |  | PASS |
| UAT-06 | Reject inconsistent dates and a zero notional with a clear message | US-01 | FAIL | DEF-02 | PASS |
| UAT-07 | Reject a trade date that is not a business day | US-01 | FAIL | DEF-01 | PASS |
| UAT-08 | Reject a duplicate UTI with a clear message | US-01 | FAIL | DEF-03 | PASS |
| UAT-09 | Only Middle Office can book an executed trade | US-03 | PASS |  | PASS |
| UAT-10 | Send a confirmation | US-04 | PASS |  | PASS |
| UAT-11 | Record a counterparty match | US-04 | PASS |  | PASS |
| UAT-12 | Resolve a fixed-rate break: amend, re-send, match | US-05 | PASS |  | PASS |
| UAT-13 | Cancel only before confirmation | US-09 | PASS |  | PASS |
| UAT-14 | Confirmation ageing flags T+1 breaches | US-06 | PASS |  | PASS |
| UAT-15 | End of day activates a forward-starting trade and is safe to re-run | US-07 | PASS |  | PASS |
| UAT-16 | Repair a payment that failed for lack of an SSI | US-08 | PASS |  | PASS |
| UAT-17 | Use the SSI in force on the value date, even if it changed after the payment was built | US-08 | FAIL | DEF-04 | PASS |
| UAT-18 | Early termination cancels future flows and books the unwind fee | US-09 | FAIL | DEF-05 | PASS |
| UAT-19 | A trade matures after its final payment | US-07 | PASS |  | PASS |
| UAT-20 | Audit trail cannot be bypassed or edited | US-10 | PASS |  | PASS |

## Scenario detail

### UAT-01 Capture a valid USD pay-fixed swap

| | |
|---|---|
| **User story / requirement** | US-01 · FR-01, FR-02, FR-03 |
| **Tester role** | Trader |
| **Preconditions** | NORTHBRIDGE has an ISDA and a USD SSI. |
| **Steps** | 1. As trader A. Lee, capture IRS-T01: pay fixed 3.50% vs USD-SOFR, USD 10m, 17-Dec-2026 to 17-Dec-2031. |
| **Expected result** | Trade saved as EXECUTED v1 with a UTI, one FIXED leg paid by us, one FLOAT leg paid by NORTHBRIDGE, a full schedule and an EXECUTION audit event. |
| **Cycle 1 actual** | **PASS**: EXECUTED v1, UTI DEMO00HARBOURFRNT001IRST01, fixed payer HARBOURFRONT, float payer NORTHBRIDGE, 30 cash flows, events: EXECUTION. |
| **Cycle 2 actual** | **PASS**: EXECUTED v1, UTI DEMO00HARBOURFRNT001IRST01, fixed payer HARBOURFRONT, float payer NORTHBRIDGE, 30 cash flows, events: EXECUTION. |

### UAT-02 Capture a CAD receive-fixed swap with mirrored legs

| | |
|---|---|
| **User story / requirement** | US-01 · FR-02, FR-10 |
| **Tester role** | Trader |
| **Preconditions** | MAPLERIDGE has an ISDA and a CAD SSI. |
| **Steps** | 1. Capture IRS-T02: receive fixed 2.95% vs CAD-CORRA, CAD 20m, 5 years.<br/>2. Open the cash-flow schedule. |
| **Expected result** | Counterparty pays the FIXED leg and we pay the FLOAT leg; 10 semi-annual fixed and 20 quarterly float periods with no gaps; payment dates on weekdays. |
| **Cycle 1 actual** | **PASS**: Fixed leg payer MAPLERIDGE; 10 fixed and 20 float periods; 0 weekend payment dates. |
| **Cycle 2 actual** | **PASS**: Fixed leg payer MAPLERIDGE; 10 fixed and 20 float periods; 0 weekend payment dates. |

### UAT-03 Reject a counterparty with no ISDA Master Agreement

| | |
|---|---|
| **User story / requirement** | US-02 · FR-04 |
| **Tester role** | Trader |
| **Preconditions** | BLUEHERON has no ISDA on file. |
| **Steps** | 1. Capture a CAD swap with BLUEHERON. |
| **Expected result** | Booking refused with "No ISDA Master Agreement on file"; no trade saved. |
| **Cycle 1 actual** | **PASS**: Refused: "No ISDA Master Agreement on file for BLUEHERON". Trades saved: 0. |
| **Cycle 2 actual** | **PASS**: Refused: "No ISDA Master Agreement on file for BLUEHERON". Trades saved: 0. |

### UAT-04 Reject a currency with no valid SSI

| | |
|---|---|
| **User story / requirement** | US-02 · FR-05 |
| **Tester role** | Trader |
| **Preconditions** | CEDARPOINT has a USD SSI only. |
| **Steps** | 1. Capture a CAD swap with CEDARPOINT. |
| **Expected result** | Booking refused with "No valid SSI". |
| **Cycle 1 actual** | **PASS**: Refused: "No valid SSI for CEDARPOINT in CAD". |
| **Cycle 2 actual** | **PASS**: Refused: "No valid SSI for CEDARPOINT in CAD". |

### UAT-05 Reject a fixed rate outside tolerance

| | |
|---|---|
| **User story / requirement** | US-02 · FR-06 |
| **Tester role** | Trader |
| **Preconditions** | Tolerance band is -5% to 20%. |
| **Steps** | 1. Capture a USD swap with a fixed rate of 35%. |
| **Expected result** | Booking refused with a tolerance message. |
| **Cycle 1 actual** | **PASS**: Refused: "Fixed rate 0.35 outside tolerance (-5% to 20%)". |
| **Cycle 2 actual** | **PASS**: Refused: "Fixed rate 0.35 outside tolerance (-5% to 20%)". |

### UAT-06 Reject inconsistent dates and a zero notional with a clear message

| | |
|---|---|
| **User story / requirement** | US-01 · FR-01 |
| **Tester role** | Trader |
| **Preconditions** | None. |
| **Steps** | 1. Capture a swap whose maturity (01-Dec-2026) is before its effective date (17-Dec-2026).<br/>2. Capture a swap with notional 0. |
| **Expected result** | Both refused with a business message naming the field (not a technical database error). |
| **Cycle 1 actual** | **FAIL**: Dates: "new row for relation "trade" violates check constraint "trade_check2"". Notional: "new row for relation "trade" violates check constraint "trade_notional_check"". |
| **Cycle 2 actual** | **PASS**: Dates: "Maturity date 2026-12-01 must be after effective date 2026-12-17". Notional: "Notional must be greater than zero (got 0)". |

### UAT-07 Reject a trade date that is not a business day

| | |
|---|---|
| **User story / requirement** | US-01 · FR-01 / BRL-04 |
| **Tester role** | Trader |
| **Preconditions** | 12-Dec-2026 is a Saturday. |
| **Steps** | 1. Capture a swap with trade date 12-Dec-2026 and effective date 14-Dec-2026. |
| **Expected result** | Booking refused: trade date must be a business day. |
| **Cycle 1 actual** | **FAIL**: Trade was saved with a Saturday trade date. |
| **Cycle 2 actual** | **PASS**: Refused: "Trade date 2026-12-12 is not a business day". |

### UAT-08 Reject a duplicate UTI with a clear message

| | |
|---|---|
| **User story / requirement** | US-01 · FR-03 |
| **Tester role** | Trader |
| **Preconditions** | IRS-0007 exists (UTI ends IRS0007). |
| **Steps** | 1. Capture a trade with reference IRS0007 (no hyphen). |
| **Expected result** | Booking refused with a message that the UTI already exists. |
| **Cycle 1 actual** | **FAIL**: Refused: "duplicate key value violates unique constraint "trade_uti_key"". |
| **Cycle 2 actual** | **PASS**: Refused: "UTI DEMO00HARBOURFRNT001IRS0007 already exists (trade IRS-0007); choose a different trade reference". |

### UAT-09 Only Middle Office can book an executed trade

| | |
|---|---|
| **User story / requirement** | US-03 · FR-07 |
| **Tester role** | Trader, Middle Office |
| **Preconditions** | IRS-0008 is EXECUTED. |
| **Steps** | 1. As trader A. Lee, apply BOOK to IRS-0008.<br/>2. As J. Chen (Middle Office), apply BOOK. |
| **Expected result** | Trader is refused (role); Middle Office succeeds and status becomes BOOKED with an EXECUTED → BOOKED audit event. |
| **Cycle 1 actual** | **PASS**: Trader: refused ("Role TRADER may not perform BOOK (requires MIDDLE_OFFICE)"). Middle Office: allowed. Status BOOKED; last event EXECUTED → BOOKED. |
| **Cycle 2 actual** | **PASS**: Trader: refused ("Role TRADER may not perform BOOK (requires MIDDLE_OFFICE)"). Middle Office: allowed. Status BOOKED; last event EXECUTED → BOOKED. |

### UAT-10 Send a confirmation

| | |
|---|---|
| **User story / requirement** | US-04 · FR-08 |
| **Tester role** | Middle Office |
| **Preconditions** | IRS-0012 is BOOKED. |
| **Steps** | 1. Apply SEND_CONFIRMATION to IRS-0012. |
| **Expected result** | Trade PENDING_CONFIRMATION; confirmation record SENT for version 1 with FpML message ID FPML-IRS-0012-V1. |
| **Cycle 1 actual** | **PASS**: Trade PENDING_CONFIRMATION; confirmation SENT v1 FPML-IRS-0012-V1. |
| **Cycle 2 actual** | **PASS**: Trade PENDING_CONFIRMATION; confirmation SENT v1 FPML-IRS-0012-V1. |

### UAT-11 Record a counterparty match

| | |
|---|---|
| **User story / requirement** | US-04 · FR-08 |
| **Tester role** | Middle Office |
| **Preconditions** | IRS-0006 is PENDING_CONFIRMATION. |
| **Steps** | 1. Apply CONFIRMATION_MATCHED to IRS-0006. |
| **Expected result** | Trade CONFIRMED; confirmation MATCHED with a response time. |
| **Cycle 1 actual** | **PASS**: Trade CONFIRMED; confirmation MATCHED, response time recorded: true. |
| **Cycle 2 actual** | **PASS**: Trade CONFIRMED; confirmation MATCHED, response time recorded: true. |

### UAT-12 Resolve a fixed-rate break: amend, re-send, match

| | |
|---|---|
| **User story / requirement** | US-05 · FR-08, FR-15 |
| **Tester role** | Middle Office |
| **Preconditions** | IRS-0007 is DISPUTED (client 3.125%, booked 3.150%). |
| **Steps** | 1. Amend the fixed rate to 3.125%.<br/>2. Send the confirmation again.<br/>3. Record the match. |
| **Expected result** | Version 2; all fixed cash flows at 3.125%; first confirmation SUPERSEDED, second MATCHED for v2; trade CONFIRMED; audit shows old and new rate. |
| **Cycle 1 actual** | **PASS**: CONFIRMED v2; fixed rates 0.031250; confirmations: SUPERSEDED v1, MATCHED v2; amend 0.031500 → 0.03125. |
| **Cycle 2 actual** | **PASS**: CONFIRMED v2; fixed rates 0.031250; confirmations: SUPERSEDED v1, MATCHED v2; amend 0.031500 → 0.03125. |

### UAT-13 Cancel only before confirmation

| | |
|---|---|
| **User story / requirement** | US-09 · FR-07 / BRL-02 |
| **Tester role** | Trader |
| **Preconditions** | IRS-0012 is BOOKED; IRS-0010 is CONFIRMED. |
| **Steps** | 1. Cancel IRS-0012.<br/>2. Try to cancel IRS-0010. |
| **Expected result** | IRS-0012 CANCELLED with all cash flows cancelled; IRS-0010 refused (not allowed when CONFIRMED). |
| **Cycle 1 actual** | **PASS**: IRS-0012: CANCELLED, 0 open cash flows. IRS-0010: refused ("Event CANCEL is not allowed when trade is CONFIRMED"). |
| **Cycle 2 actual** | **PASS**: IRS-0012: CANCELLED, 0 open cash flows. IRS-0010: refused ("Event CANCEL is not allowed when trade is CONFIRMED"). |

### UAT-14 Confirmation ageing flags T+1 breaches

| | |
|---|---|
| **User story / requirement** | US-06 · FR-09 |
| **Tester role** | Middle Office manager |
| **Preconditions** | Business date 15-Dec-2026. |
| **Steps** | 1. Run query Q2 (unconfirmed trades and ageing). |
| **Expected result** | IRS-0006 (traded 11-Dec) shows 2 business days and BREACH; IRS-0007 shows 3 and BREACH with the break detail; trades from today show OK. |
| **Cycle 1 actual** | **PASS**: IRS-0007 3d BREACH; IRS-0006 2d BREACH; IRS-0008 0d OK; IRS-0012 0d OK |
| **Cycle 2 actual** | **PASS**: IRS-0007 3d BREACH; IRS-0006 2d BREACH; IRS-0008 0d OK; IRS-0012 0d OK |

### UAT-15 End of day activates a forward-starting trade and is safe to re-run

| | |
|---|---|
| **User story / requirement** | US-07 · FR-11 |
| **Tester role** | Operations |
| **Preconditions** | IRS-0010 is CONFIRMED with effective date 17-Dec-2026. |
| **Steps** | 1. Run end of day for 16-Dec and 17-Dec (roll date twice).<br/>2. Run end of day for 17-Dec again. |
| **Expected result** | IRS-0010 LIVE on 17-Dec with its first floating rate fixed; second run creates no new settlements or events. |
| **Cycle 1 actual** | **PASS**: IRS-0010 LIVE, first float period FIXED. Settlements 72 → 72, events 197 → 197. |
| **Cycle 2 actual** | **PASS**: IRS-0010 LIVE, first float period FIXED. Settlements 73 → 73, events 197 → 197. |

### UAT-16 Repair a payment that failed for lack of an SSI

| | |
|---|---|
| **User story / requirement** | US-08 · FR-13 |
| **Tester role** | Operations |
| **Preconditions** | IRS-0003 05-Nov-2026 payment is FAILED (SSI gap). |
| **Steps** | 1. Check the settlement exceptions report (Q6).<br/>2. As R. Diaz, re-instruct the payment.<br/>3. Run end of day. |
| **Expected result** | Q6 lists the failure; after re-instruction it is PENDING with the new SSI and a SETTLEMENT_REPAIR event; after end of day it is SETTLED. |
| **Cycle 1 actual** | **PASS**: Q6 rows: 1 (IRS-0003). After repair: PENDING via GL-CAD-990011. After EOD: SETTLED. |
| **Cycle 2 actual** | **PASS**: Q6 rows: 1 (IRS-0003). After repair: PENDING via GL-CAD-990011. After EOD: SETTLED. |

### UAT-17 Use the SSI in force on the value date, even if it changed after the payment was built

| | |
|---|---|
| **User story / requirement** | US-08 · FR-11, BRL-09 |
| **Tester role** | Operations |
| **Preconditions** | IRS-0004 has a settlement for 18-Dec-2026 already built. ATLASFREIGHT then sends new USD SSIs effective 17-Dec-2026. |
| **Steps** | 1. Reference data closes the old ATLASFREIGHT USD SSI on 16-Dec and adds a new one from 17-Dec.<br/>2. Run end of day to 18-Dec. |
| **Expected result** | The 18-Dec payment settles to the new account AF-USD-NEW-777. |
| **Cycle 1 actual** | **FAIL**: Settlement SETTLED via AF-USD-551234. |
| **Cycle 2 actual** | **PASS**: Settlement SETTLED via AF-USD-NEW-777. |

### UAT-18 Early termination cancels future flows and books the unwind fee

| | |
|---|---|
| **User story / requirement** | US-09 · FR-07, FR-11 |
| **Tester role** | Trader, Operations |
| **Preconditions** | IRS-0002 is LIVE. |
| **Steps** | 1. As trader M. Singh, apply EARLY_TERMINATION to IRS-0002 with an unwind fee of 250,000 we pay. |
| **Expected result** | Trade TERMINATED; no open cash flows after today; a settlement of -250,000 USD for the fee exists for Operations to pay. |
| **Cycle 1 actual** | **FAIL**: TERMINATED; 0 open future cash flows; fee settlement: none. |
| **Cycle 2 actual** | **PASS**: TERMINATED; 0 open future cash flows; fee settlement: -250000.00 PENDING. |

### UAT-19 A trade matures after its final payment

| | |
|---|---|
| **User story / requirement** | US-07 · FR-11 |
| **Tester role** | Operations |
| **Preconditions** | IRS-0011 matures 17-Dec-2026; final payment INSTRUCTED. |
| **Steps** | 1. Run end of day to 17-Dec-2026.<br/>2. Run the data-quality checks (Q11). |
| **Expected result** | Final payment SETTLED, IRS-0011 MATURED with a MATURITY event, every data-quality rule returns 0. |
| **Cycle 1 actual** | **PASS**: IRS-0011 MATURED; final payment SETTLED; data-quality breaks 0. |
| **Cycle 2 actual** | **PASS**: IRS-0011 MATURED; final payment SETTLED; data-quality breaks 0. |

### UAT-20 Audit trail cannot be bypassed or edited

| | |
|---|---|
| **User story / requirement** | US-10 · FR-12 |
| **Tester role** | Auditor |
| **Preconditions** | Any trade. |
| **Steps** | 1. Try UPDATE trade SET status = CONFIRMED directly.<br/>2. Try to update and delete audit events. |
| **Expected result** | All three refused; audit event count unchanged. |
| **Cycle 1 actual** | **PASS**: Direct status update refused; audit update refused; audit delete refused; events 193 → 193. |
| **Cycle 2 actual** | **PASS**: Direct status update refused; audit update refused; audit delete refused; events 193 → 193. |
