-- =====================================================================
-- Reference data + sample trades for the IRS trade lifecycle model
-- All parties, LEIs, BICs, accounts and rates are FICTIONAL / ILLUSTRATIVE.
-- Run after schema.sql.
-- =====================================================================
SET search_path TO irs, public;

-- ---------------------------------------------------------------------
-- Static reference data
-- ---------------------------------------------------------------------
INSERT INTO system_date(business_date) VALUES ('2026-12-15');

INSERT INTO trade_status(status, description, is_terminal) VALUES
 ('EXECUTED',             'Agreed with counterparty; not yet validated in the booking system', false),
 ('BOOKED',               'Captured and validated by Middle Office',                             false),
 ('PENDING_CONFIRMATION', 'Confirmation sent; awaiting counterparty match',                      false),
 ('DISPUTED',             'Counterparty disagrees with one or more economic terms',              false),
 ('CONFIRMED',            'Terms matched with counterparty; legally confirmed',                  false),
 ('LIVE',                 'Effective date reached; resets and payments in progress',             false),
 ('MATURED',              'All payments settled and maturity date reached',                      true),
 ('TERMINATED',           'Ended early by mutual agreement (unwind)',                            true),
 ('CANCELLED',            'Booked in error or withdrawn before confirmation',                    true);

INSERT INTO lifecycle_event_type(event_type, description, target_status, allowed_role) VALUES
 ('EXECUTION',             'Trade executed by the trader',                              'EXECUTED',             'TRADER'),
 ('BOOK',                  'Middle Office validates and books the trade',              'BOOKED',               'MIDDLE_OFFICE'),
 ('AMEND',                 'Economic or static data amended (new trade version)',       NULL,                   'MIDDLE_OFFICE'),
 ('SEND_CONFIRMATION',     'Confirmation (FpML) sent to counterparty / platform',       'PENDING_CONFIRMATION', 'MIDDLE_OFFICE'),
 ('CONFIRMATION_MATCHED',  'Counterparty affirmed; all terms match',                    'CONFIRMED',            'MIDDLE_OFFICE'),
 ('CONFIRMATION_DISPUTED', 'Counterparty rejected; break recorded',                     'DISPUTED',             'MIDDLE_OFFICE'),
 ('ACTIVATE',              'Effective date reached',                                    'LIVE',                 'SYSTEM'),
 ('RATE_RESET',            'Floating rate fixed for a period',                          NULL,                   'SYSTEM'),
 ('SETTLEMENT',            'Net coupon payment settled',                                NULL,                   'OPERATIONS'),
 ('SETTLEMENT_REPAIR',     'Failed payment re-instructed with corrected SSI',          NULL,                   'OPERATIONS'),
 ('EARLY_TERMINATION',     'Trade unwound before maturity',                             'TERMINATED',           'TRADER'),
 ('MATURITY',              'Final payment settled at maturity',                         'MATURED',              'SYSTEM'),
 ('CANCEL',                'Trade cancelled before confirmation',                       'CANCELLED',            'TRADER');

INSERT INTO allowed_transition(from_status, event_type) VALUES
 ('EXECUTED',             'BOOK'),
 ('EXECUTED',             'AMEND'),
 ('EXECUTED',             'CANCEL'),
 ('BOOKED',               'AMEND'),
 ('BOOKED',               'SEND_CONFIRMATION'),
 ('BOOKED',               'CANCEL'),
 ('PENDING_CONFIRMATION', 'CONFIRMATION_MATCHED'),
 ('PENDING_CONFIRMATION', 'CONFIRMATION_DISPUTED'),
 ('PENDING_CONFIRMATION', 'CANCEL'),
 ('DISPUTED',             'AMEND'),
 ('DISPUTED',             'SEND_CONFIRMATION'),
 ('DISPUTED',             'CANCEL'),
 ('CONFIRMED',            'ACTIVATE'),
 ('CONFIRMED',            'EARLY_TERMINATION'),
 ('LIVE',                 'RATE_RESET'),
 ('LIVE',                 'SETTLEMENT'),
 ('LIVE',                 'SETTLEMENT_REPAIR'),
 ('LIVE',                 'EARLY_TERMINATION'),
 ('LIVE',                 'MATURITY');

