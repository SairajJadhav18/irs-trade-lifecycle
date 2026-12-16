-- =====================================================================
-- Sample business queries for the IRS trade lifecycle model.
-- Each block starts with "-- @name:" so the web demo can list them.
-- =====================================================================
SET search_path TO irs, public;

-- @name: Q1 Trade blotter
-- @desc: Every trade with direction, rates, status and next payment date (FR-14).
SELECT trade_ref, counterparty, book, trade_date, maturity_date, currency,
       to_char(notional, 'FM999,999,999,990') AS notional,
       direction, fixed_rate_pct, float_leg, status, next_payment_date
  FROM v_trade_blotter
 ORDER BY trade_date DESC, trade_ref;

-- @name: Q2 Unconfirmed trades and ageing
-- @desc: Trades not yet confirmed, ageing in business days since execution. Flags breaches of a T+1 confirmation target (FR-09).
SELECT t.trade_ref, cp.short_name AS counterparty, t.status,
       t.trade_date,
       (SELECT count(*) FROM generate_series(t.trade_date + 1, sd.business_date, interval '1 day') d
         WHERE extract(isodow FROM d) < 6)                 AS business_days_outstanding,
       CASE WHEN (SELECT count(*) FROM generate_series(t.trade_date + 1, sd.business_date, interval '1 day') d
                   WHERE extract(isodow FROM d) < 6) > 1
            THEN 'BREACH' ELSE 'OK' END                    AS t_plus_1_check,
       c.break_field, c.break_detail
  FROM trade t
  JOIN party cp ON cp.party_id = t.counterparty_id
  CROSS JOIN system_date sd
  LEFT JOIN LATERAL (SELECT * FROM confirmation c WHERE c.trade_id = t.trade_id
                      ORDER BY confirmation_id DESC LIMIT 1) c ON true
 WHERE t.status IN ('EXECUTED','BOOKED','PENDING_CONFIRMATION','DISPUTED')
 ORDER BY business_days_outstanding DESC, t.trade_ref;

-- @name: Q3 Lifecycle audit trail for one trade
-- @desc: Full, ordered event history for IRS-0007 (change the trade_ref to see another). Supports FR-12 audit requirement.
SELECT e.event_ts, e.event_type, e.from_status, e.to_status,
       u.full_name AS actor, e.details
  FROM lifecycle_event e
  JOIN trade t    ON t.trade_id = e.trade_id
  JOIN app_user u ON u.user_id = e.actor_id
 WHERE t.trade_ref = 'IRS-0007'
 ORDER BY e.event_ts, e.event_id;

-- @name: Q4 Settlement ladder (next 30 days)
-- @desc: Expected net cash by value date and currency, from settlements and fixed/projected cashflows (FR-11).
WITH sd AS (SELECT business_date FROM system_date)
SELECT c.payment_date AS value_date, t.currency, cp.short_name AS counterparty, t.trade_ref,
       sum(CASE WHEN l.receiver_party_id = t.our_party_id THEN c.amount ELSE -c.amount END) AS net_amount,
       bool_and(c.status = 'FIXED') AS amount_final,
       max(s.status) AS settlement_status
  FROM cashflow c
  JOIN irs_leg l USING (trade_id, leg_no)
  JOIN trade t   ON t.trade_id = c.trade_id
  JOIN party cp  ON cp.party_id = t.counterparty_id
  LEFT JOIN settlement s ON s.trade_id = t.trade_id AND s.value_date = c.payment_date AND s.settlement_type = 'COUPON'
  CROSS JOIN sd
 WHERE t.status IN ('LIVE','CONFIRMED')
   AND c.status IN ('FIXED','PROJECTED')
   AND c.payment_date BETWEEN sd.business_date AND sd.business_date + 30
 GROUP BY c.payment_date, t.currency, cp.short_name, t.trade_ref
 ORDER BY value_date, t.trade_ref;

-- @name: Q5 Outstanding notional by counterparty and maturity bucket
-- @desc: Gross notional of open trades, bucketed by remaining tenor. A simple concentration view for Risk.
SELECT cp.short_name AS counterparty, t.currency,
       sum(t.notional) FILTER (WHERE t.maturity_date <= sd.business_date + interval '1 year')  AS "<=1Y",
       sum(t.notional) FILTER (WHERE t.maturity_date >  sd.business_date + interval '1 year'
                                 AND t.maturity_date <= sd.business_date + interval '5 years') AS "1Y-5Y",
       sum(t.notional) FILTER (WHERE t.maturity_date >  sd.business_date + interval '5 years') AS ">5Y",
       sum(t.notional) AS total_notional,
       count(*)        AS trades
  FROM trade t
  JOIN party cp ON cp.party_id = t.counterparty_id
  CROSS JOIN system_date sd
 WHERE t.status NOT IN ('MATURED','TERMINATED','CANCELLED')
 GROUP BY cp.short_name, t.currency
 ORDER BY total_notional DESC;

-- @name: Q6 Settlement exceptions
-- @desc: Failed or overdue settlements with the SSI in force, for the Operations exception queue (FR-13).
SELECT t.trade_ref, cp.short_name AS counterparty, s.settlement_type, s.value_date, s.currency,
       s.net_amount, s.direction, s.status, s.fail_reason,
       (SELECT string_agg(ssi.account_ref || ' (' || ssi.valid_from || ' to ' || coalesce(ssi.valid_to::text, 'open') || ')', '; ')
          FROM ssi WHERE ssi.party_id = t.counterparty_id AND ssi.currency = s.currency) AS ssis_on_file
  FROM settlement s
  JOIN trade t  ON t.trade_id = s.trade_id
  JOIN party cp ON cp.party_id = t.counterparty_id
  CROSS JOIN system_date sd
 WHERE s.status = 'FAILED'
    OR (s.status IN ('PENDING','INSTRUCTED') AND s.value_date < sd.business_date)
 ORDER BY s.value_date;

