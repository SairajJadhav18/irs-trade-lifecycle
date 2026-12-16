-- =====================================================================
-- Vanilla Interest Rate Swap (IRS) Trade Lifecycle - PostgreSQL model
-- Personal portfolio project (Dec 2026). All parties and data are fictional.
--
-- Lifecycle covered: execution -> booking -> confirmation -> settlement
--                    -> maturity (plus cancel, dispute, early termination)
-- Target: PostgreSQL 15+ (also runs in the browser via PGlite)
-- =====================================================================

DROP SCHEMA IF EXISTS irs CASCADE;
CREATE SCHEMA irs;
SET search_path TO irs, public;

-- ---------------------------------------------------------------------
-- 1. Reference data
-- ---------------------------------------------------------------------

-- Business date of the system (one row). Lets the demo be deterministic.
CREATE TABLE system_date (
    id            boolean PRIMARY KEY DEFAULT true CHECK (id),
    business_date date    NOT NULL
);

CREATE TABLE party (
    party_id      serial PRIMARY KEY,
    lei           char(20)     NOT NULL UNIQUE
                  CHECK (lei ~ '^[A-Z0-9]{18}[0-9]{2}$'),     -- ISO 17442 shape
    legal_name    varchar(120) NOT NULL,
    short_name    varchar(30)  NOT NULL UNIQUE,
    party_type    varchar(20)  NOT NULL
                  CHECK (party_type IN ('DEALER','ASSET_MANAGER','PENSION_FUND','CORPORATE','INSURER','INTERNAL')),
    jurisdiction  char(2)      NOT NULL,                       -- ISO 3166 alpha-2
    is_internal   boolean      NOT NULL DEFAULT false
);

-- ISDA Master Agreement (and optional CSA) in place with each counterparty
CREATE TABLE legal_agreement (
    agreement_id     serial PRIMARY KEY,
    counterparty_id  int         NOT NULL REFERENCES party(party_id),
    agreement_type   varchar(20) NOT NULL CHECK (agreement_type IN ('ISDA_2002','ISDA_1992')),
    has_csa          boolean     NOT NULL DEFAULT false,
    governing_law    varchar(20) NOT NULL CHECK (governing_law IN ('ENGLISH','NEW_YORK','ONTARIO')),
    signed_date      date        NOT NULL,
    UNIQUE (counterparty_id, agreement_type)
);

-- Standing settlement instructions per counterparty and currency
CREATE TABLE ssi (
    ssi_id           serial PRIMARY KEY,
    party_id         int        NOT NULL REFERENCES party(party_id),
    currency         char(3)    NOT NULL,
    bank_bic         varchar(11) NOT NULL CHECK (bank_bic ~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$'),
    account_ref      varchar(34) NOT NULL,
    valid_from       date       NOT NULL,
    valid_to         date,
    UNIQUE (party_id, currency, valid_from)
);

CREATE TABLE book (
    book_id     serial PRIMARY KEY,
    book_code   varchar(20) NOT NULL UNIQUE,
    desk        varchar(40) NOT NULL
);

CREATE TABLE app_user (
    user_id    varchar(20) PRIMARY KEY,
    full_name  varchar(60) NOT NULL,
    role       varchar(20) NOT NULL CHECK (role IN ('TRADER','MIDDLE_OFFICE','OPERATIONS','RISK','SYSTEM'))
);

-- Floating-rate index fixings (illustrative values, not market data)
CREATE TABLE rate_fixing (
    float_index  varchar(20)   NOT NULL,
    fixing_date  date          NOT NULL,
    rate         numeric(9,6)  NOT NULL,        -- decimal, 0.0425 = 4.25%
    PRIMARY KEY (float_index, fixing_date)
);

-- ---------------------------------------------------------------------
-- 2. Trade status state machine
-- ---------------------------------------------------------------------

CREATE TABLE trade_status (
    status       varchar(25) PRIMARY KEY,
    description  varchar(120) NOT NULL,
    is_terminal  boolean      NOT NULL DEFAULT false
);

CREATE TABLE lifecycle_event_type (
    event_type    varchar(30) PRIMARY KEY,
    description   varchar(120) NOT NULL,
    target_status varchar(25) REFERENCES trade_status(status),   -- NULL = no status change
    allowed_role  varchar(20) NOT NULL
);

-- Which events are legal from which status
CREATE TABLE allowed_transition (
    from_status  varchar(25) NOT NULL REFERENCES trade_status(status),
    event_type   varchar(30) NOT NULL REFERENCES lifecycle_event_type(event_type),
    PRIMARY KEY (from_status, event_type)
);

-- ---------------------------------------------------------------------
-- 3. Trade, legs, schedule
-- ---------------------------------------------------------------------

CREATE TABLE trade (
    trade_id         serial PRIMARY KEY,
    trade_ref        varchar(20)  NOT NULL UNIQUE,              -- internal reference
    uti              varchar(52)  UNIQUE,                       -- Unique Transaction Identifier
    product_type     varchar(20)  NOT NULL DEFAULT 'IRS_FIX_FLOAT'
                     CHECK (product_type = 'IRS_FIX_FLOAT'),
    book_id          int          NOT NULL REFERENCES book(book_id),
    our_party_id     int          NOT NULL REFERENCES party(party_id),
    counterparty_id  int          NOT NULL REFERENCES party(party_id),
    trader_id        varchar(20)  NOT NULL REFERENCES app_user(user_id),
    execution_ts     timestamptz  NOT NULL,
    trade_date       date         NOT NULL,
    effective_date   date         NOT NULL,
    maturity_date    date         NOT NULL,
    notional         numeric(18,2) NOT NULL CHECK (notional > 0),
    currency         char(3)      NOT NULL CHECK (currency IN ('USD','CAD','EUR','GBP')),
    execution_venue  varchar(10)  NOT NULL DEFAULT 'OTC' CHECK (execution_venue IN ('OTC','SEF','MTF')),
    clearing_status  varchar(10)  NOT NULL DEFAULT 'BILATERAL' CHECK (clearing_status IN ('BILATERAL','CLEARED')),
    status           varchar(25)  NOT NULL DEFAULT 'EXECUTED' REFERENCES trade_status(status),
    version          int          NOT NULL DEFAULT 1,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),
    CHECK (our_party_id <> counterparty_id),
    CHECK (effective_date >= trade_date),
    CHECK (maturity_date > effective_date)
);

