# Process flows: Vanilla IRS trade lifecycle

Personal portfolio project, December 2026. Fictional firm and counterparties.

## 1. End-to-end flow by team

Each box is coloured by the team that owns the step: **Front Office** (blue), **Middle Office** (purple), **Counterparty / platform** (grey), **System batch** (green) and **Operations** (orange). Red boxes are exception paths.

```mermaid
flowchart TB
  A([FO: Client asks for a swap quote]):::fo --> B[FO: Agree terms and execute]:::fo
  B --> C[FO: Capture trade<br/>status EXECUTED]:::fo
  C --> D{MO: ISDA, SSI, rate<br/>and index valid?}:::mo
  D -- No --> X[Reject capture, nothing saved]:::exc
  D -- Yes --> E[MO: Book trade<br/>status BOOKED]:::mo
  E --> F[MO: Send FpML confirmation<br/>status PENDING_CONFIRMATION]:::mo
  F --> G[CP: Compare terms with own booking]:::cp
  G --> H{CP: Terms match?}:::cp
  H -- No --> I[MO: Record break<br/>status DISPUTED]:::exc
  I --> J[MO: Amend trade, version + 1]:::mo
  J --> F
  H -- Yes --> K[SYS: Trade CONFIRMED]:::sys
  K --> L[SYS: Effective date reached<br/>status LIVE]:::sys
  L --> M[SYS: Fix floating rate for the period]:::sys
  M --> N[SYS: Net both legs into one settlement]:::sys
  N --> O{OPS: Valid SSI on value date?}:::ops
  O -- No --> S[OPS: Settlement FAILED<br/>exception queue]:::exc
  S --> U[OPS: Repair SSI and re-instruct]:::ops
  U --> O
  O -- Yes --> P[OPS: Pay or receive net amount<br/>settlement SETTLED]:::ops
  P --> Q{SYS: All cash flows paid and<br/>maturity date reached?}:::sys
  Q -- No, next period --> M
  Q -- Yes --> R([SYS: status MATURED]):::sys
  L -. client asks to unwind .-> T1[FO: Early termination<br/>status TERMINATED]:::fo

  classDef fo fill:#dbeafe,stroke:#1d4ed8,color:#0b2a6b;
  classDef mo fill:#ede9fe,stroke:#6d28d9,color:#3b0d7a;
  classDef cp fill:#f1f5f9,stroke:#64748b,color:#1e293b;
  classDef sys fill:#dcfce7,stroke:#15803d,color:#0b4a24;
  classDef ops fill:#ffedd5,stroke:#c2410c,color:#6b2306;
  classDef exc fill:#fde2e1,stroke:#c0392b,color:#7b241c;
```

## 2. Trade status state model

This is enforced by the `allowed_transition` table and the `apply_lifecycle_event()` function. Any other change is rejected by the database.

```mermaid
stateDiagram-v2
  direction TB
  [*] --> EXECUTED: EXECUTION (trader)
  EXECUTED --> BOOKED: BOOK (middle office)
  EXECUTED --> CANCELLED: CANCEL
  BOOKED --> PENDING_CONFIRMATION: SEND_CONFIRMATION
  BOOKED --> CANCELLED: CANCEL
  PENDING_CONFIRMATION --> CONFIRMED: CONFIRMATION_MATCHED
  PENDING_CONFIRMATION --> DISPUTED: CONFIRMATION_DISPUTED
  PENDING_CONFIRMATION --> CANCELLED: CANCEL
  DISPUTED --> PENDING_CONFIRMATION: AMEND then SEND_CONFIRMATION
  DISPUTED --> CANCELLED: CANCEL
  CONFIRMED --> LIVE: ACTIVATE (effective date)
  CONFIRMED --> TERMINATED: EARLY_TERMINATION
  LIVE --> LIVE: RATE_RESET / SETTLEMENT / SETTLEMENT_REPAIR
  LIVE --> TERMINATED: EARLY_TERMINATION
  LIVE --> MATURED: MATURITY
  MATURED --> [*]
  TERMINATED --> [*]
  CANCELLED --> [*]
```

## 3. Confirmation and break resolution (sequence)

```mermaid
sequenceDiagram
  autonumber
  participant TR as Trader
  participant MO as Middle Office
  participant SYS as Booking system
  participant PL as Confirmation platform
  participant CP as Counterparty
  TR->>SYS: Capture IRS (fixed 3.150%)
  SYS-->>MO: Trade EXECUTED, awaiting validation
  MO->>SYS: BOOK
  MO->>SYS: SEND_CONFIRMATION
  SYS->>PL: FpML confirmation, version 1
  PL->>CP: Present for matching
  CP-->>PL: Rejects: fixed rate 3.125%
  PL-->>SYS: Mismatch on fixedRate
  SYS-->>MO: Trade DISPUTED, break recorded
  MO->>TR: Check the agreed rate (chat log / voice record)
  TR-->>MO: Client is right, 3.125%
  MO->>SYS: AMEND fixed rate, version 2, schedule rebuilt
  MO->>SYS: SEND_CONFIRMATION
  SYS->>PL: FpML confirmation, version 2 (v1 superseded)
  CP-->>PL: Affirms
  PL-->>SYS: Matched
  SYS-->>MO: Trade CONFIRMED
```

## 4. End-of-day batch (one business date)

```mermaid
flowchart TD
  S([Business date D]) --> A1[Activate CONFIRMED trades with effective date on or before D]
  A1 --> A2[Fix floating rates for periods whose fixing date is on or before D<br/>log RATE_RESET]
  A2 --> A3[Build one netted settlement per trade and payment date<br/>when every cash flow that day is fixed]
  A3 --> A4[Mark settlements due D+1 to D+2 INSTRUCTED]
  A4 --> A5{For each settlement due on or before D:<br/>SSI attached?}
  A5 -- Yes --> A6[SETTLED, cash flows SETTLED, log SETTLEMENT]
  A5 -- No --> A7[FAILED: No valid SSI on value date]
  A6 --> A8[Mature LIVE trades with all cash flows paid<br/>and maturity date on or before D]
  A7 --> A8
  A8 --> E([Return counts: activated, resets, built, instructed, settled, matured])
```