-- @name: Q7 Trades maturing in the next 90 days
-- @desc: Upcoming maturities so Operations can prepare final payments.
SELECT trade_ref, counterparty, currency, notional, direction, maturity_date,
       maturity_date - (SELECT business_date FROM system_date) AS days_to_maturity, status
  FROM v_trade_blotter
 WHERE status IN ('LIVE','CONFIRMED')
   AND maturity_date <= (SELECT business_date FROM system_date) + 90
 ORDER BY maturity_date;

-- @name: Q8 Cashflow schedule for one trade
-- @desc: Both legs of IRS-0004 with rate, accrual fraction, amount and status (FR-10).
SELECT c.leg_no, l.leg_type, c.period_no, c.period_start, c.period_end, c.payment_date,
       round(c.rate * 100, 4) AS rate_pct, c.year_fraction, c.amount, c.status
  FROM cashflow c
  JOIN irs_leg l USING (trade_id, leg_no)
  JOIN trade t   ON t.trade_id = c.trade_id
 WHERE t.trade_ref = 'IRS-0004'
 ORDER BY c.payment_date, c.leg_no;

-- @name: Q9 Realised P&L from coupon settlements
-- @desc: Net coupons received minus paid per trade, settled cash only.
SELECT t.trade_ref, cp.short_name AS counterparty, t.currency, t.status,
       count(*)                                         AS settlements,
       sum(s.net_amount) FILTER (WHERE s.net_amount > 0) AS received,
       sum(s.net_amount) FILTER (WHERE s.net_amount < 0) AS paid,
       sum(s.net_amount)                                AS net_coupon_cash
  FROM settlement s
  JOIN trade t  ON t.trade_id = s.trade_id
  JOIN party cp ON cp.party_id = t.counterparty_id
 WHERE s.status = 'SETTLED' AND s.settlement_type = 'COUPON'
 GROUP BY t.trade_ref, cp.short_name, t.currency, t.status
 ORDER BY t.trade_ref;

-- @name: Q10 Status pipeline and STP rate
-- @desc: Trades per status, plus the share confirmed electronically on the first attempt (straight-through processing).
SELECT status, count(*) AS trades, sum(notional) AS notional
  FROM trade GROUP BY status
UNION ALL
SELECT 'STP rate (first-time electronic match) %',
       round(100.0 * count(*) FILTER (WHERE first_ok) / NULLIF(count(*), 0), 1), NULL
  FROM (SELECT t.trade_id,
               bool_and(c.status = 'MATCHED' AND c.method = 'ELECTRONIC') AS first_ok
          FROM trade t
          JOIN LATERAL (SELECT * FROM confirmation c WHERE c.trade_id = t.trade_id
                         ORDER BY confirmation_id LIMIT 1) c ON true
         GROUP BY t.trade_id) x;

-- @name: Q11 Data quality checks
-- @desc: Each row is a rule that must return 0 breaks. Used by the automated tests (NFR-05).
SELECT 'DQ1 trade without exactly one FIXED and one FLOAT leg' AS rule, count(*) AS breaks
  FROM trade t
 WHERE (SELECT count(*) FILTER (WHERE leg_type = 'FIXED') FROM irs_leg l WHERE l.trade_id = t.trade_id) <> 1
    OR (SELECT count(*) FILTER (WHERE leg_type = 'FLOAT') FROM irs_leg l WHERE l.trade_id = t.trade_id) <> 1
UNION ALL
SELECT 'DQ2 legs do not mirror payer/receiver', count(*)
  FROM irs_leg a JOIN irs_leg b ON a.trade_id = b.trade_id AND a.leg_no = 1 AND b.leg_no = 2
 WHERE a.payer_party_id <> b.receiver_party_id OR a.receiver_party_id <> b.payer_party_id
UNION ALL
SELECT 'DQ3 trade status differs from last audit event', count(*)
  FROM trade t
 WHERE t.status <> (SELECT e.to_status FROM lifecycle_event e WHERE e.trade_id = t.trade_id
                     ORDER BY e.event_ts DESC, e.event_id DESC LIMIT 1)
UNION ALL
SELECT 'DQ4 settled amount differs from its cashflows', count(*)
  FROM settlement s
 WHERE s.status = 'SETTLED' AND s.settlement_type = 'COUPON'
   AND s.net_amount <> (SELECT sum(CASE WHEN l.receiver_party_id = t.our_party_id THEN c.amount ELSE -c.amount END)
                          FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) JOIN trade t ON t.trade_id = c.trade_id
                         WHERE c.trade_id = s.trade_id AND c.payment_date = s.value_date AND c.status = 'SETTLED')
UNION ALL
SELECT 'DQ5 matured trade with unsettled cashflows', count(*)
  FROM trade t
 WHERE t.status = 'MATURED'
   AND EXISTS (SELECT 1 FROM cashflow c WHERE c.trade_id = t.trade_id AND c.status IN ('PROJECTED','FIXED'))
UNION ALL
SELECT 'DQ6 live/confirmed trade without matched confirmation', count(*)
  FROM trade t
 WHERE t.status IN ('CONFIRMED','LIVE','MATURED')
   AND NOT EXISTS (SELECT 1 FROM confirmation c WHERE c.trade_id = t.trade_id AND c.status = 'MATCHED')
UNION ALL
SELECT 'DQ7 schedule gap or overlap within a leg', count(*)
  FROM (SELECT period_start, lag(period_end) OVER (PARTITION BY trade_id, leg_no ORDER BY period_no) AS prev_end
          FROM cashflow) x
 WHERE prev_end IS NOT NULL AND prev_end <> period_start;