CREATE TABLE irs_leg (
    trade_id          int          NOT NULL REFERENCES trade(trade_id) ON DELETE CASCADE,
    leg_no            smallint     NOT NULL CHECK (leg_no IN (1,2)),
    payer_party_id    int          NOT NULL REFERENCES party(party_id),
    receiver_party_id int          NOT NULL REFERENCES party(party_id),
    leg_type          varchar(5)   NOT NULL CHECK (leg_type IN ('FIXED','FLOAT')),
    fixed_rate        numeric(9,6),
    float_index       varchar(20),
    spread_bps        numeric(7,2) NOT NULL DEFAULT 0,
    pay_freq_months   smallint     NOT NULL CHECK (pay_freq_months IN (1,3,6,12)),
    day_count         varchar(10)  NOT NULL CHECK (day_count IN ('ACT/360','ACT/365F','30/360')),
    bdc               varchar(20)  NOT NULL DEFAULT 'MODFOLLOWING'
                      CHECK (bdc IN ('MODFOLLOWING','FOLLOWING','NONE')),
    PRIMARY KEY (trade_id, leg_no),
    CHECK (payer_party_id <> receiver_party_id),
    CHECK ( (leg_type = 'FIXED' AND fixed_rate IS NOT NULL AND float_index IS NULL)
         OR (leg_type = 'FLOAT' AND float_index IS NOT NULL AND fixed_rate IS NULL) )
);

CREATE TABLE cashflow (
    cashflow_id    serial PRIMARY KEY,
    trade_id       int           NOT NULL,
    leg_no         smallint      NOT NULL,
    period_no      smallint      NOT NULL,
    period_start   date          NOT NULL,
    period_end     date          NOT NULL,
    payment_date   date          NOT NULL,
    fixing_date    date,
    rate           numeric(9,6),                 -- all-in rate once known
    year_fraction  numeric(12,8) NOT NULL,
    amount         numeric(18,2),                -- positive = paid by leg payer
    status         varchar(10)   NOT NULL DEFAULT 'PROJECTED'
                   CHECK (status IN ('PROJECTED','FIXED','SETTLED','CANCELLED')),
    FOREIGN KEY (trade_id, leg_no) REFERENCES irs_leg(trade_id, leg_no) ON DELETE CASCADE,
    UNIQUE (trade_id, leg_no, period_no),
    CHECK (period_end > period_start)
);

-- ---------------------------------------------------------------------
-- 4. Confirmation, settlement, audit
-- ---------------------------------------------------------------------

CREATE TABLE confirmation (
    confirmation_id  serial PRIMARY KEY,
    trade_id         int          NOT NULL REFERENCES trade(trade_id),
    trade_version    int          NOT NULL,
    method           varchar(15)  NOT NULL CHECK (method IN ('ELECTRONIC','PAPER')),
    platform         varchar(30),
    fpml_message_id  varchar(40),
    sent_ts          timestamptz  NOT NULL,
    response_ts      timestamptz,
    status           varchar(12)  NOT NULL DEFAULT 'SENT'
                     CHECK (status IN ('SENT','MATCHED','MISMATCHED','SUPERSEDED')),
    break_field      varchar(40),
    break_detail     varchar(200),
    CHECK (status <> 'MISMATCHED' OR break_field IS NOT NULL)
);