INSERT INTO party(lei, legal_name, short_name, party_type, jurisdiction, is_internal) VALUES
 ('DEMO00HARBOURFRNT001', 'Harbourfront Markets Ltd. (fictional dealer, "us")', 'HARBOURFRONT', 'INTERNAL',      'CA', true),
 ('DEMO00NORTHBRIDGE002', 'Northbridge Capital Partners LLC',                   'NORTHBRIDGE',  'DEALER',        'US', false),
 ('DEMO00MAPLERIDGEP003', 'Maple Ridge Public Pension Plan',                    'MAPLERIDGE',   'PENSION_FUND',  'CA', false),
 ('DEMO00GRANITELIFE004', 'Granite Life Assurance Co.',                         'GRANITELIFE',  'INSURER',       'CA', false),
 ('DEMO00ATLASFREIGH005', 'Atlas Freight & Logistics Corp.',                    'ATLASFREIGHT', 'CORPORATE',     'US', false),
 ('DEMO00CEDARPOINTA006', 'Cedar Point Asset Management Inc.',                  'CEDARPOINT',   'ASSET_MANAGER', 'CA', false),
 ('DEMO00BLUEHERONEN007', 'Blue Heron Energy Ltd.',                             'BLUEHERON',    'CORPORATE',     'CA', false);

INSERT INTO legal_agreement(counterparty_id, agreement_type, has_csa, governing_law, signed_date)
SELECT party_id, a.t, a.csa, a.law, a.d::date
  FROM party p JOIN (VALUES
       ('NORTHBRIDGE',  'ISDA_2002', true,  'NEW_YORK', '2015-06-01'),
       ('MAPLERIDGE',   'ISDA_2002', true,  'ONTARIO',  '2017-02-14'),
       ('GRANITELIFE',  'ISDA_2002', true,  'ONTARIO',  '2018-09-03'),
       ('ATLASFREIGHT', 'ISDA_1992', false, 'NEW_YORK', '2012-11-20'),
       ('CEDARPOINT',   'ISDA_2002', true,  'ONTARIO',  '2020-01-10')
     ) a(sn, t, csa, law, d) ON a.sn = p.short_name;
-- BLUEHERON deliberately has no ISDA: booking a trade with them must fail (FR-04).

INSERT INTO ssi(party_id, currency, bank_bic, account_ref, valid_from, valid_to)
SELECT party_id, s.ccy, s.bic, s.acct, s.vf::date, s.vt::date
  FROM party p JOIN (VALUES
       ('NORTHBRIDGE',  'USD', 'DEMOUS33XXX', 'NB-USD-000123',  '2015-01-01', NULL),
       ('MAPLERIDGE',   'CAD', 'DEMOCATTXXX', 'MR-CAD-004455',  '2017-01-01', NULL),
       ('GRANITELIFE',  'CAD', 'DEMOCATTXXX', 'GL-CAD-778899',  '2018-01-01', '2026-10-31'),
       ('GRANITELIFE',  'CAD', 'DEMOCAT2XXX', 'GL-CAD-990011',  '2026-12-01', NULL),
       ('ATLASFREIGHT', 'USD', 'DEMOUS44XXX', 'AF-USD-551234',  '2012-01-01', NULL),
       ('CEDARPOINT',   'USD', 'DEMOUS33XXX', 'CP-USD-220033',  '2020-01-01', NULL),
       ('BLUEHERON',    'CAD', 'DEMOCATTXXX', 'BH-CAD-101010',  '2021-01-01', NULL)
     ) s(sn, ccy, bic, acct, vf, vt) ON s.sn = p.short_name;
