import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDefectLog, summariseUat, ringDash, type CycleFile } from '../web/src/uatdata';
// @ts-expect-error plain JS module shared with the UAT runner
import { scenarios } from '../uat/scenarios.mjs';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const c1: CycleFile = JSON.parse(read('uat/results/cycle-1.json'));
const c2: CycleFile = JSON.parse(read('uat/results/cycle-2.json'));
const titles = Object.fromEntries((scenarios as { id: string; title: string }[]).map((s) => [s.id, s.title]));
const defects = parseDefectLog(read('docs/UAT-defect-log.md'));

describe('UAT dashboard data', () => {
  it('reads the real cycle results: 15/20 then 20/20', () => {
    expect([c1.passed, c1.total, c2.passed, c2.total]).toEqual([15, 20, 20, 20]);
    expect(c1.results.filter((r) => r.result === 'PASS')).toHaveLength(c1.passed);
  });

  it('links every cycle 1 failure to a closed defect and finds no regressions', () => {
    const s = summariseUat(c1, c2, titles, defects);
    expect(s.rows).toHaveLength(20);
    expect(s.fixed).toEqual(['UAT-06', 'UAT-07', 'UAT-08', 'UAT-17', 'UAT-18']);
    expect(s.regressions).toEqual([]);
    for (const r of s.rows.filter((x) => x.before === 'FAIL')) {
      expect(r.defect?.status, r.id).toBe('Closed');
    }
    expect(s.rows.find((r) => r.id === 'UAT-17')!.defect).toMatchObject({ id: 'DEF-04', severity: 'High' });
    expect(s.rows.every((r) => r.title !== r.id)).toBe(true);
  });

  it('parses the deferred observation without tying it to a failed scenario', () => {
    expect(defects.map((d) => d.id)).toEqual(['DEF-01', 'DEF-02', 'DEF-03', 'DEF-04', 'DEF-05', 'DEF-06']);
    expect(defects.find((d) => d.id === 'DEF-06')).toMatchObject({ status: 'Deferred', scenario: 'UAT-14' });
    const s = summariseUat(c1, c2, titles, defects);
    expect(s.rows.find((r) => r.id === 'UAT-14')!.defect).toBeUndefined();
  });

  it('sizes the ring arcs', () => {
    const r = ringDash(15, 20, 50);
    expect(r.filled / r.circumference).toBeCloseTo(0.75);
    expect(ringDash(0, 0, 50).filled).toBe(0);
  });
});