CREATE TABLE settlement (
    settlement_id    serial PRIMARY KEY,
    trade_id         int           NOT NULL REFERENCES trade(trade_id),
    value_date       date          NOT NULL,
    currency         char(3)       NOT NULL,
    settlement_type  varchar(10)   NOT NULL DEFAULT 'COUPON' CHECK (settlement_type IN ('COUPON','FEE')),
    net_amount       numeric(18,2) NOT NULL,     -- + we receive, - we pay
    direction        varchar(7)    GENERATED ALWAYS AS (CASE WHEN net_amount >= 0 THEN 'RECEIVE' ELSE 'PAY' END) STORED,
    ssi_id           int           REFERENCES ssi(ssi_id),
    status           varchar(10)   NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING','INSTRUCTED','SETTLED','FAILED')),
    fail_reason      varchar(120),
    reinstructed_on  date,
    settled_ts       timestamptz,
    UNIQUE (trade_id, value_date, settlement_type),
    CHECK (status <> 'FAILED'  OR fail_reason IS NOT NULL),
    CHECK (status <> 'SETTLED' OR settled_ts IS NOT NULL)
);

-- Immutable audit trail: every lifecycle event, who did it, before/after status
CREATE TABLE lifecycle_event (
    event_id     bigserial PRIMARY KEY,
    trade_id     int          NOT NULL REFERENCES trade(trade_id),
    event_type   varchar(30)  NOT NULL REFERENCES lifecycle_event_type(event_type),
    event_ts     timestamptz  NOT NULL DEFAULT now(),
    from_status  varchar(25),
    to_status    varchar(25)  NOT NULL,
    actor_id     varchar(20)  NOT NULL REFERENCES app_user(user_id),
    details      jsonb        NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX ix_trade_status        ON trade(status);
CREATE INDEX ix_trade_cpty          ON trade(counterparty_id);
CREATE INDEX ix_trade_maturity      ON trade(maturity_date);
CREATE INDEX ix_cashflow_payment    ON cashflow(payment_date);
CREATE INDEX ix_event_trade         ON lifecycle_event(trade_id, event_ts);
CREATE INDEX ix_settlement_value    ON settlement(value_date, status);

-- ---------------------------------------------------------------------
-- 5. Functions: dates and day counts
-- ---------------------------------------------------------------------

-- Modified Following, weekends only (holiday calendars are out of scope)
CREATE FUNCTION adjust_bdc(d date, bdc varchar) RETURNS date
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    adj date := d;
BEGIN
    IF bdc = 'NONE' THEN RETURN d; END IF;
    WHILE extract(isodow FROM adj) IN (6,7) LOOP
        adj := adj + 1;
    END LOOP;
    IF bdc = 'MODFOLLOWING' AND date_trunc('month', adj) <> date_trunc('month', d) THEN
        adj := d;
        WHILE extract(isodow FROM adj) IN (6,7) LOOP
            adj := adj - 1;
        END LOOP;
    END IF;
    RETURN adj;
END $$;

CREATE FUNCTION is_business_day(d date) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT extract(isodow FROM d) < 6 $$;

CREATE FUNCTION add_business_days(d date, n int) RETURNS date
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE r date := d; i int := 0;
BEGIN
    WHILE i < n LOOP
        r := r + 1;
        IF is_business_day(r) THEN i := i + 1; END IF;
    END LOOP;
    RETURN r;
END $$;

CREATE FUNCTION year_fraction(d1 date, d2 date, dc varchar) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    dd1 int := extract(day FROM d1);
    dd2 int := extract(day FROM d2);
BEGIN
    IF dc = 'ACT/360'  THEN RETURN (d2 - d1)::numeric / 360; END IF;
    IF dc = 'ACT/365F' THEN RETURN (d2 - d1)::numeric / 365; END IF;
    IF dc = '30/360' THEN                                -- 30/360 Bond Basis
        IF dd1 = 31 THEN dd1 := 30; END IF;
        IF dd2 = 31 AND dd1 = 30 THEN dd2 := 30; END IF;
        RETURN ( 360 * (extract(year FROM d2) - extract(year FROM d1))
               +  30 * (extract(month FROM d2) - extract(month FROM d1))
               + (dd2 - dd1) )::numeric / 360;
    END IF;
    RAISE EXCEPTION 'Unsupported day count %', dc;
END $$;

-- ---------------------------------------------------------------------
-- 6. Functions: schedule generation and floating-rate resets
-- ---------------------------------------------------------------------

CREATE FUNCTION generate_schedule(p_trade_id int) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
    t       trade%ROWTYPE;
    l       irs_leg%ROWTYPE;
    n       int;
    i       int;
    p_start date;
    p_end   date;
    unadj_s date;
    unadj_e date;
    yf      numeric;
    total   int := 0;
BEGIN
    SELECT * INTO t FROM trade WHERE trade_id = p_trade_id;
    DELETE FROM cashflow WHERE trade_id = p_trade_id;
    FOR l IN SELECT * FROM irs_leg WHERE trade_id = p_trade_id ORDER BY leg_no LOOP
        n := ceil( ( (extract(year FROM age(t.maturity_date, t.effective_date)) * 12)
                   +  extract(month FROM age(t.maturity_date, t.effective_date)) )::numeric
                   / l.pay_freq_months );
        IF n < 1 THEN n := 1; END IF;
        FOR i IN 1..n LOOP
            unadj_s := t.effective_date + make_interval(months => (i-1) * l.pay_freq_months);
            unadj_e := LEAST(t.effective_date + make_interval(months => i * l.pay_freq_months), t.maturity_date);
            p_start := CASE WHEN i = 1 THEN t.effective_date ELSE adjust_bdc(unadj_s, l.bdc) END;
            p_end   := adjust_bdc(unadj_e, l.bdc);
            yf      := year_fraction(p_start, p_end, l.day_count);
            INSERT INTO cashflow(trade_id, leg_no, period_no, period_start, period_end,
                                 payment_date, fixing_date, rate, year_fraction, amount, status)
            VALUES (p_trade_id, l.leg_no, i, p_start, p_end, p_end,
                    CASE WHEN l.leg_type = 'FLOAT' THEN p_start END,
                    CASE WHEN l.leg_type = 'FIXED' THEN l.fixed_rate END,
                    round(yf, 8),
                    CASE WHEN l.leg_type = 'FIXED' THEN round(t.notional * l.fixed_rate * yf, 2) END,
                    CASE WHEN l.leg_type = 'FIXED' THEN 'FIXED' ELSE 'PROJECTED' END);
            total := total + 1;
        END LOOP;
    END LOOP;
    RETURN total;
END $$;

-- ---------------------------------------------------------------------
-- 7. Lifecycle engine: the ONLY supported way to change trade status
-- ---------------------------------------------------------------------

CREATE FUNCTION apply_lifecycle_event(
    p_trade_id   int,
    p_event_type varchar,
    p_actor      varchar,
    p_details    jsonb DEFAULT '{}'::jsonb,
    p_event_ts   timestamptz DEFAULT now()
) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    cur_status  varchar;
    new_status  varchar;
    need_role   varchar;
    actor_role  varchar;
    ev_id       bigint;
BEGIN
    SELECT status INTO cur_status FROM trade WHERE trade_id = p_trade_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trade % does not exist', p_trade_id USING ERRCODE = 'no_data_found';
    END IF;

    SELECT target_status, allowed_role INTO new_status, need_role
      FROM lifecycle_event_type WHERE event_type = p_event_type;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unknown event type %', p_event_type;
    END IF;

    SELECT role INTO actor_role FROM app_user WHERE user_id = p_actor;
    IF actor_role IS NULL THEN
        RAISE EXCEPTION 'Unknown user %', p_actor;
    END IF;
    IF actor_role <> need_role AND actor_role <> 'SYSTEM' THEN
        RAISE EXCEPTION 'Role % may not perform % (requires %)', actor_role, p_event_type, need_role
              USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM allowed_transition
                    WHERE from_status = cur_status AND event_type = p_event_type) THEN
        RAISE EXCEPTION 'Event % is not allowed when trade is %', p_event_type, cur_status
              USING ERRCODE = 'check_violation';
    END IF;

    new_status := COALESCE(new_status, cur_status);

    -- Audit time never goes backwards for a trade (e.g. a back-dated batch event)
    p_event_ts := greatest(p_event_ts,
                  (SELECT max(event_ts) FROM lifecycle_event WHERE trade_id = p_trade_id));

    PERFORM set_config('irs.lifecycle_engine', 'on', true);
    UPDATE trade
       SET status     = new_status,
           version    = version + CASE WHEN p_event_type = 'AMEND' THEN 1 ELSE 0 END,
           updated_at = p_event_ts
     WHERE trade_id = p_trade_id;
    PERFORM set_config('irs.lifecycle_engine', 'off', true);

    INSERT INTO lifecycle_event(trade_id, event_type, event_ts, from_status, to_status, actor_id, details)
    VALUES (p_trade_id, p_event_type, p_event_ts, cur_status, new_status, p_actor, p_details)
    RETURNING event_id INTO ev_id;

    -- Side effects
    IF p_event_type = 'CANCEL' THEN
        UPDATE cashflow SET status = 'CANCELLED' WHERE trade_id = p_trade_id;
        UPDATE confirmation SET status = 'SUPERSEDED'
         WHERE trade_id = p_trade_id AND status IN ('SENT','MISMATCHED');
    ELSIF p_event_type = 'EARLY_TERMINATION' THEN
        UPDATE cashflow SET status = 'CANCELLED'
         WHERE trade_id = p_trade_id AND status IN ('PROJECTED','FIXED')
           AND payment_date > p_event_ts::date;
        -- DEF-05: the unwind fee becomes a settlement Operations can pay or receive (T+2)
        IF coalesce((p_details->>'unwind_fee')::numeric, 0) <> 0 THEN
            INSERT INTO settlement(trade_id, settlement_type, value_date, currency, net_amount, ssi_id)
            SELECT t.trade_id, 'FEE', vd, t.currency,
                   CASE WHEN p_details->>'fee_direction' = 'PAY' THEN -1 ELSE 1 END * abs((p_details->>'unwind_fee')::numeric),
                   (SELECT s.ssi_id FROM ssi s WHERE s.party_id = t.counterparty_id AND s.currency = t.currency
                       AND s.valid_from <= vd AND (s.valid_to IS NULL OR s.valid_to >= vd)
                     ORDER BY s.valid_from DESC LIMIT 1)
              FROM trade t, LATERAL (SELECT add_business_days(p_event_ts::date, 2) AS vd) d
             WHERE t.trade_id = p_trade_id;
        END IF;
    ELSIF p_event_type = 'SEND_CONFIRMATION' THEN
        UPDATE confirmation SET status = 'SUPERSEDED'
         WHERE trade_id = p_trade_id AND status IN ('SENT','MISMATCHED');
        INSERT INTO confirmation(trade_id, trade_version, method, platform, fpml_message_id, sent_ts)
        SELECT t.trade_id, t.version,
               coalesce(p_details->>'method', 'ELECTRONIC'),
               coalesce(p_details->>'platform', 'DEMO-MATCH'),
               'FPML-' || t.trade_ref || '-V' || t.version,
               p_event_ts
          FROM trade t WHERE t.trade_id = p_trade_id;
    ELSIF p_event_type IN ('CONFIRMATION_MATCHED','CONFIRMATION_DISPUTED') THEN
        UPDATE confirmation
           SET status       = CASE WHEN p_event_type = 'CONFIRMATION_MATCHED' THEN 'MATCHED' ELSE 'MISMATCHED' END,
               response_ts  = p_event_ts,
               break_field  = CASE WHEN p_event_type = 'CONFIRMATION_DISPUTED'
                                   THEN coalesce(p_details->>'break_field', 'UNSPECIFIED') END,
               break_detail = p_details->>'break_detail'
         WHERE confirmation_id = (SELECT max(confirmation_id) FROM confirmation
                                   WHERE trade_id = p_trade_id AND status = 'SENT');
    END IF;

    RETURN ev_id;
