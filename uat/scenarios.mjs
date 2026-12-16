// UAT scenarios for the IRS trade lifecycle. Each scenario runs on a fresh
// database loaded with db/schema.sql + db/seed.sql (business date 15-Dec-2026).
// `run` returns { actual, pass }. Wording of expected results comes from the
// acceptance criteria in docs/BRD.md section 8.

const BOOK = (ref, cp, ccy, idx, o = {}) => `SELECT book_irs_trade('${ref}','${o.book ?? (ccy === 'CAD' ? 'RATES-CAD-01' : 'RATES-USD-01')}','${cp}','${o.trader ?? 'TRD_ALEE'}',
  '${o.td ?? '2026-12-15'}','${o.eff ?? '2026-12-17'}','${o.mat ?? '2031-12-17'}', ${o.notional ?? 10000000},'${ccy}', ${o.payFixed ?? true}, ${o.rate ?? 0.035},'${idx}') AS id`;

async function attempt(db, sql, params = []) {
  try { const r = await db.query(sql, params); return { ok: true, rows: r.rows }; }
  catch (e) { return { ok: false, error: e.message }; }
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const tid = async (db, ref) => (await one(db, 'SELECT trade_id FROM trade WHERE trade_ref = $1', [ref])).trade_id;
const status = async (db, ref) => (await one(db, 'SELECT status FROM trade WHERE trade_ref = $1', [ref])).status;
// A rejection passes only if it is refused AND the message is in business language
const businessReject = (r, pattern) => !r.ok && pattern.test(r.error) && !/violates|constraint|duplicate key/i.test(r.error);

export const scenarios = [
  {
    id: 'UAT-01', title: 'Capture a valid USD pay-fixed swap', story: 'US-01', fr: 'FR-01, FR-02, FR-03', role: 'Trader',
    pre: 'NORTHBRIDGE has an ISDA and a USD SSI.',
    steps: ['As trader A. Lee, capture IRS-T01: pay fixed 3.50% vs USD-SOFR, USD 10m, 17-Dec-2026 to 17-Dec-2031.'],
    expected: 'Trade saved as EXECUTED v1 with a UTI, one FIXED leg paid by us, one FLOAT leg paid by NORTHBRIDGE, a full schedule and an EXECUTION audit event.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T01', 'NORTHBRIDGE', 'USD', 'USD-SOFR'));
      if (!r.ok) return { actual: `Rejected: ${r.error}`, pass: false };
      const t = await one(db, `SELECT t.status, t.version, t.uti,
        (SELECT p.short_name FROM irs_leg l JOIN party p ON p.party_id = l.payer_party_id WHERE l.trade_id = t.trade_id AND leg_type='FIXED') fixed_payer,
        (SELECT p.short_name FROM irs_leg l JOIN party p ON p.party_id = l.payer_party_id WHERE l.trade_id = t.trade_id AND leg_type='FLOAT') float_payer,
        (SELECT count(*)::int FROM cashflow c WHERE c.trade_id = t.trade_id) cfs,
        (SELECT string_agg(event_type, ',') FROM lifecycle_event e WHERE e.trade_id = t.trade_id) ev
        FROM trade t WHERE trade_ref = 'IRS-T01'`);
      const pass = t.status === 'EXECUTED' && t.version === 1 && !!t.uti && t.fixed_payer === 'HARBOURFRONT' && t.float_payer === 'NORTHBRIDGE' && t.cfs === 30 && t.ev === 'EXECUTION';
      return { actual: `${t.status} v${t.version}, UTI ${t.uti}, fixed payer ${t.fixed_payer}, float payer ${t.float_payer}, ${t.cfs} cash flows, events: ${t.ev}.`, pass };
    },
  },
  {
    id: 'UAT-02', title: 'Capture a CAD receive-fixed swap with mirrored legs', story: 'US-01', fr: 'FR-02, FR-10', role: 'Trader',
    pre: 'MAPLERIDGE has an ISDA and a CAD SSI.',
    steps: ['Capture IRS-T02: receive fixed 2.95% vs CAD-CORRA, CAD 20m, 5 years.', 'Open the cash-flow schedule.'],
    expected: 'Counterparty pays the FIXED leg and we pay the FLOAT leg; 10 semi-annual fixed and 20 quarterly float periods with no gaps; payment dates on weekdays.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T02', 'MAPLERIDGE', 'CAD', 'CAD-CORRA', { payFixed: false, rate: 0.0295, notional: 20000000 }));
      if (!r.ok) return { actual: `Rejected: ${r.error}`, pass: false };
      const t = await one(db, `SELECT
        (SELECT p.short_name FROM irs_leg l JOIN party p ON p.party_id = l.payer_party_id WHERE l.trade_id = $1 AND leg_type='FIXED') fixed_payer,
        (SELECT count(*)::int FROM cashflow WHERE trade_id = $1 AND leg_no = 1) fixed_n,
        (SELECT count(*)::int FROM cashflow WHERE trade_id = $1 AND leg_no = 2) float_n,
        (SELECT count(*)::int FROM cashflow WHERE trade_id = $1 AND extract(isodow FROM payment_date) > 5) weekend`, [r.rows[0].id]);
      const pass = t.fixed_payer === 'MAPLERIDGE' && t.fixed_n === 10 && t.float_n === 20 && t.weekend === 0;
      return { actual: `Fixed leg payer ${t.fixed_payer}; ${t.fixed_n} fixed and ${t.float_n} float periods; ${t.weekend} weekend payment dates.`, pass };
    },
  },
  {
    id: 'UAT-03', title: 'Reject a counterparty with no ISDA Master Agreement', story: 'US-02', fr: 'FR-04', role: 'Trader',
    pre: 'BLUEHERON has no ISDA on file.',
    steps: ['Capture a CAD swap with BLUEHERON.'],
    expected: 'Booking refused with "No ISDA Master Agreement on file"; no trade saved.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T03', 'BLUEHERON', 'CAD', 'CAD-CORRA'));
      const n = (await one(db, `SELECT count(*)::int n FROM trade WHERE trade_ref = 'IRS-T03'`)).n;
      return { actual: r.ok ? 'Trade was saved.' : `Refused: "${r.error}". Trades saved: ${n}.`, pass: businessReject(r, /No ISDA Master Agreement/) && n === 0 };
    },
  },
  {
    id: 'UAT-04', title: 'Reject a currency with no valid SSI', story: 'US-02', fr: 'FR-05', role: 'Trader',
    pre: 'CEDARPOINT has a USD SSI only.',
    steps: ['Capture a CAD swap with CEDARPOINT.'],
    expected: 'Booking refused with "No valid SSI".',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T04', 'CEDARPOINT', 'CAD', 'CAD-CORRA'));
      return { actual: r.ok ? 'Trade was saved.' : `Refused: "${r.error}".`, pass: businessReject(r, /No valid SSI/) };
    },
  },
  {
    id: 'UAT-05', title: 'Reject a fixed rate outside tolerance', story: 'US-02', fr: 'FR-06', role: 'Trader',
    pre: 'Tolerance band is -5% to 20%.',
    steps: ['Capture a USD swap with a fixed rate of 35%.'],
    expected: 'Booking refused with a tolerance message.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T05', 'NORTHBRIDGE', 'USD', 'USD-SOFR', { rate: 0.35 }));
      return { actual: r.ok ? 'Trade was saved.' : `Refused: "${r.error}".`, pass: businessReject(r, /tolerance/) };
    },
  },
  {
    id: 'UAT-06', title: 'Reject inconsistent dates and a zero notional with a clear message', story: 'US-01', fr: 'FR-01', role: 'Trader',
    pre: 'None.',
    steps: ['Capture a swap whose maturity (01-Dec-2026) is before its effective date (17-Dec-2026).', 'Capture a swap with notional 0.'],
    expected: 'Both refused with a business message naming the field (not a technical database error).',
    async run(db) {
      const a = await attempt(db, BOOK('IRS-T06', 'NORTHBRIDGE', 'USD', 'USD-SOFR', { mat: '2026-12-01' }));
      const b = await attempt(db, BOOK('IRS-T06B', 'NORTHBRIDGE', 'USD', 'USD-SOFR', { notional: 0 }));
      return {
        actual: `Dates: ${a.ok ? 'saved' : `"${a.error}"`}. Notional: ${b.ok ? 'saved' : `"${b.error}"`}.`,
        pass: businessReject(a, /maturity/i) && businessReject(b, /notional/i),
      };
    },
  },
  {
    id: 'UAT-07', title: 'Reject a trade date that is not a business day', story: 'US-01', fr: 'FR-01 / BRL-04', role: 'Trader',
    pre: '12-Dec-2026 is a Saturday.',
    steps: ['Capture a swap with trade date 12-Dec-2026 and effective date 14-Dec-2026.'],
    expected: 'Booking refused: trade date must be a business day.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS-T07', 'NORTHBRIDGE', 'USD', 'USD-SOFR', { td: '2026-12-12', eff: '2026-12-14', mat: '2028-12-14' }));
      return { actual: r.ok ? 'Trade was saved with a Saturday trade date.' : `Refused: "${r.error}".`, pass: businessReject(r, /business day/i) };
    },
  },
  {
    id: 'UAT-08', title: 'Reject a duplicate UTI with a clear message', story: 'US-01', fr: 'FR-03', role: 'Trader',
    pre: 'IRS-0007 exists (UTI ends IRS0007).',
    steps: ['Capture a trade with reference IRS0007 (no hyphen).'],
    expected: 'Booking refused with a message that the UTI already exists.',
    async run(db) {
      const r = await attempt(db, BOOK('IRS0007', 'NORTHBRIDGE', 'USD', 'USD-SOFR'));
      return { actual: r.ok ? 'Trade was saved.' : `Refused: "${r.error}".`, pass: businessReject(r, /UTI/) };
    },
  },
  {
    id: 'UAT-09', title: 'Only Middle Office can book an executed trade', story: 'US-03', fr: 'FR-07', role: 'Trader, Middle Office',
    pre: 'IRS-0008 is EXECUTED.',
    steps: ['As trader A. Lee, apply BOOK to IRS-0008.', 'As J. Chen (Middle Office), apply BOOK.'],
    expected: 'Trader is refused (role); Middle Office succeeds and status becomes BOOKED with an EXECUTED → BOOKED audit event.',
    async run(db) {
      const id = await tid(db, 'IRS-0008');
      const a = await attempt(db, `SELECT apply_lifecycle_event($1,'BOOK','TRD_ALEE')`, [id]);
      const b = await attempt(db, `SELECT apply_lifecycle_event($1,'BOOK','MO_JCHEN')`, [id]);
      const ev = await one(db, `SELECT from_status, to_status FROM lifecycle_event WHERE trade_id = $1 ORDER BY event_id DESC LIMIT 1`, [id]);
      const s = await status(db, 'IRS-0008');
      return { actual: `Trader: ${a.ok ? 'allowed' : `refused ("${a.error}")`}. Middle Office: ${b.ok ? 'allowed' : b.error}. Status ${s}; last event ${ev.from_status} → ${ev.to_status}.`,
        pass: !a.ok && /Role TRADER/.test(a.error) && b.ok && s === 'BOOKED' && ev.from_status === 'EXECUTED' };
    },
  },
  {
    id: 'UAT-10', title: 'Send a confirmation', story: 'US-04', fr: 'FR-08', role: 'Middle Office',
    pre: 'IRS-0012 is BOOKED.',
    steps: ['Apply SEND_CONFIRMATION to IRS-0012.'],
    expected: 'Trade PENDING_CONFIRMATION; confirmation record SENT for version 1 with FpML message ID FPML-IRS-0012-V1.',
    async run(db) {
      const id = await tid(db, 'IRS-0012');
      const r = await attempt(db, `SELECT apply_lifecycle_event($1,'SEND_CONFIRMATION','MO_JCHEN')`, [id]);
      if (!r.ok) return { actual: r.error, pass: false };
      const c = await one(db, `SELECT status, trade_version, fpml_message_id FROM confirmation WHERE trade_id = $1`, [id]);
      const s = await status(db, 'IRS-0012');
      return { actual: `Trade ${s}; confirmation ${c.status} v${c.trade_version} ${c.fpml_message_id}.`,
        pass: s === 'PENDING_CONFIRMATION' && c.status === 'SENT' && c.trade_version === 1 && c.fpml_message_id === 'FPML-IRS-0012-V1' };
    },
  },
  {
    id: 'UAT-11', title: 'Record a counterparty match', story: 'US-04', fr: 'FR-08', role: 'Middle Office',
    pre: 'IRS-0006 is PENDING_CONFIRMATION.',
    steps: ['Apply CONFIRMATION_MATCHED to IRS-0006.'],
    expected: 'Trade CONFIRMED; confirmation MATCHED with a response time.',
    async run(db) {
      const id = await tid(db, 'IRS-0006');
      const r = await attempt(db, `SELECT apply_lifecycle_event($1,'CONFIRMATION_MATCHED','MO_JCHEN')`, [id]);
      if (!r.ok) return { actual: r.error, pass: false };
      const c = await one(db, `SELECT status, response_ts IS NOT NULL AS has_ts FROM confirmation WHERE trade_id = $1`, [id]);
      const s = await status(db, 'IRS-0006');
      return { actual: `Trade ${s}; confirmation ${c.status}, response time recorded: ${c.has_ts}.`, pass: s === 'CONFIRMED' && c.status === 'MATCHED' && c.has_ts };
    },
  },
  {
    id: 'UAT-12', title: 'Resolve a fixed-rate break: amend, re-send, match', story: 'US-05', fr: 'FR-08, FR-15', role: 'Middle Office',
    pre: 'IRS-0007 is DISPUTED (client 3.125%, booked 3.150%).',
    steps: ['Amend the fixed rate to 3.125%.', 'Send the confirmation again.', 'Record the match.'],
    expected: 'Version 2; all fixed cash flows at 3.125%; first confirmation SUPERSEDED, second MATCHED for v2; trade CONFIRMED; audit shows old and new rate.',
    async run(db) {
      const id = await tid(db, 'IRS-0007');
      for (const sql of [`SELECT amend_fixed_rate($1, 0.03125, 'MO_JCHEN', 'Agreed rate per chat log')`,
        `SELECT apply_lifecycle_event($1,'SEND_CONFIRMATION','MO_JCHEN')`, `SELECT apply_lifecycle_event($1,'CONFIRMATION_MATCHED','MO_JCHEN')`]) {
        const r = await attempt(db, sql, [id]);
        if (!r.ok) return { actual: r.error, pass: false };
      }
      const t = await one(db, `SELECT status, version,
        (SELECT string_agg(DISTINCT rate::text, ',') FROM cashflow WHERE trade_id = $1 AND leg_no = 1) rates,
        (SELECT string_agg(status || ' v' || trade_version, ', ' ORDER BY confirmation_id) FROM confirmation WHERE trade_id = $1) confs,
        (SELECT details->>'old' || ' → ' || (details->>'new') FROM lifecycle_event WHERE trade_id = $1 AND event_type = 'AMEND') amend
        FROM trade WHERE trade_id = $1`, [id]);
      return { actual: `${t.status} v${t.version}; fixed rates ${t.rates}; confirmations: ${t.confs}; amend ${t.amend}.`,
        pass: t.status === 'CONFIRMED' && t.version === 2 && Number(t.rates) === 0.03125 && t.confs === 'SUPERSEDED v1, MATCHED v2' };
    },
  },
  {
    id: 'UAT-13', title: 'Cancel only before confirmation', story: 'US-09', fr: 'FR-07 / BRL-02', role: 'Trader',
    pre: 'IRS-0012 is BOOKED; IRS-0010 is CONFIRMED.',
    steps: ['Cancel IRS-0012.', 'Try to cancel IRS-0010.'],
    expected: 'IRS-0012 CANCELLED with all cash flows cancelled; IRS-0010 refused (not allowed when CONFIRMED).',
    async run(db) {
      const a = await attempt(db, `SELECT apply_lifecycle_event($1,'CANCEL','TRD_ALEE','{"reason":"UAT"}')`, [await tid(db, 'IRS-0012')]);
      const b = await attempt(db, `SELECT apply_lifecycle_event($1,'CANCEL','TRD_MSINGH')`, [await tid(db, 'IRS-0010')]);
      const open = (await one(db, `SELECT count(*)::int n FROM cashflow c JOIN trade t USING (trade_id) WHERE t.trade_ref = 'IRS-0012' AND c.status <> 'CANCELLED'`)).n;
      return { actual: `IRS-0012: ${a.ok ? await status(db, 'IRS-0012') : a.error}, ${open} open cash flows. IRS-0010: ${b.ok ? 'cancelled' : `refused ("${b.error}")`}.`,
        pass: a.ok && open === 0 && !b.ok && /not allowed when trade is CONFIRMED/.test(b.error) };
    },
  },
  {
    id: 'UAT-14', title: 'Confirmation ageing flags T+1 breaches', story: 'US-06', fr: 'FR-09', role: 'Middle Office manager',
    pre: 'Business date 15-Dec-2026.',
    steps: ['Run query Q2 (unconfirmed trades and ageing).'],
    expected: 'IRS-0006 (traded 11-Dec) shows 2 business days and BREACH; IRS-0007 shows 3 and BREACH with the break detail; trades from today show OK.',
    async run(db, queries) {
      const q = queries.find((x) => x.name.startsWith('Q2'));
      const rows = (await db.query(q.sql)).rows;
      const by = Object.fromEntries(rows.map((r) => [r.trade_ref, r]));
      const txt = rows.map((r) => `${r.trade_ref} ${r.business_days_outstanding}d ${r.t_plus_1_check}`).join('; ');
      return { actual: txt, pass: by['IRS-0006']?.business_days_outstanding == 2 && by['IRS-0006']?.t_plus_1_check === 'BREACH'
        && by['IRS-0007']?.business_days_outstanding == 3 && !!by['IRS-0007']?.break_detail && by['IRS-0012']?.t_plus_1_check === 'OK' };
    },
  },
  {
    id: 'UAT-15', title: 'End of day activates a forward-starting trade and is safe to re-run', story: 'US-07', fr: 'FR-11', role: 'Operations',
    pre: 'IRS-0010 is CONFIRMED with effective date 17-Dec-2026.',
    steps: ['Run end of day for 16-Dec and 17-Dec (roll date twice).', 'Run end of day for 17-Dec again.'],
    expected: 'IRS-0010 LIVE on 17-Dec with its first floating rate fixed; second run creates no new settlements or events.',
    async run(db) {
      await db.query('SELECT roll_business_date()'); await db.query('SELECT roll_business_date()');
      const id = await tid(db, 'IRS-0010');
      const before = await one(db, `SELECT (SELECT count(*)::int FROM settlement) s, (SELECT count(*)::int FROM lifecycle_event) e`);
      await db.query(`SELECT run_end_of_day('2026-12-17')`);
      const after = await one(db, `SELECT (SELECT count(*)::int FROM settlement) s, (SELECT count(*)::int FROM lifecycle_event) e`);
      const fixed = (await one(db, `SELECT status FROM cashflow WHERE trade_id = $1 AND leg_no = 2 AND period_no = 1`, [id])).status;
      const s = await status(db, 'IRS-0010');
      return { actual: `IRS-0010 ${s}, first float period ${fixed}. Settlements ${before.s} → ${after.s}, events ${before.e} → ${after.e}.`,
        pass: s === 'LIVE' && fixed === 'FIXED' && before.s === after.s && before.e === after.e };
    },
  },
  {
    id: 'UAT-16', title: 'Repair a payment that failed for lack of an SSI', story: 'US-08', fr: 'FR-13', role: 'Operations',
    pre: 'IRS-0003 05-Nov-2026 payment is FAILED (SSI gap).',
    steps: ['Check the settlement exceptions report (Q6).', 'As R. Diaz, re-instruct the payment.', 'Run end of day.'],
    expected: 'Q6 lists the failure; after re-instruction it is PENDING with the new SSI and a SETTLEMENT_REPAIR event; after end of day it is SETTLED.',
    async run(db, queries) {
      const q6 = (await db.query(queries.find((x) => x.name.startsWith('Q6')).sql)).rows;
      const f = await one(db, `SELECT settlement_id FROM settlement WHERE status = 'FAILED'`);
      const r = await attempt(db, `SELECT reinstruct_settlement($1, 'OPS_RDIAZ')`, [f.settlement_id]);
      if (!r.ok) return { actual: r.error, pass: false };
      const mid = await one(db, `SELECT s.status, x.account_ref FROM settlement s JOIN ssi x USING (ssi_id) WHERE settlement_id = $1`, [f.settlement_id]);
      await db.query('SELECT roll_business_date()');
      const end = await one(db, `SELECT status FROM settlement WHERE settlement_id = $1`, [f.settlement_id]);
      return { actual: `Q6 rows: ${q6.length} (${q6[0]?.trade_ref}). After repair: ${mid.status} via ${mid.account_ref}. After EOD: ${end.status}.`,
        pass: q6.length === 1 && mid.status === 'PENDING' && mid.account_ref === 'GL-CAD-990011' && end.status === 'SETTLED' };
    },
  },
  {
    id: 'UAT-17', title: 'Use the SSI in force on the value date, even if it changed after the payment was built', story: 'US-08', fr: 'FR-11, BRL-09', role: 'Operations',
    pre: 'IRS-0004 has a settlement for 18-Dec-2026 already built. ATLASFREIGHT then sends new USD SSIs effective 17-Dec-2026.',
    steps: ['Reference data closes the old ATLASFREIGHT USD SSI on 16-Dec and adds a new one from 17-Dec.', 'Run end of day to 18-Dec.'],
    expected: 'The 18-Dec payment settles to the new account AF-USD-NEW-777.',
    async run(db) {
      await db.query(`UPDATE ssi SET valid_to = '2026-12-16' WHERE account_ref = 'AF-USD-551234'`);
      await db.query(`INSERT INTO ssi(party_id, currency, bank_bic, account_ref, valid_from)
        SELECT party_id, 'USD', 'DEMOUS55XXX', 'AF-USD-NEW-777', '2026-12-17' FROM party WHERE short_name = 'ATLASFREIGHT'`);
      for (let i = 0; i < 3; i++) await db.query('SELECT roll_business_date()');
      const s = await one(db, `SELECT s.status, x.account_ref FROM settlement s JOIN trade t USING (trade_id) LEFT JOIN ssi x USING (ssi_id)
        WHERE t.trade_ref = 'IRS-0004' AND s.value_date = '2026-12-18'`);
      return { actual: `Settlement ${s.status} via ${s.account_ref}.`, pass: s.status === 'SETTLED' && s.account_ref === 'AF-USD-NEW-777' };
    },
  },
  {
    id: 'UAT-18', title: 'Early termination cancels future flows and books the unwind fee', story: 'US-09', fr: 'FR-07, FR-11', role: 'Trader, Operations',
    pre: 'IRS-0002 is LIVE.',
    steps: ['As trader M. Singh, apply EARLY_TERMINATION to IRS-0002 with an unwind fee of 250,000 we pay.'],
    expected: 'Trade TERMINATED; no open cash flows after today; a settlement of -250,000 USD for the fee exists for Operations to pay.',
    async run(db) {
      const id = await tid(db, 'IRS-0002');
      const r = await attempt(db, `SELECT apply_lifecycle_event($1,'EARLY_TERMINATION','TRD_MSINGH','{"unwind_fee":250000,"fee_direction":"PAY"}','2026-12-15 12:00-05')`, [id]);
      if (!r.ok) return { actual: r.error, pass: false };
      const t = await one(db, `SELECT status,
        (SELECT count(*)::int FROM cashflow WHERE trade_id = $1 AND payment_date > '2026-12-15' AND status <> 'CANCELLED') open_cf,
        (SELECT string_agg(net_amount::text || ' ' || status, ',') FROM settlement WHERE trade_id = $1 AND value_date >= '2026-12-15') fee
        FROM trade WHERE trade_id = $1`, [id]);
      return { actual: `${t.status}; ${t.open_cf} open future cash flows; fee settlement: ${t.fee ?? 'none'}.`,
        pass: t.status === 'TERMINATED' && t.open_cf === 0 && /^-250000\.00 /.test(t.fee ?? '') };
    },
  },
  {
    id: 'UAT-19', title: 'A trade matures after its final payment', story: 'US-07', fr: 'FR-11', role: 'Operations',
    pre: 'IRS-0011 matures 17-Dec-2026; final payment INSTRUCTED.',
    steps: ['Run end of day to 17-Dec-2026.', 'Run the data-quality checks (Q11).'],
    expected: 'Final payment SETTLED, IRS-0011 MATURED with a MATURITY event, every data-quality rule returns 0.',
    async run(db, queries) {
      await db.query('SELECT roll_business_date()'); await db.query('SELECT roll_business_date()');
      const s = await status(db, 'IRS-0011');
      const last = await one(db, `SELECT s.status FROM settlement s JOIN trade t USING (trade_id) WHERE t.trade_ref='IRS-0011' ORDER BY value_date DESC LIMIT 1`);
      const dq = (await db.query(queries.find((x) => x.name.startsWith('Q11')).sql)).rows;
      const breaks = dq.reduce((a, r) => a + Number(r.breaks), 0);
      return { actual: `IRS-0011 ${s}; final payment ${last.status}; data-quality breaks ${breaks}.`, pass: s === 'MATURED' && last.status === 'SETTLED' && breaks === 0 };
    },
  },
  {
    id: 'UAT-20', title: 'Audit trail cannot be bypassed or edited', story: 'US-10', fr: 'FR-12', role: 'Auditor',
    pre: 'Any trade.',
    steps: ['Try UPDATE trade SET status = CONFIRMED directly.', 'Try to update and delete audit events.'],
    expected: 'All three refused; audit event count unchanged.',
    async run(db) {
      const n0 = (await one(db, 'SELECT count(*)::int n FROM lifecycle_event')).n;
      const a = await attempt(db, `UPDATE trade SET status = 'CONFIRMED' WHERE trade_ref = 'IRS-0012'`);
      const b = await attempt(db, `UPDATE lifecycle_event SET actor_id = 'SYSTEM'`);
      const c = await attempt(db, `DELETE FROM lifecycle_event`);
      const n1 = (await one(db, 'SELECT count(*)::int n FROM lifecycle_event')).n;
      return { actual: `Direct status update ${a.ok ? 'ALLOWED' : 'refused'}; audit update ${b.ok ? 'ALLOWED' : 'refused'}; audit delete ${c.ok ? 'ALLOWED' : 'refused'}; events ${n0} → ${n1}.`,
        pass: !a.ok && !b.ok && !c.ok && n0 === n1 };
    },
  },
];