-- GRANITELIFE has an SSI gap for November 2026: a payment that month fails (exception demo).
-- CEDARPOINT has no CAD SSI: booking a CAD trade with them must fail (FR-05).

INSERT INTO book(book_code, desk) VALUES
 ('RATES-CAD-01', 'Canadian Rates Trading'),
 ('RATES-USD-01', 'US Rates Trading'),
 ('CORP-HEDGE',   'Corporate Derivatives Sales');

INSERT INTO app_user(user_id, full_name, role) VALUES
 ('TRD_ALEE',  'A. Lee (trader)',            'TRADER'),
 ('TRD_MSINGH','M. Singh (trader)',          'TRADER'),
 ('MO_JCHEN',  'J. Chen (middle office)',    'MIDDLE_OFFICE'),
 ('OPS_RDIAZ', 'R. Diaz (operations)',       'OPERATIONS'),
 ('RISK_KOKO', 'K. Okonkwo (risk)',          'RISK'),
 ('SYSTEM',    'Batch / system',             'SYSTEM');

-- ---------------------------------------------------------------------
-- Illustrative monthly index fixings, interpolated between anchor points.
-- Shaped like the 2021-2026 rate cycle but NOT actual published rates.
-- ---------------------------------------------------------------------
WITH anchors(idx, d, r) AS (VALUES
  ('USD-SOFR','2020-12-01'::date,0.0008),('USD-SOFR','2022-02-01',0.0005),('USD-SOFR','2022-04-01',0.0030),
  ('USD-SOFR','2022-07-01',0.0155),('USD-SOFR','2022-10-01',0.0305),('USD-SOFR','2022-12-01',0.0430),
  ('USD-SOFR','2023-03-01',0.0480),('USD-SOFR','2023-08-01',0.0531),('USD-SOFR','2024-08-01',0.0533),
  ('USD-SOFR','2024-10-01',0.0485),('USD-SOFR','2024-12-01',0.0430),('USD-SOFR','2025-09-01',0.0430),
  ('USD-SOFR','2025-11-01',0.0390),('USD-SOFR','2027-01-01',0.0365),
  ('CAD-CORRA','2020-12-01',0.0020),('CAD-CORRA','2022-02-01',0.0020),('CAD-CORRA','2022-04-01',0.0095),
  ('CAD-CORRA','2022-07-01',0.0245),('CAD-CORRA','2022-10-01',0.0370),('CAD-CORRA','2022-12-01',0.0425),
  ('CAD-CORRA','2023-02-01',0.0450),('CAD-CORRA','2023-07-01',0.0500),('CAD-CORRA','2024-05-01',0.0500),
  ('CAD-CORRA','2024-07-01',0.0450),('CAD-CORRA','2024-10-01',0.0375),('CAD-CORRA','2024-12-01',0.0325),
  ('CAD-CORRA','2025-03-01',0.0275),('CAD-CORRA','2025-11-01',0.0225),('CAD-CORRA','2027-01-01',0.0225)
), seg AS (
  SELECT idx, d AS d0, r AS r0,
         lead(d) OVER (PARTITION BY idx ORDER BY d) AS d1,
         lead(r) OVER (PARTITION BY idx ORDER BY d) AS r1
    FROM anchors
)
INSERT INTO rate_fixing(float_index, fixing_date, rate)
SELECT seg.idx, m::date,
       round(r0 + (r1 - r0) * ((m::date - d0)::numeric / (d1 - d0)), 6)
  FROM seg
  CROSS JOIN LATERAL generate_series(d0, d1 - 1, interval '1 month') m
 WHERE d1 IS NOT NULL;