END $$;

-- Amend the fixed rate (e.g. to resolve a confirmation break) and rebuild the schedule
CREATE FUNCTION amend_fixed_rate(p_trade_id int, p_new_rate numeric, p_actor varchar,
                                 p_reason varchar, p_event_ts timestamptz DEFAULT now())
RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    old_rate numeric;
    ev       bigint;
BEGIN
    SELECT fixed_rate INTO old_rate FROM irs_leg WHERE trade_id = p_trade_id AND leg_type = 'FIXED';
    -- validate the transition first so nothing changes if it is illegal
    ev := apply_lifecycle_event(p_trade_id, 'AMEND', p_actor,
            jsonb_build_object('field', 'fixed_rate', 'old', old_rate, 'new', p_new_rate, 'reason', p_reason),
            p_event_ts);
    UPDATE irs_leg SET fixed_rate = p_new_rate WHERE trade_id = p_trade_id AND leg_type = 'FIXED';
    PERFORM generate_schedule(p_trade_id);
    RETURN ev;
END $$;

-- ---------------------------------------------------------------------
-- 7b. End-of-day batch: activation, rate resets, settlements, maturity
-- ---------------------------------------------------------------------

CREATE FUNCTION run_end_of_day(p_date date) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    r          record;
    n_act      int := 0;
    n_reset    int := 0;
    n_built    int := 0;
    n_settled  int := 0;
    n_instr    int := 0;
    n_mature   int := 0;
    v_rate     numeric;
