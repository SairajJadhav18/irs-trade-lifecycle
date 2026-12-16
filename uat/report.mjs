// Builds docs/UAT-scenarios-and-results.md from the scenarios and both cycle result files.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenarios } from './scenarios.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const c1 = JSON.parse(readFileSync(resolve(root, 'uat/results/cycle-1.json'), 'utf8'));
const c2 = JSON.parse(readFileSync(resolve(root, 'uat/results/cycle-2.json'), 'utf8'));
const defects = { 'UAT-06': 'DEF-02', 'UAT-07': 'DEF-01', 'UAT-08': 'DEF-03', 'UAT-17': 'DEF-04', 'UAT-18': 'DEF-05' };
const r1 = Object.fromEntries(c1.results.map((r) => [r.id, r]));
const r2 = Object.fromEntries(c2.results.map((r) => [r.id, r]));
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

let md = `# UAT test scenarios and results

Personal portfolio project, December 2026. Executed against the fictional sample data (business date 15-Dec-2026).
Plan: [UAT-plan.md](UAT-plan.md) · Defects: [UAT-defect-log.md](UAT-defect-log.md)

| Cycle | Build | Executed | Passed | Failed |
|---|---|---|---|---|
| 1 | \`${c1.build}\` | ${c1.executed_on} | ${c1.passed} / ${c1.total} | ${c1.failed} |
| 2 (retest + full regression) | \`${c2.build}\` | ${c2.executed_on} | ${c2.passed} / ${c2.total} | ${c2.failed} |

## Summary

| ID | Scenario | Story | Cycle 1 | Defect | Cycle 2 |
|---|---|---|---|---|---|
${scenarios.map((s) => `| ${s.id} | ${cell(s.title)} | ${s.story} | ${r1[s.id].result} | ${defects[s.id] ?? ''} | ${r2[s.id].result} |`).join('\n')}

## Scenario detail
`;
for (const s of scenarios) {
  md += `
### ${s.id} ${s.title}

| | |
|---|---|
| **User story / requirement** | ${s.story} · ${s.fr} |
| **Tester role** | ${s.role} |
| **Preconditions** | ${cell(s.pre)} |
| **Steps** | ${s.steps.map((x, i) => `${i + 1}. ${cell(x)}`).join('<br/>')} |
| **Expected result** | ${cell(s.expected)} |
| **Cycle 1 actual** | **${r1[s.id].result}**: ${cell(r1[s.id].actual)} |
| **Cycle 2 actual** | **${r2[s.id].result}**: ${cell(r2[s.id].actual)} |
`;
}
writeFileSync(resolve(root, 'docs/UAT-scenarios-and-results.md'), md);
console.log('written');
