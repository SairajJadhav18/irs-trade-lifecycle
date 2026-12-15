# Data model: Vanilla IRS trade lifecycle

PostgreSQL 15+, schema `irs`. Source: [`db/schema.sql`](../db/schema.sql). Personal portfolio project; all data fictional.

## Entity-relationship diagram

```mermaid
erDiagram
  PARTY ||--o{ LEGAL_AGREEMENT : "has ISDA"
  PARTY ||--o{ SSI : "settles via"
  PARTY ||--o{ TRADE : "is counterparty to"
  BOOK ||--o{ TRADE : "holds"
  APP_USER ||--o{ TRADE : "executes"
  TRADE ||--|{ IRS_LEG : "has 2"
  IRS_LEG ||--|{ CASHFLOW : "schedules"
  TRADE ||--o{ CONFIRMATION : "confirmed by"
  TRADE ||--o{ SETTLEMENT : "settles"
  SSI ||--o{ SETTLEMENT : "pays to"
  TRADE ||--|{ LIFECYCLE_EVENT : "audited by"
  APP_USER ||--o{ LIFECYCLE_EVENT : "performs"
  LIFECYCLE_EVENT_TYPE ||--o{ LIFECYCLE_EVENT : "types"
  TRADE_STATUS ||--o{ TRADE : "current status"
  TRADE_STATUS ||--o{ ALLOWED_TRANSITION : "from"
  LIFECYCLE_EVENT_TYPE ||--o{ ALLOWED_TRANSITION : "permitted"
  RATE_FIXING }o--o{ CASHFLOW : "fixes float periods"

  PARTY {
    int party_id PK
    char lei UK
    varchar short_name
    varchar party_type
    bool is_internal
  }
  TRADE {
    int trade_id PK
    varchar trade_ref UK
    varchar uti UK
    date trade_date
    date effective_date
    date maturity_date
    numeric notional
    char currency
    varchar status FK
    int version
  }
  IRS_LEG {
    int trade_id PK
    smallint leg_no PK
    varchar leg_type
    numeric fixed_rate
    varchar float_index
    numeric spread_bps
    smallint pay_freq_months
    varchar day_count
  }
  CASHFLOW {
    int cashflow_id PK
    date period_start
    date period_end
    date payment_date
    numeric rate
    numeric amount
    varchar status
  }
  CONFIRMATION {
    int confirmation_id PK
    int trade_version
    varchar method
    varchar status
    varchar break_field
  }
  SETTLEMENT {
    int settlement_id PK
    date value_date
    numeric net_amount
    varchar status
    varchar fail_reason
  }
  LIFECYCLE_EVENT {
    bigint event_id PK
    varchar event_type FK
    timestamptz event_ts
    varchar from_status
    varchar to_status
    jsonb details
  }
```

## Data dictionary (key fields)

| Table.column | Type | Rule / meaning |
|---|---|---|
| `party.lei` | char(20) | ISO 17442 shape: 18 alphanumerics + 2 check digits (fictional values) |
| `legal_agreement.agreement_type` | varchar | `ISDA_2002` or `ISDA_1992`; required before booking |
| `ssi.valid_from / valid_to` | date | Settlement instruction is usable only inside this window |
| `trade.uti` | varchar(52) | Firm LEI + trade reference without punctuation (e.g. `DEMO00HARBOURFRNT001IRS0007`) |
| `trade.status` | varchar | Changes only via `apply_lifecycle_event()`; trigger blocks direct updates |
| `trade.version` | int | +1 on every `AMEND`; confirmations record the version they confirm |
| `irs_leg.leg_type` | varchar | Exactly one `FIXED` (has `fixed_rate`) and one `FLOAT` (has `float_index`) per trade |
| `irs_leg.day_count` | varchar | `ACT/360`, `ACT/365F` or `30/360` |
| `irs_leg.bdc` | varchar | `MODFOLLOWING` (default), `FOLLOWING`, `NONE` |
| `cashflow.status` | varchar | `PROJECTED` (float, rate unknown) → `FIXED` (amount known) → `SETTLED`; or `CANCELLED` |
| `cashflow.amount` | numeric | notional × rate × year fraction, rounded to 2 dp; paid by the leg's payer |
| `settlement.net_amount` | numeric | Firm's view: positive = receive, negative = pay; `direction` is a generated column |
| `confirmation.status` | varchar | `SENT`, `MATCHED`, `MISMATCHED` (needs `break_field`), `SUPERSEDED` |
| `lifecycle_event` | table | Append-only (trigger rejects UPDATE and DELETE) |

## Database functions

| Function | Purpose |
|---|---|
| `book_irs_trade(...)` | Trade capture API: validates ISDA, SSI, book, rate band and index; creates trade, both legs, UTI, `EXECUTION` event and schedule |
| `apply_lifecycle_event(trade, event, actor, details, ts)` | The only way to change status. Checks the event exists, the actor's role, and the transition; writes the audit event; handles confirmation and cancellation side effects |
| `amend_fixed_rate(trade, rate, actor, reason)` | Amendment with audit of old and new values, version bump and schedule rebuild |
| `generate_schedule(trade)` | Builds periods for both legs with Modified Following and day-count fractions |
| `run_end_of_day(date)` | Activation, rate resets, netted settlements, instruction, settlement or failure, maturity. Idempotent |
| `reinstruct_settlement(id, actor)` | Operations repair of a failed payment with the SSI valid today |
| `roll_business_date()` | Moves the system date to the next weekday and runs end of day |
| `adjust_bdc(date, bdc)`, `year_fraction(d1, d2, dc)` | Date and accrual helpers |