BEGIN
    -- 1. Confirmed trades whose effective date has arrived go LIVE
    FOR r IN SELECT trade_id, effective_date FROM trade
              WHERE status = 'CONFIRMED' AND effective_date <= p_date ORDER BY trade_id LOOP
        PERFORM apply_lifecycle_event(r.trade_id, 'ACTIVATE', 'SYSTEM',
                '{}'::jsonb, r.effective_date + time '07:00');
        n_act := n_act + 1;
    END LOOP;

    -- 2. Floating-rate resets (fixing in advance at period start; see BRD assumptions)
    FOR r IN SELECT c.cashflow_id, c.trade_id, c.period_no, c.fixing_date, c.year_fraction,
                    l.float_index, l.spread_bps, t.notional
               FROM cashflow c
               JOIN irs_leg l USING (trade_id, leg_no)
               JOIN trade t   ON t.trade_id = c.trade_id
              WHERE t.status = 'LIVE' AND l.leg_type = 'FLOAT'
                AND c.status = 'PROJECTED' AND c.fixing_date <= p_date
              ORDER BY c.fixing_date, c.trade_id LOOP
        SELECT rf.rate INTO v_rate FROM rate_fixing rf
         WHERE rf.float_index = r.float_index AND rf.fixing_date <= r.fixing_date
         ORDER BY rf.fixing_date DESC LIMIT 1;
        IF v_rate IS NULL THEN CONTINUE; END IF;      -- missing fixing: stays PROJECTED, shows on exception query
        v_rate := v_rate + r.spread_bps / 10000;
        UPDATE cashflow SET rate = v_rate,
                            amount = round(r.notional * v_rate * r.year_fraction, 2),
                            status = 'FIXED'
         WHERE cashflow_id = r.cashflow_id;
        PERFORM apply_lifecycle_event(r.trade_id, 'RATE_RESET', 'SYSTEM',
                jsonb_build_object('period', r.period_no, 'index', r.float_index, 'rate', v_rate),
                r.fixing_date + time '11:00');
        n_reset := n_reset + 1;
    END LOOP;

    -- 3. Net both legs per payment date into one settlement (our perspective)
    INSERT INTO settlement(trade_id, value_date, currency, net_amount, ssi_id)
    SELECT c.trade_id, c.payment_date, t.currency,
           sum(CASE WHEN l.receiver_party_id = t.our_party_id THEN c.amount ELSE -c.amount END),
           (SELECT s.ssi_id FROM ssi s
             WHERE s.party_id = t.counterparty_id AND s.currency = t.currency
               AND s.valid_from <= c.payment_date
               AND (s.valid_to IS NULL OR s.valid_to >= c.payment_date)
             ORDER BY s.valid_from DESC LIMIT 1)
      FROM cashflow c
      JOIN irs_leg l USING (trade_id, leg_no)
      JOIN trade t   ON t.trade_id = c.trade_id
     WHERE t.status = 'LIVE'
       AND c.status IN ('PROJECTED','FIXED')
       AND c.payment_date <= p_date + 5
     GROUP BY c.trade_id, c.payment_date, t.currency, t.counterparty_id, t.our_party_id
    HAVING bool_and(c.status = 'FIXED')
    ON CONFLICT (trade_id, value_date, settlement_type) DO NOTHING;
    GET DIAGNOSTICS n_built = ROW_COUNT;

    -- 4. Instruct payments due in the next 2 days; settle those due today or earlier
    UPDATE settlement s SET status = 'INSTRUCTED'
      FROM trade t
     WHERE t.trade_id = s.trade_id
       AND (t.status = 'LIVE' OR (s.settlement_type = 'FEE' AND t.status = 'TERMINATED'))
       AND s.status = 'PENDING' AND s.value_date BETWEEN p_date + 1 AND p_date + 2;
    GET DIAGNOSTICS n_instr = ROW_COUNT;

    FOR r IN SELECT s.settlement_id, s.trade_id, s.value_date, s.net_amount, s.direction, s.currency,
                    s.reinstructed_on, s.settlement_type, t.counterparty_id
               FROM settlement s JOIN trade t ON t.trade_id = s.trade_id
              WHERE (t.status = 'LIVE' OR (s.settlement_type = 'FEE' AND t.status = 'TERMINATED'))
                AND s.status IN ('PENDING','INSTRUCTED')
                AND s.value_date <= p_date
              ORDER BY s.value_date, s.trade_id LOOP
        -- DEF-04: use the SSI in force on the value date (or repair date), not the one found when the payment was built
        UPDATE settlement SET ssi_id = coalesce(
                 (SELECT x.ssi_id FROM ssi x
                   WHERE x.party_id = r.counterparty_id AND x.currency = r.currency
                     AND x.valid_from <= coalesce(greatest(r.value_date, r.reinstructed_on), r.value_date)
                     AND (x.valid_to IS NULL OR x.valid_to >= coalesce(greatest(r.value_date, r.reinstructed_on), r.value_date))
                   ORDER BY x.valid_from DESC LIMIT 1),
                 CASE WHEN r.reinstructed_on IS NOT NULL THEN ssi_id END)
         WHERE settlement_id = r.settlement_id;
        UPDATE settlement SET status = 'SETTLED', settled_ts = coalesce(greatest(r.value_date, r.reinstructed_on), r.value_date) + time '15:00'
         WHERE settlement_id = r.settlement_id AND ssi_id IS NOT NULL;
        IF NOT FOUND THEN
            UPDATE settlement SET status = 'FAILED', fail_reason = 'No valid SSI on value date'
             WHERE settlement_id = r.settlement_id;
            CONTINUE;
        END IF;
        IF r.settlement_type = 'FEE' THEN
            n_settled := n_settled + 1;
            CONTINUE;      -- trade is terminal; the fee is recorded on the settlement itself
        END IF;
        UPDATE cashflow SET status = 'SETTLED'
         WHERE trade_id = r.trade_id AND payment_date = r.value_date AND status = 'FIXED';
        PERFORM apply_lifecycle_event(r.trade_id, 'SETTLEMENT', 'SYSTEM',
                jsonb_build_object('value_date', r.value_date, 'net_amount', r.net_amount,
                                   'direction', r.direction, 'currency', r.currency),
                coalesce(greatest(r.value_date, r.reinstructed_on), r.value_date) + time '15:00');
        n_settled := n_settled + 1;
    END LOOP;

    -- 5. Maturity: everything paid and maturity date reached
    FOR r IN SELECT t.trade_id, t.maturity_date FROM trade t
              WHERE t.status = 'LIVE' AND t.maturity_date <= p_date
                AND NOT EXISTS (SELECT 1 FROM cashflow c WHERE c.trade_id = t.trade_id
                                   AND c.status IN ('PROJECTED','FIXED'))
              ORDER BY t.trade_id LOOP
        PERFORM apply_lifecycle_event(r.trade_id, 'MATURITY', 'SYSTEM', '{}'::jsonb,
                r.maturity_date + time '18:00');
        n_mature := n_mature + 1;
    END LOOP;

    RETURN jsonb_build_object('business_date', p_date, 'activated', n_act, 'rate_resets', n_reset,
                              'settlements_built', n_built, 'instructed', n_instr,
                              'settled', n_settled, 'matured', n_mature);
