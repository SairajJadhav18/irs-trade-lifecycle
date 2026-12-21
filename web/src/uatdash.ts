// Animated UAT dashboard: pass/fail rings for both cycles and a before/after slider
// built from the real results in uat/results and the defect log.
import './uatdash.css';
import cycle1 from '../../uat/results/cycle-1.json';
import cycle2 from '../../uat/results/cycle-2.json';
import defectLogMd from '../../docs/UAT-defect-log.md?raw';
// @ts-expect-error plain JS module shared with the UAT runner
import { scenarios } from '../../uat/scenarios.mjs';
import { parseDefectLog, summariseUat, ringDash, type CycleFile, type UatSummary } from './uatdata';

type Esc = (v: unknown) => string;
/** Where the slider rests: every cycle 1 failure in view, with cycle 2 on the right. */
const REST = 80;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function uatSummary(): UatSummary {
  const titles = Object.fromEntries((scenarios as { id: string; title: string }[]).map((s) => [s.id, s.title]));
  return summariseUat(cycle1 as CycleFile, cycle2 as CycleFile, titles, parseDefectLog(defectLogMd));
}

function ring(c: CycleFile, size: number, label: string) {
  const r = 50;
  const { circumference: C, filled } = ringDash(c.passed, c.total, r);
  const pct = Math.round((100 * c.passed) / c.total);
  return `<figure class="ring" style="--size:${size}px" aria-label="${label}: ${c.passed} of ${c.total} passed (${pct}%)">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring-track" cx="60" cy="60" r="${r}"/>
      <circle class="ring-fail" cx="60" cy="60" r="${r}" data-len="${(C - filled).toFixed(2)}" data-off="${(-filled).toFixed(2)}" style="stroke-dasharray:0 ${C.toFixed(2)}"/>
      <circle class="ring-pass" cx="60" cy="60" r="${r}" data-len="${filled.toFixed(2)}" style="stroke-dasharray:0 ${C.toFixed(2)}"/>
    </svg>
    <figcaption><b data-count="${c.passed}">${c.passed}</b><span>/ ${c.total}</span><small>${pct}% pass</small></figcaption>
  </figure>`;
}

function head(c: CycleFile, which: 'before' | 'after', esc: Esc) {
  return `<div class="cmp-head ${which}">
    <div><div class="cmp-title">${which === 'before' ? 'Before' : 'After'}: cycle ${c.cycle}${which === 'after' ? ' (retest + full regression)' : ''}</div>
    <div class="note">Build <code>${esc(c.build)}</code> · executed ${esc(c.executed_on)}</div>
    <div class="cmp-score"><span class="pass">✓ ${c.passed} passed</span> <span class="fail">✗ ${c.failed} failed</span></div></div>
  </div>`;
}

function panel(s: UatSummary, which: 'before' | 'after', esc: Esc) {
  const c = which === 'before' ? s.before : s.after;
  const byId = new Map(c.results.map((r) => [r.id, r]));
  return `<div class="cmp-panel ${which}">
    <div class="tiles">${s.rows.map((row) => {
      const r = byId.get(row.id)!;
      const pass = r.result === 'PASS';
      const def = !pass && row.defect ? row.defect.id : '';
      return `<div class="tile ${pass ? 'pass' : 'fail'}" title="${esc(`${row.id} ${row.title}\n${r.result}: ${r.actual}`)}">
        <span class="tile-id">${row.id.replace('UAT-', '')}</span><span class="tile-mark" aria-label="${r.result}">${pass ? '✓' : '✗'}</span>${def ? `<span class="tile-def">${def}</span>` : ''}</div>`;
    }).join('')}</div>
  </div>`;
}

