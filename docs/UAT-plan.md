# UAT plan: Vanilla IRS trade capture, confirmation and lifecycle

| | |
|---|---|
| **Version** | 1.0 |
| **Date** | 16 December 2026 |
| **Author / UAT lead** | Sairaj Jadhav |
| **System under test** | IRS trade lifecycle model and demo (this repository), builds `4bf5879` (cycle 1) and `129f4b8` (cycle 2) |
| **Status** | Personal portfolio project. Executed on my own project with fictional data, not UAT at a bank. |

## 1. Purpose

User acceptance testing confirms that the solution meets the business requirements in the [BRD/FRD](BRD.md) from the point of view of the people who will use it: traders, Middle Office, Operations and Audit. It answers one question for the sponsor: *can we go live?*

## 2. Scope

**In scope:** every user story US-01 to US-10 and the Must functional requirements FR-01 to FR-13: trade capture and validation, role-controlled status changes, confirmation and break resolution, confirmation ageing, end-of-day processing, settlement failure and repair, early termination, maturity and audit controls.

**Out of scope:** performance (NFR-03), browser compatibility, pricing and valuation, holiday calendars (assumption A1 in the BRD), and anything listed as out of scope in BRD section 3.2.

## 3. Approach

- **Scenario-based.** 20 end-to-end scenarios ([UAT-scenarios-and-results.md](UAT-scenarios-and-results.md)) written from the acceptance criteria. Each lists the user story, tester role, preconditions, steps and the expected result in business terms.
- **Positive and negative paths.** 12 scenarios prove the happy path works; 8 prove the system refuses what it must refuse (missing ISDA or SSI, wrong role, illegal transition, bad dates, duplicate UTI, attempts to edit the audit trail).
- **Clean data for every scenario.** Each scenario starts from the same baseline: the sample data at business date 15-Dec-2026, so results are repeatable and independent of run order.
- **Repeatable execution.** Steps can be followed by hand in the live demo (switch "Acting as" to the tester role). For a reliable record and fast retesting, the same steps are scripted in [`uat/scenarios.mjs`](../uat/scenarios.mjs). `npm run uat -- <cycle>` executes them and records the actual result and PASS/FAIL per scenario.
- **Two cycles.** Cycle 1 on the build delivered for UAT. Defects are logged, triaged and fixed. Cycle 2 retests the failed scenarios and re-runs all others as regression.
- **Scenarios become regression tests.** After sign-off the scenarios run in CI on every change (`tests/uat.test.ts`).

## 4. Roles and responsibilities

| Role | Who (fictional) | Responsibility |
|---|---|---|
| UAT lead / BA | Sairaj Jadhav | Plan, scenarios, execution, defect triage, sign-off pack |
| Trader tester | A. Lee, M. Singh | Capture, cancel, early termination scenarios |
| Middle Office tester | J. Chen | Booking, confirmation, break scenarios |
| Operations tester | R. Diaz | End of day, settlement, repair scenarios |
| Auditor | Compliance | Audit-trail scenarios, review of evidence |
| Development | Technology | Fix defects, deliver new builds |
| Business sponsor | Head of Derivatives Operations | Go / no-go decision |

## 5. Entry criteria

- BRD/FRD approved and acceptance criteria agreed (BRD v1.0).
- Build deployed to the UAT environment, with system and unit tests passing in CI.
- Test data loaded: 12 trades in every lifecycle status, counterparties with and without ISDAs and SSIs, an SSI gap for one counterparty.
- Testers have the roles they need (the demo's "Acting as" selector).

## 6. Exit criteria

- 100% of scenarios executed.
- No open Critical or High defects; Medium defects fixed or accepted by the sponsor with a workaround.
- All failed scenarios retested and passed in the final cycle.
- Data-quality checks (query Q11) return zero breaks after execution.
- Sign-off from the business sponsor.

## 7. Defect management

Each failure is logged in the [defect log](UAT-defect-log.md) with an ID, the scenario, the requirement it breaks, steps to reproduce, expected and actual results, severity, priority, root cause, fix and retest result.

| Severity | Meaning | Example |
|---|---|---|
| Critical | Wrong money movement or data loss, no workaround | Payment sent to the wrong account |
| High | Key function fails or a control is ineffective; workaround is manual and risky | Payment uses an out-of-date SSI |
| Medium | Function works but a business rule is missing; workaround exists | Fee not generated as a settlement |
| Low | Cosmetic or message quality; no impact on outcome | Technical error text shown to a user |

Status flow: **Open → In progress → Fixed → Retest → Closed**, or **Deferred** with sponsor approval.

## 8. Schedule (actual)

| Activity | Date |
|---|---|
| Scenarios written and reviewed against acceptance criteria | 16-Dec-2026 |
| Cycle 1 execution (build `4bf5879`): 15 passed, 5 failed | 16-Dec-2026 |
| Defect triage and fixes (build `129f4b8`) | 16-Dec-2026 |
| Cycle 2 retest and full regression: 20 passed | 16-Dec-2026 |
| Sign-off pack | 16-Dec-2026 |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Test data does not reflect real edge cases | Seed data deliberately includes an SSI gap, a dispute, a cancellation, an unwind and a forward-starting trade |
| Fixes break something that previously worked | Cycle 2 re-runs all 20 scenarios, not only the failed five |
| Scenarios drift from requirements | Every scenario names its user story and FR; traceability in the results document |

## 10. Results and recommendation

Cycle 1 found **5 defects** (1 High, 2 Medium, 2 Low). All five were fixed and passed retest in cycle 2, and the 15 scenarios that passed in cycle 1 still passed. One further item (public holiday calendars) was logged as an enhancement and **deferred** with a documented workaround, since holiday calendars are out of scope in the BRD.

**Exit criteria met. Recommendation: go.** In a real project the sponsor would now sign below.

| Sign-off | Name | Decision | Date |
|---|---|---|---|
| Business sponsor | _(fictional)_ | Approve | |
| UAT lead | Sairaj Jadhav | Recommend go | 16-Dec-2026 |
