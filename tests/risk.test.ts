import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RISK_SQL, buildRiskGrid, TENOR_BUCKETS, type RiskRow } from '../web/src/risk';

const root = resolve(__dirname, '..');
let db: PGlite;
let rows: RiskRow[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(resolve(root, 'db/schema.sql'), 'utf8'));
  await db.exec(readFileSync(resolve(root, 'db/seed.sql'), 'utf8'));
  await db.exec('SET search_path TO irs, public');
  rows = (await db.query<RiskRow>(RISK_SQL)).rows;
}, 120_000);
afterAll(() => db.close());

describe('risk heatmap', () => {
  it('covers every open trade and no closed ones', async () => {
    const open = await db.query<{ trade_ref: string }>(
      `SELECT trade_ref FROM trade WHERE status NOT IN ('MATURED','TERMINATED','CANCELLED') ORDER BY trade_ref`);
    expect(rows.map((r) => r.trade_ref).sort()).toEqual(open.rows.map((r) => r.trade_ref));
  });

  it('signs PV01 by direction: pay fixed gains when rates rise', () => {
    for (const r of rows) {
      expect(Math.sign(r.pv01), r.trade_ref).toBe(r.pay_fixed ? 1 : -1);
      // PV01 can never exceed notional x remaining years x 1bp
      expect(Math.abs(r.pv01)).toBeLessThanOrEqual(r.notional * Math.max(r.tenor_years, 0.01) * 0.0001 + 1);
    }
  });

  it('builds a currency by tenor grid that adds back to the trades', () => {
    const g = buildRiskGrid(rows);
    expect(g.cells).toHaveLength(g.currencies.length * TENOR_BUCKETS.length);
    const total = rows.reduce((s, r) => s + r.pv01, 0);
    expect(g.cells.reduce((s, c) => s + c.pv01, 0)).toBeCloseTo(total, 6);
    expect(g.cells.reduce((s, c) => s + c.trades.length, 0)).toBe(rows.length);
    expect(g.cells.filter((c) => c.intensity === 1)).toHaveLength(1);
    expect(g.cells.filter((c) => c.large).map((c) => `${c.currency} ${c.bucket}`)).toEqual(['CAD 5-10Y', 'USD 5-10Y']);
    expect(g.cells.filter((c) => !c.trades.length).every((c) => !c.large && c.pv01 === 0)).toBe(true);
  });

  it('flags only buckets at or above the PV01 limit, in either direction', () => {
    const fake = (ref: string, bucket: RiskRow['bucket'], pv01: number): RiskRow => ({
      trade_ref: ref, counterparty: 'X', currency: 'USD', status: 'LIVE', notional: 1e6, maturity_date: '2030-01-01',
      fixed_rate: 0.03, pay_fixed: pv01 > 0, tenor_years: 3, bucket, pv01 });
    const g = buildRiskGrid([fake('A', '0-1Y', 100), fake('B', '2-5Y', -1000), fake('C', '5-10Y', 500)], 500);
    expect(g.cells.filter((c) => c.large).map((c) => c.bucket)).toEqual(['2-5Y', '5-10Y']);
    expect(g.totals.USD).toBe(-400);
  });
});
