import { describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseNamedQueries } from '../web/src/sqlsplit';
// @ts-expect-error plain JS module shared with the UAT runner
import { scenarios } from '../uat/scenarios.mjs';

const root = resolve(__dirname, '..');
const schema = readFileSync(resolve(root, 'db/schema.sql'), 'utf8');
const seed = readFileSync(resolve(root, 'db/seed.sql'), 'utf8');
const queries = parseNamedQueries(readFileSync(resolve(root, 'db/queries.sql'), 'utf8'));

// Regression: every UAT scenario must keep passing after the cycle-2 fixes.
describe('UAT scenarios (regression)', () => {
  for (const s of scenarios as { id: string; title: string; run: Function }[]) {
    it(`${s.id} ${s.title}`, async () => {
      const db = new PGlite();
      await db.exec(schema); await db.exec(seed); await db.exec('SET search_path TO irs, public');
      const out = await s.run(db, queries);
      await db.close();
      expect(out.pass, out.actual).toBe(true);
    });
  }
});