-- ---------------------------------------------------------------------
-- Sample trades. Each one is driven through the lifecycle engine with
-- realistic timestamps, so the audit trail reads like production history.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t int;
BEGIN
    -- IRS-0001: 5Y CAD receive-fixed with a pension fund. Fully MATURED in Mar 2026.
    t := book_irs_trade('IRS-0001','RATES-CAD-01','MAPLERIDGE','TRD_ALEE',
          '2021-03-10','2021-03-12','2026-03-12', 50000000,'CAD', false, 0.0085,'CAD-CORRA',
          0, 6, 3, '30/360', 'ACT/365F', '2021-03-10 14:32-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2021-03-10 15:05-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{"platform":"DEMO-MATCH"}','2021-03-10 15:20-05');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2021-03-11 09:41-05');

    -- IRS-0002: 5Y USD pay-fixed with a dealer. LIVE.
    t := book_irs_trade('IRS-0002','RATES-USD-01','NORTHBRIDGE','TRD_MSINGH',
          '2023-01-17','2023-01-19','2028-01-19', 100000000,'USD', true, 0.0395,'USD-SOFR',
          0, 12, 12, 'ACT/360', 'ACT/360', '2023-01-17 10:02-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2023-01-17 10:30-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{"platform":"DEMO-MATCH"}','2023-01-17 10:45-05');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2023-01-17 16:10-05');

    -- IRS-0003: 10Y CAD receive-fixed with an insurer (liability hedge). LIVE; Nov-2026 payment FAILS (SSI gap).
    t := book_irs_trade('IRS-0003','RATES-CAD-01','GRANITELIFE','TRD_ALEE',
          '2024-06-03','2024-06-05','2034-06-05', 75000000,'CAD', false, 0.0340,'CAD-CORRA',
          0, 6, 1, '30/360', 'ACT/365F', '2024-06-03 11:15-04');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2024-06-03 11:40-04');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{"platform":"DEMO-MATCH"}','2024-06-03 12:00-04');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2024-06-04 10:22-04');

    -- IRS-0004: 3Y USD with a corporate hedging a floating-rate loan (they pay fixed, we receive). LIVE.
    t := book_irs_trade('IRS-0004','CORP-HEDGE','ATLASFREIGHT','TRD_MSINGH',
          '2024-09-16','2024-09-18','2027-09-18', 25000000,'USD', false, 0.0365,'USD-SOFR',
          0, 3, 3, 'ACT/360', 'ACT/360', '2024-09-16 13:47-04');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2024-09-16 14:20-04');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{"method":"PAPER","platform":"EMAIL-PDF"}','2024-09-16 15:00-04');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{"note":"signed PDF received"}','2024-09-19 11:05-04');

    -- IRS-0005: 2Y USD pay-fixed, unwound early in Nov 2023. TERMINATED.
    t := book_irs_trade('IRS-0005','RATES-USD-01','NORTHBRIDGE','TRD_MSINGH',
          '2022-05-02','2022-05-04','2024-05-04', 40000000,'USD', true, 0.0285,'USD-SOFR',
          0, 6, 3, 'ACT/360', 'ACT/360', '2022-05-02 09:55-04');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2022-05-02 10:15-04');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{}','2022-05-02 10:30-04');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2022-05-02 15:45-04');

    -- IRS-0011: 1Y USD maturing in 2 days. LIVE; final payment INSTRUCTED.
    t := book_irs_trade('IRS-0011','RATES-USD-01','NORTHBRIDGE','TRD_MSINGH',
          '2025-12-15','2025-12-17','2026-12-17', 50000000,'USD', false, 0.0375,'USD-SOFR',
          0, 6, 3, 'ACT/360', 'ACT/360', '2025-12-15 10:10-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2025-12-15 10:40-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{}','2025-12-15 11:00-05');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2025-12-15 14:30-05');
END $$;

-- History up to the unwind date of IRS-0005, then unwind it
SELECT run_end_of_day('2023-11-14');
SELECT apply_lifecycle_event((SELECT trade_id FROM trade WHERE trade_ref = 'IRS-0005'),
       'EARLY_TERMINATION', 'TRD_MSINGH',
       '{"unwind_fee": 182500.00, "fee_direction": "RECEIVE", "reason": "Client request"}',
       '2023-11-15 12:00-05');

