// Executes every UAT scenario on a fresh database and writes uat/results/cycle-N.json
// Usage: node uat/run-uat.mjs <cycle> "<build label>"
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenarios } from './scenarios.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const schema = read('db/schema.sql'), seed = read('db/seed.sql');
const queries = read('db/queries.sql').split(/^-- @name:/m).slice(1).map((b) => {
  const lines = b.split('\n');
  return { name: lines[0].trim(), sql: lines.slice(1).filter((l) => !l.startsWith('-- @desc:')).join('\n').trim().replace(/;\s*$/, '') };
});

const cycle = Number(process.argv[2] ?? 1);
let build = process.argv[3];
if (!build) { try { build = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch { build = 'local'; } }

const results = [];
for (const s of scenarios) {
  const db = new PGlite();
  await db.exec(schema); await db.exec(seed); await db.exec('SET search_path TO irs, public');
  let out;
  try { out = await s.run(db, queries); } catch (e) { out = { actual: `Error: ${e.message}`, pass: false }; }
  await db.close();
  results.push({ id: s.id, actual: out.actual, result: out.pass ? 'PASS' : 'FAIL' });
  console.log(`${s.id} ${out.pass ? 'PASS' : 'FAIL'}  ${s.title}\n        ${out.actual}`);
}
const passed = results.filter((r) => r.result === 'PASS').length;
mkdirSync(resolve(root, 'uat/results'), { recursive: true });
writeFileSync(resolve(root, `uat/results/cycle-${cycle}.json`), JSON.stringify({
  cycle, build, executed_on: new Date().toISOString().slice(0, 10), executed_by: 'Sairaj Jadhav',
  total: results.length, passed, failed: results.length - passed, results }, null, 2) + '\n');
console.log(`\nCycle ${cycle} on build ${build}: ${passed}/${results.length} passed`);