export function uatDashboardHtml(s: UatSummary, esc: Esc) {
  const sev = (v: string) => `<span class="pill ${v === 'High' ? 'bad' : v === 'Medium' ? 'warn' : ''}">${esc(v)}</span>`;
  return `
    <h1>UAT dashboard</h1>
    <p class="lead">Results of the two user acceptance test cycles, read straight from <code>uat/results</code>. Cycle 1 found five defects;
      after the fixes, cycle 2 re-ran all 20 scenarios as a full regression and every one passed.</p>
    <div class="uat-kpis">
      <div class="card kpi">${ring(s.before, 132, 'Cycle 1')}<div><b>Cycle 1</b><span class="note">${esc(s.before.executed_on)} · build <code>${esc(s.before.build)}</code></span></div></div>
      <div class="kpi-arrow" aria-hidden="true">→</div>
      <div class="card kpi">${ring(s.after, 132, 'Cycle 2')}<div><b>Cycle 2</b><span class="note">${esc(s.after.executed_on)} · build <code>${esc(s.after.build)}</code></span></div></div>
      <div class="card kpi-facts">
        <div><b>${s.fixed.length}</b><span>defects fixed and retested</span></div>
        <div><b>${s.regressions.length}</b><span>regressions</span></div>
        <div><b>${s.rows.length}</b><span>scenarios, traced to user stories</span></div>
      </div>
    </div>

    <h2>Before and after</h2>
    <p class="note">Drag the handle (or use the arrow keys) to compare the cycles scenario by scenario. Hover a tile for the scenario and the actual result.</p>
    <div class="cmp-heads">${head(s.before, 'before', esc)}${head(s.after, 'after', esc)}</div>
    <div class="cmp" id="cmp" style="--pos:${REST}%">
      <div class="cmp-layer">${panel(s, 'before', esc)}</div>
      <div class="cmp-layer cmp-after">${panel(s, 'after', esc)}</div>
      <div class="cmp-handle" aria-hidden="true"><span>◀ ▶</span></div>
      <input class="cmp-range" id="cmpRange" type="range" min="0" max="100" value="${REST}" aria-label="Before and after: slide right to show more of cycle 1, left for cycle 2">
      <span class="cmp-tag left">Cycle 1</span><span class="cmp-tag right">Cycle 2</span>
    </div>

    <h2>What changed between the cycles</h2>
    <div class="table-wrap"><table class="data"><thead><tr><th>Scenario</th><th>Title</th><th>Defect</th><th>Severity</th><th>Cycle 1</th><th>Cycle 2</th></tr></thead><tbody>
      ${s.rows.filter((r) => s.fixed.includes(r.id)).map((r) => `<tr><td>${r.id}</td><td style="white-space:normal">${esc(r.title)}</td>
        <td>${r.defect ? `<a href="#/defects">${esc(r.defect.id)}</a>: <span style="white-space:normal">${esc(r.defect.title)}</span>` : ''}</td>
        <td>${r.defect ? sev(r.defect.severity) : ''}</td><td><span class="pill bad">✗ FAIL</span></td><td><span class="pill ok">✓ PASS</span></td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">Full detail: <a href="#/uat-results">Scenarios &amp; results</a> · <a href="#/defects">Defect log</a> · <a href="#/uat">UAT plan</a></p>`;
}

export function wireUatDashboard(): () => void {
  const timers: number[] = [];
  let raf = 0;
  const still = reducedMotion();
  // Rings: start empty, then fill to their real values.
  const fill = () => document.querySelectorAll<SVGCircleElement>('.ring circle[data-len]').forEach((el) => {
    const C = 2 * Math.PI * 50;
    el.style.strokeDasharray = `${el.dataset.len} ${C}`;
    if (el.dataset.off) el.style.strokeDashoffset = el.dataset.off;
  });
  const count = () => document.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count);
    if (still) { el.textContent = String(end); return; }
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 1200);
      el.textContent = String(Math.round(end * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  if (still) { document.documentElement.classList.add('rings-still'); fill(); count(); }
  else { timers.push(window.setTimeout(() => { fill(); count(); }, 60)); }

  // Before/after slider.
  const cmp = document.getElementById('cmp');
  const range = document.getElementById('cmpRange') as HTMLInputElement | null;
  if (!cmp || !range) return () => {};
  const set = (v: number) => { cmp.style.setProperty('--pos', `${v}%`); range.value = String(Math.round(v)); };
  let userMoved = false;
  range.addEventListener('input', () => { userMoved = true; cancelAnimationFrame(raf); set(Number(range.value)); });
  if (!still) {
    // One gentle sweep so a visitor sees both sides without touching anything.
    // Start on all of cycle 1 (red failures), wipe across to all of cycle 2 (all green), then rest.
    const keys = [[0, 100], [500, 100], [1900, 0], [2500, 0], [3300, REST]];
    const t0 = performance.now() + 600;
    const tick = (t: number) => {
      if (userMoved) return;
      const e = t - t0;
      if (e < 0) { raf = requestAnimationFrame(tick); return; }
      let i = 0; while (i < keys.length - 2 && e > keys[i + 1][0]) i++;
      const [ta, va] = keys[i], [tb, vb] = keys[i + 1];
      const k = Math.min(1, Math.max(0, (e - ta) / (tb - ta)));
      const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      set(va + (vb - va) * ease);
      if (e < keys[keys.length - 1][0]) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); document.documentElement.classList.remove('rings-still'); };
}

/** Exposed so the recruiter tour can drive the slider. */
export function setComparePosition(v: number) {
  const cmp = document.getElementById('cmp');
  const range = document.getElementById('cmpRange') as HTMLInputElement | null;
  if (!cmp || !range) return;
  range.dispatchEvent(new Event('input')); // stops the intro sweep
  cmp.style.setProperty('--pos', `${v}%`);
  range.value = String(v);
}
