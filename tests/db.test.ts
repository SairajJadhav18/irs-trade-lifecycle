import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseNamedQueries } from '../web/src/sqlsplit';

const root = resolve(__dirname, '..');
const schema = readFileSync(resolve(root, 'db/schema.sql'), 'utf8');
const seed = readFileSync(resolve(root, 'db/seed.sql'), 'utf8');
const queries = parseNamedQueries(readFileSync(resolve(root, 'db/queries.sql'), 'utf8'));

let db: PGlite;

async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}
const tradeId = async (ref: string) =>
  (await one<{ trade_id: number }>('SELECT trade_id FROM trade WHERE trade_ref = $1', [ref])).trade_id;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(seed);
  await db.exec('SET search_path TO irs, public');
}, 120_000);

describe('seed data', () => {
  it('loads 12 trades covering every status', async () => {
    const r = await db.query<{ status: string }>('SELECT DISTINCT status FROM trade');
    expect(r.rows.map((x) => x.status).sort()).toEqual(
      ['BOOKED', 'CANCELLED', 'CONFIRMED', 'DISPUTED', 'EXECUTED', 'LIVE', 'MATURED',
       'PENDING_CONFIRMATION', 'TERMINATED'].sort());
  });

  it('every sample query runs', async () => {
    for (const q of queries) {
      await expect(db.query(q.sql), q.name).resolves.toBeDefined();
    }
  });

  it('data quality checks return zero breaks (FR-16)', async () => {
    const dq = queries.find((q) => q.name.startsWith('Q11'))!;
    const r = await db.query<{ rule: string; breaks: number }>(dq.sql);
    expect(r.rows.length).toBe(7);
    for (const row of r.rows) expect(Number(row.breaks), row.rule).toBe(0);
  });
});

describe('trade capture (US-01, US-02)', () => {
  it('books a valid trade with two mirrored legs, a UTI and a schedule', async () => {
    const r = await one<{ id: number }>(`SELECT book_irs_trade('T-TEST-1','RATES-USD-01','NORTHBRIDGE','TRD_ALEE',
      '2026-12-15','2026-12-17','2028-12-17', 10000000,'USD', true, 0.035,'USD-SOFR') AS id`);
    const t = await one<{ status: string; version: number; uti: string }>('SELECT * FROM trade WHERE trade_id = $1', [r.id]);
    expect(t.status).toBe('EXECUTED');
    expect(t.version).toBe(1);
    expect(t.uti).toBe('DEMO00HARBOURFRNT001TTEST1');
    const legs = await db.query<{ leg_type: string; payer: string }>(`
      SELECT l.leg_type, p.short_name AS payer FROM irs_leg l JOIN party p ON p.party_id = l.payer_party_id
       WHERE trade_id = $1 ORDER BY leg_no`, [r.id]);
    expect(legs.rows).toEqual([{ leg_type: 'FIXED', payer: 'HARBOURFRONT' }, { leg_type: 'FLOAT', payer: 'NORTHBRIDGE' }]);
    const cf = await one<{ n: number }>('SELECT count(*)::int AS n FROM cashflow WHERE trade_id = $1', [r.id]);
    expect(cf.n).toBe(4 + 8); // 2Y: semi-annual fixed + quarterly float
    const ev = await one<{ event_type: string; actor_id: string }>('SELECT * FROM lifecycle_event WHERE trade_id = $1', [r.id]);
    expect(ev).toMatchObject({ event_type: 'EXECUTION', actor_id: 'TRD_ALEE' });
  });

  it('rejects a counterparty with no ISDA', async () => {
    await expect(db.query(`SELECT book_irs_trade('T-X1','RATES-CAD-01','BLUEHERON','TRD_ALEE',
      '2026-12-15','2026-12-17','2028-12-17', 1000000,'CAD', true, 0.03,'CAD-CORRA')`))
      .rejects.toThrow(/No ISDA Master Agreement/);
    expect((await one<{ n: number }>("SELECT count(*)::int AS n FROM trade WHERE trade_ref = 'T-X1'")).n).toBe(0);
  });

  it('rejects a currency with no valid SSI', async () => {
    await expect(db.query(`SELECT book_irs_trade('T-X2','RATES-CAD-01','CEDARPOINT','TRD_ALEE',
      '2026-12-15','2026-12-17','2028-12-17', 1000000,'CAD', true, 0.03,'CAD-CORRA')`))
      .rejects.toThrow(/No valid SSI/);
  });

  it('rejects a fixed rate outside tolerance and an unknown index', async () => {
    await expect(db.query(`SELECT book_irs_trade('T-X3','RATES-USD-01','NORTHBRIDGE','TRD_ALEE',
      '2026-12-15','2026-12-17','2028-12-17', 1000000,'USD', true, 0.35,'USD-SOFR')`)).rejects.toThrow(/tolerance/);
    await expect(db.query(`SELECT book_irs_trade('T-X4','RATES-USD-01','NORTHBRIDGE','TRD_ALEE',
      '2026-12-15','2026-12-17','2028-12-17', 1000000,'USD', true, 0.03,'USD-LIBOR')`)).rejects.toThrow(/Unknown floating index/);
  });
});