END $$;

-- Operations repair of a failed settlement: attach the SSI valid today and re-queue it
CREATE FUNCTION reinstruct_settlement(p_settlement_id int, p_actor varchar) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    s   settlement%ROWTYPE;
    bd  date;
    v_ssi int;
BEGIN
    SELECT * INTO s FROM settlement WHERE settlement_id = p_settlement_id;
    IF s.status IS DISTINCT FROM 'FAILED' THEN
        RAISE EXCEPTION 'Settlement % is not FAILED', p_settlement_id;
    END IF;
    SELECT business_date INTO bd FROM system_date;
    SELECT ssi_id INTO v_ssi FROM ssi
     WHERE party_id = (SELECT counterparty_id FROM trade WHERE trade_id = s.trade_id)
       AND currency = s.currency AND valid_from <= bd AND (valid_to IS NULL OR valid_to >= bd)
     ORDER BY valid_from DESC LIMIT 1;
    IF v_ssi IS NULL THEN
        RAISE EXCEPTION 'Still no valid SSI for this counterparty and currency';
    END IF;
    UPDATE settlement SET status = 'PENDING', fail_reason = NULL, ssi_id = v_ssi, reinstructed_on = bd
     WHERE settlement_id = p_settlement_id;
    RETURN apply_lifecycle_event(s.trade_id, 'SETTLEMENT_REPAIR', p_actor,
           jsonb_build_object('settlement_id', p_settlement_id, 'value_date', s.value_date, 'new_ssi_id', v_ssi),
           bd + time '09:00');