-- Recent activity (December 2026): trades in every pre-settlement state
DO $$
DECLARE
    t int;
BEGIN
    -- IRS-0010: forward-starting, CONFIRMED, goes LIVE on 17-Dec-2026
    t := book_irs_trade('IRS-0010','RATES-USD-01','CEDARPOINT','TRD_MSINGH',
          '2026-12-08','2026-12-17','2031-12-17', 80000000,'USD', true, 0.0352,'USD-SOFR',
          0, 12, 12, 'ACT/360', 'ACT/360', '2026-12-08 11:20-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2026-12-08 11:45-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{}','2026-12-08 12:05-05');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_MATCHED','MO_JCHEN','{}','2026-12-09 09:30-05');

    -- IRS-0007: confirmation DISPUTED on fixed rate (3.150% vs client 3.125%)
    t := book_irs_trade('IRS-0007','RATES-CAD-01','GRANITELIFE','TRD_ALEE',
          '2026-12-10','2026-12-14','2036-12-14', 30000000,'CAD', false, 0.0315,'CAD-CORRA',
          0, 6, 3, '30/360', 'ACT/365F', '2026-12-10 14:05-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2026-12-10 14:40-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{}','2026-12-10 15:00-05');
    PERFORM apply_lifecycle_event(t,'CONFIRMATION_DISPUTED','MO_JCHEN',
          '{"break_field":"fixed_rate","break_detail":"Counterparty shows 3.125%, we show 3.150%"}',
          '2026-12-11 10:15-05');

    -- IRS-0009: booked against the wrong counterparty, CANCELLED
    t := book_irs_trade('IRS-0009','CORP-HEDGE','ATLASFREIGHT','TRD_MSINGH',
          '2026-12-11','2026-12-15','2029-12-15', 15000000,'USD', false, 0.0360,'USD-SOFR',
          0, 3, 3, 'ACT/360', 'ACT/360', '2026-12-11 09:40-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2026-12-11 10:05-05');
    PERFORM apply_lifecycle_event(t,'CANCEL','TRD_MSINGH',
          '{"reason":"Booked against wrong counterparty; rebooked as IRS-0006"}','2026-12-11 10:30-05');

    -- IRS-0006: confirmation sent yesterday, still unmatched (ageing breach)
    t := book_irs_trade('IRS-0006','RATES-USD-01','CEDARPOINT','TRD_MSINGH',
          '2026-12-11','2026-12-15','2029-12-15', 60000000,'USD', false, 0.0360,'USD-SOFR',
          0, 6, 3, 'ACT/360', 'ACT/360', '2026-12-11 10:35-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2026-12-11 11:00-05');
    PERFORM apply_lifecycle_event(t,'SEND_CONFIRMATION','MO_JCHEN','{}','2026-12-11 11:20-05');

    -- IRS-0012: booked today, confirmation not yet sent
    t := book_irs_trade('IRS-0012','RATES-CAD-01','MAPLERIDGE','TRD_ALEE',
          '2026-12-15','2026-12-17','2033-12-17', 45000000,'CAD', false, 0.0298,'CAD-CORRA',
          0, 6, 3, '30/360', 'ACT/365F', '2026-12-15 10:05-05');
    PERFORM apply_lifecycle_event(t,'BOOK','MO_JCHEN','{}','2026-12-15 10:30-05');

    -- IRS-0008: executed 20 minutes ago, waiting for Middle Office
    t := book_irs_trade('IRS-0008','RATES-CAD-01','MAPLERIDGE','TRD_ALEE',
          '2026-12-15','2026-12-17','2031-12-17', 20000000,'CAD', false, 0.0290,'CAD-CORRA',
          0, 6, 3, '30/360', 'ACT/365F', '2026-12-15 14:40-05');
END $$;

-- Bring every live trade up to today's business date
SELECT run_end_of_day((SELECT business_date FROM system_date));