describe('lifecycle state machine (US-03, US-09, US-10)', () => {
  it('rejects an illegal transition', async () => {
    const id = await tradeId('IRS-0009'); // CANCELLED
    await expect(db.query(`SELECT apply_lifecycle_event($1,'BOOK','MO_JCHEN')`, [id]))
      .rejects.toThrow(/not allowed when trade is CANCELLED/);
  });

  it('rejects an event performed by the wrong role', async () => {
    const id = await tradeId('IRS-0008'); // EXECUTED
    await expect(db.query(`SELECT apply_lifecycle_event($1,'BOOK','TRD_ALEE')`, [id]))
      .rejects.toThrow(/Role TRADER may not perform BOOK/);
    await db.query(`SELECT apply_lifecycle_event($1,'BOOK','MO_JCHEN')`, [id]);
    expect((await one<{ status: string }>('SELECT status FROM trade WHERE trade_id=$1', [id])).status).toBe('BOOKED');
  });

  it('blocks a direct status update', async () => {
    await expect(db.query(`UPDATE trade SET status = 'CONFIRMED' WHERE trade_ref = 'IRS-0012'`))
      .rejects.toThrow(/only change through apply_lifecycle_event/);
  });

  it('keeps the audit trail append-only', async () => {
    await expect(db.query('UPDATE lifecycle_event SET actor_id = $1', ['SYSTEM'])).rejects.toThrow(/append-only/);
    await expect(db.query('DELETE FROM lifecycle_event')).rejects.toThrow(/append-only/);
  });

  it('early termination cancels future cash flows', async () => {
    const id = await tradeId('IRS-0002');
    await db.query(`SELECT apply_lifecycle_event($1,'EARLY_TERMINATION','TRD_MSINGH','{"unwind_fee":1}','2026-12-15 12:00-05')`, [id]);
    const r = await one<{ live: number }>(`SELECT count(*)::int AS live FROM cashflow
      WHERE trade_id=$1 AND payment_date > '2026-12-15' AND status <> 'CANCELLED'`, [id]);
    expect(r.live).toBe(0);
    expect((await one<{ status: string }>('SELECT status FROM trade WHERE trade_id=$1', [id])).status).toBe('TERMINATED');
  });
});

describe('confirmation (US-04, US-05, US-06)', () => {
  it('flags confirmation ageing breaches past T+1', async () => {
    const q = queries.find((x) => x.name.startsWith('Q2'))!;
    const r = await db.query<{ trade_ref: string; t_plus_1_check: string }>(q.sql);
    const byRef = Object.fromEntries(r.rows.map((x) => [x.trade_ref, x.t_plus_1_check]));
    expect(byRef['IRS-0006']).toBe('BREACH');
    expect(byRef['IRS-0007']).toBe('BREACH');
    expect(byRef['IRS-0012']).toBe('OK');
  });

  it('resolves a break: amend, re-send, match', async () => {
    const id = await tradeId('IRS-0007'); // DISPUTED at 3.150%
    await db.query(`SELECT amend_fixed_rate($1, 0.03125, 'MO_JCHEN', 'Agreed rate per chat log')`, [id]);
    let t = await one<{ status: string; version: number }>('SELECT status, version FROM trade WHERE trade_id=$1', [id]);
    expect(t).toEqual({ status: 'DISPUTED', version: 2 });
    const fixedAmt = await one<{ rate: string }>(`SELECT DISTINCT rate FROM cashflow WHERE trade_id=$1 AND leg_no=1`, [id]);
    expect(Number(fixedAmt.rate)).toBeCloseTo(0.03125, 6);

    await db.query(`SELECT apply_lifecycle_event($1,'SEND_CONFIRMATION','MO_JCHEN')`, [id]);
    await db.query(`SELECT apply_lifecycle_event($1,'CONFIRMATION_MATCHED','MO_JCHEN')`, [id]);
    t = await one('SELECT status, version FROM trade WHERE trade_id=$1', [id]);
    expect(t).toEqual({ status: 'CONFIRMED', version: 2 });
    const conf = await db.query<{ trade_version: number; status: string }>(
      'SELECT trade_version, status FROM confirmation WHERE trade_id=$1 ORDER BY confirmation_id', [id]);
    expect(conf.rows).toEqual([{ trade_version: 1, status: 'SUPERSEDED' }, { trade_version: 2, status: 'MATCHED' }]);
  });
});