END $$;

-- Roll the system to the next weekday and run end-of-day for it
CREATE FUNCTION roll_business_date() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    d date;
BEGIN
    SELECT business_date + 1 INTO d FROM system_date;
    WHILE extract(isodow FROM d) IN (6,7) LOOP d := d + 1; END LOOP;
    UPDATE system_date SET business_date = d;
    RETURN run_end_of_day(d);
END $$;

-- Guard: block direct status updates that bypass the lifecycle engine
CREATE FUNCTION trg_guard_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status
       AND coalesce(current_setting('irs.lifecycle_engine', true), 'off') <> 'on' THEN
        RAISE EXCEPTION 'Trade status can only change through apply_lifecycle_event()';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER guard_status BEFORE UPDATE ON trade
FOR EACH ROW EXECUTE FUNCTION trg_guard_status();

-- Guard: audit trail is append-only
CREATE FUNCTION trg_no_audit_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'lifecycle_event is append-only';
END $$;

CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON lifecycle_event
FOR EACH ROW EXECUTE FUNCTION trg_no_audit_change();

-- ---------------------------------------------------------------------
-- 8. Trade capture API (used by the web demo's "New trade" form)
-- ---------------------------------------------------------------------

CREATE FUNCTION book_irs_trade(
    p_trade_ref       varchar,
    p_book_code       varchar,
    p_counterparty    varchar,        -- short_name
    p_trader          varchar,
    p_trade_date      date,
    p_effective_date  date,
    p_maturity_date   date,
    p_notional        numeric,
    p_currency        char(3),
    p_we_pay_fixed    boolean,
    p_fixed_rate      numeric,        -- decimal
    p_float_index     varchar,
    p_spread_bps      numeric DEFAULT 0,
    p_fixed_freq      int DEFAULT 6,
    p_float_freq      int DEFAULT 3,
    p_fixed_dc        varchar DEFAULT '30/360',
    p_float_dc        varchar DEFAULT 'ACT/360',
    p_execution_ts    timestamptz DEFAULT now()
) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
    v_us    int;
    v_cpty  int;
    v_book  int;
    v_id    int;
    v_uti   varchar;
BEGIN
    IF (SELECT role FROM app_user WHERE user_id = p_trader) IS DISTINCT FROM 'TRADER' THEN
        RAISE EXCEPTION 'Only a TRADER can capture a trade (user %)', p_trader
              USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF EXISTS (SELECT 1 FROM trade WHERE trade_ref = p_trade_ref) THEN
        RAISE EXCEPTION 'Trade reference % already exists', p_trade_ref;
    END IF;
    -- DEF-01 / DEF-02: business-language validation of the economic terms
    IF p_notional IS NULL OR p_notional <= 0 THEN
        RAISE EXCEPTION 'Notional must be greater than zero (got %)', p_notional;
    END IF;
    IF NOT is_business_day(p_trade_date) THEN
        RAISE EXCEPTION 'Trade date % is not a business day', p_trade_date;
    END IF;
    IF NOT is_business_day(p_effective_date) THEN
        RAISE EXCEPTION 'Effective date % is not a business day', p_effective_date;
    END IF;
    IF p_effective_date < p_trade_date THEN
        RAISE EXCEPTION 'Effective date % is before trade date %', p_effective_date, p_trade_date;
    END IF;
    IF p_maturity_date <= p_effective_date THEN
        RAISE EXCEPTION 'Maturity date % must be after effective date %', p_maturity_date, p_effective_date;
    END IF;
    SELECT party_id INTO v_us FROM party WHERE is_internal LIMIT 1;
    SELECT party_id INTO v_cpty FROM party WHERE short_name = p_counterparty AND NOT is_internal;
    IF v_cpty IS NULL THEN RAISE EXCEPTION 'Unknown counterparty %', p_counterparty; END IF;
    IF NOT EXISTS (SELECT 1 FROM legal_agreement WHERE counterparty_id = v_cpty) THEN
        RAISE EXCEPTION 'No ISDA Master Agreement on file for %', p_counterparty;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM ssi WHERE party_id = v_cpty AND currency = p_currency
                     AND valid_from <= p_effective_date
                     AND (valid_to IS NULL OR valid_to >= p_effective_date)) THEN
        RAISE EXCEPTION 'No valid SSI for % in %', p_counterparty, p_currency;
    END IF;
    SELECT book_id INTO v_book FROM book WHERE book_code = p_book_code;
    IF v_book IS NULL THEN RAISE EXCEPTION 'Unknown book %', p_book_code; END IF;
    IF p_fixed_rate <= -0.05 OR p_fixed_rate >= 0.20 THEN
        RAISE EXCEPTION 'Fixed rate % outside tolerance (-5%% to 20%%)', p_fixed_rate;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM rate_fixing WHERE float_index = p_float_index) THEN
        RAISE EXCEPTION 'Unknown floating index %', p_float_index;
    END IF;

    v_uti := (SELECT lei FROM party WHERE party_id = v_us) || upper(regexp_replace(p_trade_ref, '[^A-Za-z0-9]', '', 'g'));

    -- DEF-03: clear message instead of a unique-key error
    IF EXISTS (SELECT 1 FROM trade WHERE uti = v_uti) THEN
        RAISE EXCEPTION 'UTI % already exists (trade %); choose a different trade reference',
              v_uti, (SELECT trade_ref FROM trade WHERE uti = v_uti);
    END IF;

    INSERT INTO trade(trade_ref, uti, book_id, our_party_id, counterparty_id, trader_id,
                      execution_ts, trade_date, effective_date, maturity_date, notional, currency)
    VALUES (p_trade_ref, v_uti, v_book, v_us, v_cpty, p_trader, p_execution_ts,
            p_trade_date, p_effective_date, p_maturity_date, p_notional, p_currency)
    RETURNING trade_id INTO v_id;

    INSERT INTO irs_leg(trade_id, leg_no, payer_party_id, receiver_party_id, leg_type, fixed_rate,
                        float_index, spread_bps, pay_freq_months, day_count)
    VALUES (v_id, 1, CASE WHEN p_we_pay_fixed THEN v_us ELSE v_cpty END,
                     CASE WHEN p_we_pay_fixed THEN v_cpty ELSE v_us END,
            'FIXED', p_fixed_rate, NULL, 0, p_fixed_freq, p_fixed_dc),
           (v_id, 2, CASE WHEN p_we_pay_fixed THEN v_cpty ELSE v_us END,
                     CASE WHEN p_we_pay_fixed THEN v_us ELSE v_cpty END,
            'FLOAT', NULL, p_float_index, p_spread_bps, p_float_freq, p_float_dc);

    INSERT INTO lifecycle_event(trade_id, event_type, event_ts, from_status, to_status, actor_id, details)
    VALUES (v_id, 'EXECUTION', p_execution_ts, NULL, 'EXECUTED', p_trader,
            jsonb_build_object('venue', 'OTC', 'notional', p_notional, 'currency', p_currency));

    PERFORM generate_schedule(v_id);
    RETURN v_id;
