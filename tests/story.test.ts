import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FACTS, EXAMPLE, STEPS, CHAPTERS, GLOSSARY, term, pairFlows, quarterNet, storyHtml, stepPanel, type CashflowRow } from '../web/src/story';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const brd = read('docs/BRD.md');
const schema = read('db/schema.sql');
const seed = read('db/seed.sql');
const defectLog = read('docs/UAT-defect-log.md');
const main = read('web/src/main.ts');
const rows = (re: RegExp, text = brd) => text.split('\n').filter((l) => re.test(l));

describe('Learn the story: facts come from the repository', () => {
  it('requirement counts match the BRD', () => {
    expect(rows(/^\| BR-\d+ \| (?!FR-)/).length).toBe(FACTS.businessRequirements);
    expect(rows(/^\| FR-\d+ /).length).toBe(FACTS.functionalRequirements);
    expect(rows(/^\*\*US-\d+ /).length).toBe(FACTS.userStories);
    expect(rows(/^\| BRL-\d+ /).length).toBe(FACTS.businessRules);
    expect(rows(/^\| NFR-\d+ /).length).toBe(FACTS.nonFunctional);
    const trace = brd.split('## 15. Traceability matrix')[1].split('## 16.')[0];
    expect(rows(/^\| BR-\d+ \| FR-/, trace).length).toBe(FACTS.traceRows);
  });

  it('database counts match schema.sql and the seed', () => {
    expect((schema.match(/^CREATE TABLE /gm) ?? []).length).toBe(FACTS.tables);
    expect((schema.match(/^CREATE FUNCTION /gm) ?? []).length).toBe(FACTS.functions);
    expect((schema.match(/^CREATE TRIGGER /gm) ?? []).length).toBe(FACTS.triggers);
    expect(new Set(seed.match(/book_irs_trade\('IRS-\d{4}'/g)).size).toBe(FACTS.trades);
  });

  it('UAT numbers match the results files and the defect log', () => {
    const c1 = JSON.parse(read('uat/results/cycle-1.json'));
    const c2 = JSON.parse(read('uat/results/cycle-2.json'));
    expect([c1.total, c1.passed, c2.passed]).toEqual([FACTS.uatScenarios, FACTS.cycle1Passed, FACTS.cycle2Passed]);
    const defects = rows(/^\| DEF-\d+/, defectLog);
    expect(defects.filter((l) => l.includes('| Closed |')).length).toBe(FACTS.defectsFixed);
    expect(defects.filter((l) => l.includes('**Deferred**')).length).toBe(FACTS.defectsDeferred);
    expect(defects.filter((l) => l.includes(FACTS.fixCommit)).length).toBe(FACTS.defectsFixed);
  });

  it('the worked example is IRS-0004 as seeded', () => {
    const line = seed.split('\n').findIndex((l) => l.includes(`book_irs_trade('${EXAMPLE.ref}'`));
    const terms = seed.split('\n').slice(line, line + 3).join(' ');
    expect(terms).toContain('ATLASFREIGHT');
    expect(terms).toContain(`'${EXAMPLE.effective}','${EXAMPLE.maturity}', ${EXAMPLE.notional},'${EXAMPLE.currency}', false, ${EXAMPLE.fixedPct / 100},'USD-SOFR'`);
  });
});

describe('Learn the story: lifecycle steps point at real things', () => {
  const events = new Set([...seed.matchAll(/^ \('([A-Z_]+)',\s+'/gm)].map((m) => m[1]));

  it('every requirement, control and audit event exists', () => {
    expect(STEPS.length).toBeGreaterThanOrEqual(7);
    for (const s of STEPS) {
      for (const fr of s.requirement.match(/FR-\d+/g) ?? []) expect(brd, `${s.id} ${fr}`).toContain(`| ${fr} |`);
      for (const fn of s.control.match(/[a-z_]+(?=\(\))/g) ?? []) expect(schema, `${s.id} ${fn}`).toMatch(new RegExp(`CREATE FUNCTION ${fn}\\(`));
      for (const ev of s.audit.match(/\b[A-Z][A-Z_]+\b/g) ?? []) expect(events, `${s.id} ${ev}`).toContain(ev);
    }
    expect(schema).toContain('CREATE TRIGGER audit_append_only');
  });

  it('every "Try it" link opens a served page or a seeded trade', () => {
    for (const s of STEPS) {
      if (s.tryHash.startsWith('#/trade/')) expect(seed, s.id).toContain(`book_irs_trade('${s.tryHash.slice(8)}'`);
      else expect(main, s.id).toContain(`h === '${s.tryHash}'`);
    }
  });
});

describe('Learn the story: chapters and checkpoints', () => {
  it('has six chapters, each with exactly one right answer and an explanation', () => {
    expect(CHAPTERS).toHaveLength(6);
    for (const c of CHAPTERS) {
      expect(c.quiz.options.filter((o) => o.correct), c.id).toHaveLength(1);
      expect(c.quiz.options.length, c.id).toBeGreaterThanOrEqual(3);
      expect(c.quiz.why.length, c.id).toBeGreaterThan(40);
    }
  });

  it('renders every chapter, checkpoint and glossary term without gaps', () => {
    const html = storyHtml({ quarters: [], automatedTests: 1, money: (v) => String(v) });
    for (const c of CHAPTERS) expect(html).toContain(`id="ch-${c.id}"`);
    expect(html.match(/class="checkpoint"/g)).toHaveLength(CHAPTERS.length);
    expect(html).toContain('December 2026');
    expect(html).toContain('Personal portfolio project');
    expect(html).not.toMatch(/undefined|NaN/);
    for (const k of Object.keys(GLOSSARY)) expect(html, k).toContain(`<dt>${k}</dt>`);
  });

  it('glossary tooltips are escaped and unknown terms fail loudly', () => {
    expect(term('SSI')).toContain('data-tip="Standing settlement instructions');
    expect(term('notional')).toContain('class="sr-only"');
    expect(() => term('nope')).toThrow();
  });
});

describe('Learn the story: student and professional versions', () => {
  const sample = [{ date: '2024-12-18', fixed: 230659.72, float: 321413.27, fixedPct: 3.65, floatPct: 5.0861, net: -90753.55 },
    { date: '2026-12-18', fixed: 230659.72, float: 235184.45, fixedPct: 3.65, floatPct: 3.7216, net: -4524.73 }];
  const html = storyHtml({ quarters: sample, automatedTests: 63, money: (v) => Number(v).toFixed(0) })
    + STEPS.map(stepPanel).join('');
  const student = [...html.matchAll(/<div class="lv-s[^"]*">([\s\S]*?)<\/div><div class="lv-p/g)].map((m) => m[1]);
  const plainText = (h: string) => h.replace(/<span class="sr-only">[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  it('every chapter opens with an "in plain words" line, and there is a level toggle', () => {
    expect(html.match(/class="plain-words"/g)).toHaveLength(CHAPTERS.length);
    for (const c of CHAPTERS) expect(c.plain.split(' ').length, c.id).toBeLessThanOrEqual(25);
    expect(html).toContain('data-level="student"');
    expect(html).toContain('data-level="pro"');
  });

  it('has a student version of every chapter and every lifecycle step', () => {
    expect(student.length).toBeGreaterThanOrEqual(CHAPTERS.length * 2 + STEPS.length);
    for (const s of STEPS) expect(s.simple.length, s.id).toBeGreaterThan(40);
  });

  it('the student version avoids codes and function names, and keeps sentences short', () => {
    const text = student.map(plainText).join(' ');
    expect(text).not.toMatch(/\b(FR|BR|BRL|NFR|US)-\d/);
    expect(text).not.toMatch(/[a-z_]+\(\)/);
    const sentences = text.split(/(?<=[.!?])\s+/).filter((x) => x.split(' ').length > 2);
    const avg = sentences.reduce((n, x) => n + x.split(' ').length, 0) / sentences.length;
    expect(avg).toBeLessThan(18);
  });

  it('the student version still uses the real numbers', () => {
    const text = student.map(plainText).join(' ');
    for (const n of ['15 of 20', '20 out of 20', '3.65%', 'USD 25 million', '5.09%', '3.72%', '90754', '4525']) expect(text, n).toContain(n);
  });
});

describe('Learn the story: the swap arithmetic', () => {
  it('quarterNet: the fixed payer receives when the floating rate is higher', () => {
    expect(quarterNet(25_000_000, 3.65, 4.3)).toEqual({ fixed: 228125, float: 268750, net: 40625 });
    expect(quarterNet(25_000_000, 3.65, 3.65).net).toBe(0);
    expect(quarterNet(25_000_000, 3.65, 3).net).toBeLessThan(0);
  });

  it('pairFlows skips dates where a leg is still projected', () => {
    const r: CashflowRow[] = [
      { payment_date: '2025-03-18', leg_type: 'FLOAT', amount: '268750.00', rate: '0.043' },
      { payment_date: '2025-03-18', leg_type: 'FIXED', amount: '228125.00', rate: '0.0365' },
      { payment_date: '2027-03-18', leg_type: 'FIXED', amount: '228125.00', rate: '0.0365' },
      { payment_date: '2027-03-18', leg_type: 'FLOAT', amount: null, rate: null },
    ];
    const q = pairFlows(r);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ date: '2025-03-18', net: -40625, fixedPct: 3.65, floatPct: 4.3 });
  });

  describe('against the seeded database', () => {
    let db: PGlite;
    beforeAll(async () => {
      db = new PGlite();
      await db.exec(schema);
      await db.exec(seed);
      await db.exec('SET search_path TO irs, public');
    }, 120_000);

    it('IRS-0004 has nine known quarters; Harbourfront paid net while SOFR was above 3.65%', async () => {
      const res = await db.query<CashflowRow>(`SELECT c.payment_date::text AS payment_date, l.leg_type, c.amount, c.rate
        FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) JOIN trade t ON t.trade_id = c.trade_id
        WHERE t.trade_ref = 'IRS-0004' AND c.status <> 'CANCELLED' ORDER BY c.payment_date, l.leg_type`);
      const q = pairFlows(res.rows);
      expect(q).toHaveLength(9);
      expect(q.every((x) => x.fixedPct === EXAMPLE.fixedPct)).toBe(true);
      expect(q.every((x) => (x.floatPct > EXAMPLE.fixedPct) === (x.net < 0))).toBe(true);
      expect(q[0].date).toBe('2024-12-18');
      const html = storyHtml({ quarters: q, automatedTests: 1, money: (v) => Number(v).toFixed(0) });
      expect(html.match(/class="qtr"/g)).toHaveLength(9);
    });
  });
});