describe('schedule and end of day (US-07, US-08)', () => {
  it('computes day-count fractions', async () => {
    const r = await one<{ a: string; b: string; c: string }>(`SELECT
      year_fraction('2024-06-05','2024-12-05','30/360') AS a,
      year_fraction('2026-01-01','2026-04-02','ACT/360') AS b,
      year_fraction('2026-01-31','2026-03-31','30/360') AS c`);
    expect(Number(r.a)).toBe(0.5);
    expect(Number(r.b)).toBeCloseTo(91 / 360, 10);
    expect(Number(r.c)).toBeCloseTo(60 / 360, 10);
  });

  it('applies Modified Following', async () => {
    const r = await one<{ sat: string; eom: string; wk: string }>(`SELECT
      adjust_bdc('2026-12-05','MODFOLLOWING')::text AS sat,
      adjust_bdc('2027-01-31','MODFOLLOWING')::text AS eom,
      adjust_bdc('2026-12-15','MODFOLLOWING')::text AS wk`);
    expect(r).toEqual({ sat: '2026-12-07', eom: '2027-01-29', wk: '2026-12-15' });
  });

  it('is idempotent when run twice for the same date', async () => {
    await db.query(`SELECT run_end_of_day('2026-12-15')`);
    const before = await one<{ n: number; e: number }>('SELECT (SELECT count(*)::int FROM settlement) AS n, (SELECT count(*)::int FROM lifecycle_event) AS e');
    await db.query(`SELECT run_end_of_day('2026-12-15')`);
    const after = await one('SELECT (SELECT count(*)::int FROM settlement) AS n, (SELECT count(*)::int FROM lifecycle_event) AS e');
    expect(after).toEqual(before);
  });

  it('fails a payment with no SSI, then repairs and settles it', async () => {
    const f = await one<{ settlement_id: number; fail_reason: string }>(`SELECT * FROM settlement WHERE status = 'FAILED'`);
    expect(f.fail_reason).toBe('No valid SSI on value date');
    await db.query(`SELECT reinstruct_settlement($1, 'OPS_RDIAZ')`, [f.settlement_id]);
    expect((await one<{ status: string }>('SELECT status FROM settlement WHERE settlement_id=$1', [f.settlement_id])).status).toBe('PENDING');
    await db.query('SELECT roll_business_date()');
    expect((await one<{ status: string }>('SELECT status FROM settlement WHERE settlement_id=$1', [f.settlement_id])).status).toBe('SETTLED');
  });

  it('activates forward-starting trades and matures expiring ones as the date rolls', async () => {
    await db.query('SELECT roll_business_date()'); // to 17-Dec-2026
    const r = await db.query<{ trade_ref: string; status: string }>(
      `SELECT trade_ref, status FROM trade WHERE trade_ref IN ('IRS-0010','IRS-0011') ORDER BY 1`);
    expect(r.rows).toEqual([{ trade_ref: 'IRS-0010', status: 'LIVE' }, { trade_ref: 'IRS-0011', status: 'MATURED' }]);
  });

  it('still passes every data quality rule after all of the above', async () => {
    const dq = queries.find((q) => q.name.startsWith('Q11'))!;
    const r = await db.query<{ rule: string; breaks: number }>(dq.sql);
    for (const row of r.rows) expect(Number(row.breaks), row.rule).toBe(0);
  });
});