END $$;

-- ---------------------------------------------------------------------
-- 9. Reporting views
-- ---------------------------------------------------------------------

CREATE VIEW v_trade_blotter AS
SELECT t.trade_id,
       t.trade_ref,
       t.uti,
       cp.short_name                         AS counterparty,
       b.book_code                           AS book,
       t.trade_date,
       t.effective_date,
       t.maturity_date,
       t.currency,
       t.notional,
       CASE WHEN fx.payer_party_id = t.our_party_id THEN 'PAY FIXED' ELSE 'RECEIVE FIXED' END AS direction,
       round(fx.fixed_rate * 100, 4)         AS fixed_rate_pct,
       fl.float_index || CASE WHEN fl.spread_bps <> 0 THEN ' + ' || fl.spread_bps || 'bp' ELSE '' END AS float_leg,
       t.status,
       t.version,
       (SELECT min(c.payment_date) FROM cashflow c
         WHERE c.trade_id = t.trade_id AND c.status IN ('PROJECTED','FIXED')
           AND c.payment_date >= (SELECT business_date FROM system_date)) AS next_payment_date
  FROM trade t
  JOIN party cp     ON cp.party_id = t.counterparty_id
  JOIN book b       ON b.book_id = t.book_id
  JOIN irs_leg fx   ON fx.trade_id = t.trade_id AND fx.leg_type = 'FIXED'
  JOIN irs_leg fl   ON fl.trade_id = t.trade_id AND fl.leg_type = 'FLOAT';
