// Pure helpers for the UAT dashboard: summarise the two execution cycles in uat/results
// and link each failed scenario to its defect in docs/UAT-defect-log.md. No DOM here.

export interface CycleResult { id: string; actual: string; result: 'PASS' | 'FAIL' }
export interface CycleFile {
  cycle: number; build: string; executed_on: string; executed_by?: string;
  total: number; passed: number; failed: number; results: CycleResult[];
}
export interface Defect { id: string; title: string; scenario: string; severity: string; status: string; fixedIn: string }
export interface ScenarioRow { id: string; title: string; before: 'PASS' | 'FAIL'; after: 'PASS' | 'FAIL'; defect?: Defect }

export interface UatSummary {
  before: CycleFile;
  after: CycleFile;
  rows: ScenarioRow[];
  fixed: string[];       // FAIL in the first cycle, PASS in the second
  regressions: string[]; // PASS in the first cycle, FAIL in the second
}

const clean = (s: string) => s.replace(/\*\*/g, '').replace(/`/g, '').trim();

/** Reads the summary table of the defect log (| ID | Title | Scenario | ... | Severity | Priority | Status | Found | Fixed in | Retest |). */
export function parseDefectLog(md: string): Defect[] {
  return md.split('\n')
    .filter((l) => /^\|\s*DEF-\d+/.test(l))
    .map((l) => l.split('|').slice(1, -1).map(clean))
    .map((c) => ({ id: c[0], title: c[1], scenario: (c[2].match(/UAT-\d+/) ?? [''])[0], severity: c[4], status: c[6], fixedIn: c[8] }));
}

export function summariseUat(before: CycleFile, after: CycleFile, titles: Record<string, string>, defects: Defect[]): UatSummary {
  const a = new Map(after.results.map((r) => [r.id, r.result]));
  const rows: ScenarioRow[] = before.results.map((r) => ({
    id: r.id,
    title: titles[r.id] ?? r.id,
    before: r.result,
    after: a.get(r.id) ?? 'FAIL',
    defect: defects.find((d) => d.scenario === r.id && r.result === 'FAIL'),
  }));
  return {
    before, after, rows,
    fixed: rows.filter((r) => r.before === 'FAIL' && r.after === 'PASS').map((r) => r.id),
    regressions: rows.filter((r) => r.before === 'PASS' && r.after === 'FAIL').map((r) => r.id),
  };
}

/** Length of the coloured arc of a progress ring of radius r for passed/total. */
export const ringDash = (passed: number, total: number, r: number) => {
  const c = 2 * Math.PI * r;
  return { circumference: c, filled: total ? (c * passed) / total : 0 };
};
