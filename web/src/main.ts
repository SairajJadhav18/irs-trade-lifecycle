import './style.css';
import { initTheme, themeButtonHtml, wireThemeButton } from './theme';
import { marked } from 'marked';
import { initDb, resetDb, q, db } from './db';
import { parseNamedQueries, type NamedQuery } from './sqlsplit';
import { guide, explainEvent, explainRefusal, pageHint, showPageHint, guideEnabled, setGuideEnabled, closeGuide } from './guide';
import type { FlowPoint } from './landscape';
import { typewriter, countUpOnView } from './motion';
import { passed as uatPassed, total as uatTotal } from '../../uat/results/cycle-2.json';
import { RISK_SQL, buildRiskGrid, type RiskRow } from './risk';
import { heatmapHtml, wireHeatmap } from './heatmap';
import { uatSummary, uatDashboardHtml, wireUatDashboard } from './uatdash';
import { tourButtonHtml, wireTourButton, maybeAutoStartTour, startTour } from './tour';
import { storyHtml, wireStory, pairFlows, type CashflowRow } from './story';
import brdMd from '../../docs/BRD.md?raw';
import flowsMd from '../../docs/process-flows.md?raw';
import modelMd from '../../docs/data-model.md?raw';
import uatPlanMd from '../../docs/UAT-plan.md?raw';
import uatResultsMd from '../../docs/UAT-scenarios-and-results.md?raw';
import defectsMd from '../../docs/UAT-defect-log.md?raw';
import queriesSql from '../../db/queries.sql?raw';

const REPO = 'https://github.com/SairajJadhav18/irs-trade-lifecycle';
const app = document.getElementById('app')!;
const queries: NamedQuery[] = parseNamedQueries(queriesSql);

// ---------------------------------------------------------------- helpers
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const money = (v: unknown, dp = 2) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (Number.isNaN(n)) return esc(v);
  const s = n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return n < 0 ? `<span class="neg">${s}</span>` : s;
};

const ts = (v: unknown) => (v ? esc(String(v).replace(/:00(\.\d+)?(?=[+-]\d\d$)/, '').replace(/\.\d+/, '')) : '');

function statusPill(s: string) {
  const cls: Record<string, string> = {
    LIVE: 'ok', CONFIRMED: 'ok', MATURED: '', TERMINATED: '', CANCELLED: '',
    EXECUTED: 'info', BOOKED: 'info', PENDING_CONFIRMATION: 'warn', DISPUTED: 'bad',
    SETTLED: 'ok', MATCHED: 'ok', PENDING: 'info', INSTRUCTED: 'info', FAILED: 'bad',
    SENT: 'warn', MISMATCHED: 'bad', SUPERSEDED: '', FIXED: 'info', PROJECTED: '',
    BREACH: 'bad', OK: 'ok',
  };
  return `<span class="pill ${cls[s] ?? ''}">${esc(s)}</span>`;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Generic renderer for any query result
function resultTable(rows: Record<string, unknown>[], fields?: { name: string; dataTypeID: number }[]) {
  if (!rows.length) return '<p class="note">No rows.</p>';
  const cols = fields?.map((f) => f.name) ?? Object.keys(rows[0]);
  const numeric = new Set(fields?.filter((f) => [20, 21, 23, 700, 701, 1700].includes(f.dataTypeID)).map((f) => f.name));
  const statusCols = new Set(['status', 't_plus_1_check', 'settlement_status', 'from_status', 'to_status']);
  const head = cols.map((c) => `<th>${esc(c)}</th>`).join('');
  const body = rows.map((r) => '<tr>' + cols.map((c) => {
    const v = r[c];
    if (numeric.has(c)) {
      const isMoney = /amount|notional|paid|received|cash|<=|1Y|>5Y/i.test(c);
      return `<td class="num">${isMoney ? money(v) : esc(v)}</td>`;
    }
    if (statusCols.has(c) && typeof v === 'string') return `<td>${statusPill(v)}</td>`;
    if (c === 'trade_ref' && typeof v === 'string') return `<td><a href="#/trade/${esc(v)}">${esc(v)}</a></td>`;
    if (v !== null && typeof v === 'object') return `<td><code>${esc(JSON.stringify(v))}</code></td>`;
    if (typeof v === 'boolean') return `<td>${v ? 'yes' : 'no'}</td>`;
    return `<td>${esc(v)}</td>`;
  }).join('') + '</tr>').join('');
  return `<div class="table-wrap"><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------------------------------------------------------------- state
let currentUser = localStorage.getItem('irs-demo-user') || 'MO_JCHEN';
let blotterFilter = 'ALL';
// Fade the content in only when the page changes, not when an action re-renders the same page.
let fadeNext = true;
// Number of automated Vitest tests (tests/*.test.ts); keep in step with `npm test`.
const AUTOMATED_TESTS = 67;

// ---------------------------------------------------------------- layout
const NAV: [string, string, string][] = [
  ['Project', '#/', 'Overview'],
  ['Project', '#/learn', 'Learn the story'],
  ['Analysis', '#/brd', 'BRD / FRD'],
  ['Analysis', '#/flows', 'Process flows'],
  ['Analysis', '#/model', 'Data model'],
  ['Testing (UAT)', '#/uat-dashboard', 'UAT dashboard'],
  ['Testing (UAT)', '#/uat', 'UAT plan'],
  ['Testing (UAT)', '#/uat-results', 'Scenarios & results'],
  ['Testing (UAT)', '#/defects', 'Defect log'],
  ['Live demo', '#/blotter', 'Trade blotter'],
  ['Live demo', '#/heatmap', 'Risk heatmap'],
  ['Live demo', '#/landscape', '3D cash-flow landscape'],
  ['Live demo', '#/new', 'Capture a trade'],
  ['Live demo', '#/sql', 'SQL workbench'],
];

async function shell(inner: string) {
  const users = await q<{ user_id: string; full_name: string }>('SELECT user_id, full_name FROM app_user ORDER BY role, user_id');
  const bd = (await q<{ business_date: string }>('SELECT business_date FROM system_date'))[0].business_date;
  const hash = location.hash || '#/';
  const fade = fadeNext;
  fadeNext = false;
  let group = '';
  const nav = NAV.map(([g, href, label]) => {
    const head = g !== group ? `<div class="group">${g}</div>` : '';
    group = g;
    const active = hash === href || (href !== '#/' && href !== '#/uat' && hash.startsWith(href + '/')) || (href === '#/blotter' && hash.startsWith('#/trade'));
    return `${head}<a href="${href}" class="${active ? 'active' : ''}">${label}</a>`;
  }).join('');
  app.innerHTML = `
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">IRS Trade Lifecycle<small>Business analysis portfolio project</small></div>
      <div class="side-tools">${themeButtonHtml()}</div>
      <nav class="nav">${nav}</nav>
      <div class="foot">
        <p>Sairaj Jadhav · Dec 2026<br/>Personal project. Fictional firm and data.</p>
        <p><a href="${REPO}" target="_blank" rel="noopener">Source on GitHub ↗</a></p>
      </div>
    </aside>
    <div class="main">
      <div class="topbar">
        <span>Business date <span class="date">${esc(bd)}</span></span>
        <button class="btn small" id="eod" title="Roll to the next weekday and run the end-of-day batch">Run end of day ▸</button>
        <span class="spacer"></span>
        ${tourButtonHtml()}
        <button class="btn small" id="guideBtn" title="Explain this page">? Guide</button>
        <label title="Show explanations after each action"><input type="checkbox" id="guideOn" ${guideEnabled() ? 'checked' : ''}> Explain my actions</label>
        <label>Acting as
          <select id="actor">${users.map((u) => `<option value="${u.user_id}" ${u.user_id === currentUser ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('')}</select>
        </label>
        <button class="btn small" id="reset" title="Reload the original sample data">Reset demo data</button>
      </div>
      <div class="content${fade ? ' page-in' : ''}">${inner}</div>
    </div>
  </div>`;
  document.getElementById('actor')!.addEventListener('change', (e) => {
    currentUser = (e.target as HTMLSelectElement).value;
    localStorage.setItem('irs-demo-user', currentUser);
    route();
  });
  wireThemeButton();
  wireTourButton();
  document.getElementById('guideBtn')!.addEventListener('click', () => showPageHint(location.hash || '#/'));
  document.getElementById('guideOn')!.addEventListener('change', (e) => setGuideEnabled((e.target as HTMLInputElement).checked));
  document.getElementById('eod')!.addEventListener('click', async () => {
    try {
      const r = (await q<{ r: Record<string, number | string> }>('SELECT roll_business_date() AS r'))[0].r;
      await route();
      const failed = (await q<{ n: number }>(`SELECT count(*)::int AS n FROM settlement WHERE status = 'FAILED'`))[0].n;
      guide(`End of day run for ${r.business_date}`,
        `The overnight batch moved the system to the next business day and processed the book:<ul>
          <li><b>${r.activated}</b> confirmed trade(s) reached their effective date and went LIVE</li>
          <li><b>${r.rate_resets}</b> floating rate(s) were fixed for a new interest period</li>
          <li><b>${r.instructed}</b> payment(s) due in the next two days were instructed</li>
          <li><b>${r.settled}</b> payment(s) settled with the counterparty</li>
          <li><b>${r.matured}</b> trade(s) made their final payment and MATURED</li></ul>`,
        failed ? `${failed} payment(s) failed. Find them in the blotter's exceptions.` : 'open the blotter or a trade to see the changes.');
    } catch (e) { explainRefusal(errMsg(e)); }
  });
  document.getElementById('reset')!.addEventListener('click', async () => {
    app.innerHTML = loadingHtml('Resetting demo data…');
    await resetDb((s) => (app.innerHTML = loadingHtml(s)));
    await route();
    guide('Demo data reset', 'Everything is back to the original sample book on 15 Dec 2026. Changes are saved in your browser only.', undefined, 'info');
  });
}

const loadingHtml = (s: string) => `<div class="loading"><div><div class="spin"></div>${esc(s)}</div></div>`;

// ---------------------------------------------------------------- pages
async function pageOverview() {
  const [counts] = await q<{ trades: number; events: number; cashflows: number; settlements: number; tables: number; functions: number }>(`
    SELECT (SELECT count(*)::int FROM trade) trades, (SELECT count(*)::int FROM lifecycle_event) events,
           (SELECT count(*)::int FROM cashflow) cashflows, (SELECT count(*)::int FROM settlement) settlements,
           (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'irs' AND table_type = 'BASE TABLE') tables,
           (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'irs') functions`);
  const metric = (value: number, label: string, suffix = '') =>
    `<div class="metric" role="group" aria-label="${value}${esc(suffix)} ${esc(label)}"><div class="value" aria-hidden="true"><span data-count="${value}">${value}</span>${esc(suffix)}</div><div class="label" aria-hidden="true">${esc(label)}</div></div>`;
  await shell(`
  <section class="hero">
    <p class="eyebrow">OTC Derivatives Trade Lifecycle · Vanilla Interest Rate Swap</p>
    <h1 class="typewriter" id="heroTitle"><span class="tw-text" aria-hidden="true">From trade capture to settlement</span><span class="caret" aria-hidden="true"></span></h1>
    <p>A business-analysis project that follows a fixed-for-floating interest rate swap from execution through booking,
       confirmation, rate resets and settlement to maturity. It pairs the analysis documents a BA would write
       (BRD/FRD, user stories, acceptance criteria, process flows, FpML data mapping) with a working PostgreSQL model
       that enforces the same rules.</p>
    <p>The database runs in your browser (PostgreSQL compiled to WebAssembly). Everything you change is saved locally and can be reset.</p>
    <p class="hero-cta"><a class="btn primary" href="#/learn">📖 New to swaps? Learn the story in 10 minutes</a></p>
    <div class="tags"><span>BRD / FRD</span><span>16 functional requirements</span><span>10 user stories</span><span>Process &amp; state flows</span><span>PostgreSQL + PL/pgSQL</span><span>FpML mapping</span><span>UAT: 20 scenarios, 2 cycles</span><span>67 automated tests</span><span>3D view (three.js)</span><span>TypeScript</span><span>CI</span></div>
  </section>

  <section class="metrics" aria-label="Key numbers">
    ${metric(counts.tables, 'PostgreSQL tables')}
    ${metric(counts.functions, 'database functions')}
    ${metric(AUTOMATED_TESTS, 'automated tests passing')}
    ${metric(uatPassed, 'UAT scenarios passed', `/${uatTotal}`)}
  </section>

  <div class="grid cols-3">
    <a class="card" href="#/learn"><h3>📖 Learn the story</h3><p>The whole project as a lesson for a beginner: what a swap is (with a real trade from the data, animated), who is involved, each lifecycle step linked to the demo, how it was tested, and a checkpoint per chapter.</p></a>
    <a class="card" href="#/brd"><h3>📄 Requirements (BRD / FRD)</h3><p>Background, scope, objectives, business and functional requirements, user stories with Given/When/Then acceptance criteria, business rules, FpML mapping, traceability.</p></a>
    <a class="card" href="#/flows"><h3>🔀 Process flows</h3><p>Swim-lane flow across Front Office, Middle Office, counterparty, Operations and the batch; trade status state model; confirmation break sequence; end-of-day steps.</p></a>
    <a class="card" href="#/model"><h3>🗄️ Data model</h3><p>Entity-relationship diagram, data dictionary and the database functions that implement the lifecycle engine.</p></a>
    <a class="card" href="#/uat-dashboard"><h3>✅ UAT package</h3><p>UAT plan with entry/exit criteria, 20 scenarios traced to user stories, two execution cycles (15/20 then 20/20) and a defect log with root causes and fixes.</p></a>
    <a class="card" href="#/blotter"><h3>📊 Trade blotter</h3><p>${counts.trades} sample trades in every status, exception alerts, and a detail page per trade with actions, confirmations, settlements, cash flows and audit trail.</p></a>
    <a class="card" href="#/heatmap"><h3>🌡️ Risk heatmap</h3><p>Net PV01 of the open book by currency and tenor, computed live from the database. Buckets over the risk limit pulse; click one to drill down to its trades.</p></a>
    <a class="card" href="#/landscape"><h3>🧊 3D cash-flow landscape</h3><p>Every monthly net payment in the book as an interactive 3D surface (three.js): receive vs pay, settled vs projected, with today's date marked. Click any bar to open the trade.</p></a>
    <a class="card" href="#/new"><h3>✍️ Capture a trade</h3><p>Book a new swap. Validation for ISDA, SSIs, rate tolerance and user role happens in the database.</p></a>
    <a class="card" href="#/sql"><h3>🧮 SQL workbench</h3><p>Eleven business queries (ageing, settlement ladder, exposures, exceptions, data quality) and a free-form SQL editor.</p></a>
  </div>

  <h2>Try these scenarios</h2>
  <div class="card">
    <ol class="steps">
      <li><b>Resolve a confirmation break.</b> Open <a href="#/trade/IRS-0007">IRS-0007</a> (disputed: client says 3.125%, we booked 3.150%). Acting as J. Chen (middle office), amend the fixed rate to 3.125, send the confirmation again, then record the match.</li>
      <li><b>See the controls work.</b> Switch "Acting as" to a trader and try to book <a href="#/trade/IRS-0008">IRS-0008</a>. The database refuses: booking belongs to Middle Office.</li>
      <li><b>Hit a validation rule.</b> On <a href="#/new">Capture a trade</a>, choose counterparty BLUEHERON. The booking fails because there is no ISDA Master Agreement on file.</li>
      <li><b>Repair a failed payment.</b> <a href="#/trade/IRS-0003">IRS-0003</a> has a November payment that failed because the client's SSI had expired. Acting as R. Diaz (operations), re-instruct it, then run end of day.</li>
      <li><b>Move time forward.</b> Click <i>Run end of day</i> twice: <a href="#/trade/IRS-0010">IRS-0010</a> goes LIVE on its effective date and <a href="#/trade/IRS-0011">IRS-0011</a> pays its final coupon and matures.</li>
    </ol>
  </div>

  <h2>What is in the database right now</h2>
  <p class="note">${counts.trades} trades · ${counts.cashflows} scheduled cash flows · ${counts.settlements} settlements · ${counts.events} audit events. Built from <a href="${REPO}/blob/main/db/schema.sql" target="_blank">schema.sql</a> and <a href="${REPO}/blob/main/db/seed.sql" target="_blank">seed.sql</a>.</p>
  <p class="note">Personal portfolio project by Sairaj Jadhav, December 2026. Harbourfront Markets and every counterparty, LEI, account and rate are fictional. It is not based on any employer's systems or documents.</p>
  `);
  const stopType = typewriter(document.getElementById('heroTitle')!, 'From trade capture to settlement');
  const stopCount = countUpOnView(app);
  cleanup = () => { stopType(); stopCount(); };
}

async function renderDoc(md: string) {
  const html = await marked.parse(md);
  const fixed = html
    .replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (_m, code) => `<div class="mermaid">${code}</div>`)
    .replace(/href="process-flows\.md"/g, 'href="#/flows"')
    .replace(/href="data-model\.md"/g, 'href="#/model"')
    .replace(/href="BRD\.md"/g, 'href="#/brd"')
    .replace(/href="UAT-plan\.md"/g, 'href="#/uat"')
    .replace(/href="UAT-scenarios-and-results\.md"/g, 'href="#/uat-results"')
    .replace(/href="UAT-defect-log\.md"/g, 'href="#/defects"')
    .replace(/href="\.\.\/(uat\/[^"]+)"/g, `href="${REPO}/blob/main/$1" target="_blank"`)
    .replace(/href="\.\.\/(db\/[^"]+|tests[^"]*)"/g, `href="${REPO}/tree/main/$1" target="_blank"`);
  await shell(`<article class="doc">${fixed}</article>`);
  if (document.querySelector('.mermaid')) {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', flowchart: { htmlLabels: true, useMaxWidth: false }, state: { useMaxWidth: true }, er: { useMaxWidth: true }, sequence: { useMaxWidth: false } });
    await mermaid.run({ querySelector: '.mermaid' });
  }
}

async function pageBlotter() {
  const rows = await q(`SELECT * FROM v_trade_blotter ORDER BY trade_date DESC, trade_ref`);
  const statuses = ['ALL', ...new Set(rows.map((r) => r.status as string))];
  const shown = blotterFilter === 'ALL' ? rows : rows.filter((r) => r.status === blotterFilter);

  const ageing = queries.find((x) => x.name.startsWith('Q2'))!;
  const breaches = (await q(ageing.sql)).filter((r) => r.t_plus_1_check === 'BREACH');
  const failed = await q(`SELECT t.trade_ref, s.value_date, s.net_amount, s.currency FROM settlement s JOIN trade t USING (trade_id) WHERE s.status = 'FAILED'`);
  const maturing = await q(`SELECT trade_ref, maturity_date FROM trade WHERE status = 'LIVE' AND maturity_date <= (SELECT business_date + 7 FROM system_date)`);
  const alerts = [
    ...failed.map((f) => `<div class="alert bad">Failed settlement on <a href="#/trade/${f.trade_ref}">${f.trade_ref}</a>: ${f.currency} ${money(f.net_amount)} due ${f.value_date}.</div>`),
    ...breaches.map((b) => `<div class="alert warn"><a href="#/trade/${b.trade_ref}">${b.trade_ref}</a> unconfirmed for ${b.business_days_outstanding} business days (${b.status}). T+1 target breached.</div>`),
    ...maturing.map((m) => `<div class="alert info"><a href="#/trade/${m.trade_ref}">${m.trade_ref}</a> matures on ${m.maturity_date}.</div>`),
  ];

  await shell(`
    <h1>Trade blotter</h1>
    <p class="lead">All swaps booked by the fictional firm Harbourfront Markets. Click a trade to see its terms, cash flows, confirmations, settlements and audit trail, and to apply lifecycle events.</p>
    <h3>Exceptions needing attention</h3>
    <div class="alerts">${alerts.join('') || '<div class="alert info">No exceptions.</div>'}</div>
    <div class="chips">${statuses.map((s) => `<button class="chip ${s === blotterFilter ? 'on' : ''}" data-s="${s}">${s.replace('_', ' ')}</button>`).join('')}</div>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Trade</th><th>Counterparty</th><th>Book</th><th>Trade date</th><th>Maturity</th><th>Ccy</th><th>Notional</th><th>Direction</th><th>Fixed %</th><th>Float leg</th><th>Status</th><th>Next payment</th></tr></thead>
      <tbody>${shown.map((r) => `<tr class="click" data-ref="${r.trade_ref}">
        <td><a href="#/trade/${r.trade_ref}">${r.trade_ref}</a></td><td>${esc(r.counterparty)}</td><td>${esc(r.book)}</td>
        <td>${r.trade_date}</td><td>${r.maturity_date}</td><td>${r.currency}</td><td class="num">${money(r.notional, 0)}</td>
        <td>${r.direction}</td><td class="num">${Number(r.fixed_rate_pct).toFixed(3)}</td><td>${esc(r.float_leg)}</td>
        <td>${statusPill(r.status as string)}</td><td>${r.next_payment_date ?? ''}</td></tr>`).join('')}</tbody>
    </table></div>`);
  document.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => b.addEventListener('click', () => { blotterFilter = b.dataset.s!; route(); }));
  document.querySelectorAll<HTMLTableRowElement>('tr.click').forEach((tr) => tr.addEventListener('click', () => (location.hash = `#/trade/${tr.dataset.ref}`)));
}

const ACTION_INPUTS: Record<string, string> = {
  AMEND: `<input name="rate" type="number" step="0.001" placeholder="New fixed rate %" style="width:150px" required> <input name="reason" placeholder="Reason" style="width:170px">`,
  CONFIRMATION_DISPUTED: `<select name="field"><option>fixed_rate</option><option>notional</option><option>maturity_date</option><option>day_count</option><option>payment_frequency</option></select> <input name="detail" placeholder="Break detail" style="width:200px">`,
  EARLY_TERMINATION: `<input name="fee" type="number" step="1000" placeholder="Unwind fee" style="width:130px"> <select name="dir"><option>RECEIVE</option><option>PAY</option></select>`,
  CANCEL: `<input name="reason" placeholder="Reason" style="width:220px">`,
  SEND_CONFIRMATION: `<select name="method"><option>ELECTRONIC</option><option>PAPER</option></select>`,
};

async function pageTrade(ref: string) {
  const [t] = await q(`SELECT t.*, b.*, cp.legal_name, cp.lei AS cp_lei, cp.short_name, u.full_name AS trader,
      la.agreement_type, la.has_csa, la.governing_law
    FROM v_trade_blotter b JOIN trade t USING (trade_id) JOIN party cp ON cp.party_id = t.counterparty_id
    JOIN app_user u ON u.user_id = t.trader_id LEFT JOIN legal_agreement la ON la.counterparty_id = t.counterparty_id
    WHERE t.trade_ref = $1`, [ref]);
  if (!t) { await shell(`<h1>Trade ${esc(ref)} not found</h1><p><a href="#/blotter">Back to blotter</a></p>`); return; }
  const id = t.trade_id as number;
  const legs = await q(`SELECT l.*, p.short_name AS payer, r.short_name AS receiver FROM irs_leg l
    JOIN party p ON p.party_id = l.payer_party_id JOIN party r ON r.party_id = l.receiver_party_id WHERE trade_id = $1 ORDER BY leg_no`, [id]);
  const actions = await q(`SELECT a.event_type, e.description, e.allowed_role FROM allowed_transition a
    JOIN lifecycle_event_type e USING (event_type) WHERE a.from_status = $1 AND e.allowed_role <> 'SYSTEM'
    AND a.event_type NOT IN ('SETTLEMENT','SETTLEMENT_REPAIR') ORDER BY e.allowed_role, a.event_type`, [t.status]);
  const confs = await q(`SELECT confirmation_id, trade_version, method, platform, fpml_message_id, sent_ts, response_ts, status, break_field, break_detail FROM confirmation WHERE trade_id = $1 ORDER BY confirmation_id`, [id]);
  const setts = await q(`SELECT s.settlement_id, s.settlement_type, s.value_date, s.currency, s.net_amount, s.direction, s.status, s.fail_reason, ssi.account_ref, s.settled_ts
    FROM settlement s LEFT JOIN ssi USING (ssi_id) WHERE s.trade_id = $1 ORDER BY value_date DESC`, [id]);
  const cfs = await q(`SELECT c.payment_date, c.leg_no, l.leg_type, c.period_start, c.period_end, round(c.rate*100, 4) AS rate_pct, c.year_fraction, c.amount, c.status
    FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) WHERE c.trade_id = $1 ORDER BY c.payment_date, c.leg_no`, [id]);
  const events = await q(`SELECT e.*, u.full_name FROM lifecycle_event e JOIN app_user u ON u.user_id = e.actor_id WHERE trade_id = $1 ORDER BY event_ts DESC, event_id DESC`, [id]);
  const [me] = await q<{ role: string; full_name: string }>('SELECT role, full_name FROM app_user WHERE user_id = $1', [currentUser]);

  const actionHtml = actions.length
    ? actions.map((a) => `<form class="action" data-ev="${a.event_type}">
        <div class="what"><b>${a.event_type.replaceAll('_', ' ')}</b><small>${esc(a.description)} · role ${a.allowed_role}</small></div>
        ${ACTION_INPUTS[a.event_type] ?? ''}
        <button class="btn ${a.allowed_role === me.role ? 'primary' : ''} small" type="submit">Apply</button></form>`).join('')
    : `<p class="note">No manual events are allowed from status ${t.status}. ${t.status === 'LIVE' || t.status === 'CONFIRMED' ? 'Resets, settlements and maturity are run by the end-of-day batch.' : ''}</p>`;

  await shell(`
    <p class="note"><a href="#/blotter">← Blotter</a></p>
    <h1>${esc(ref)} ${statusPill(t.status)} <span class="pill">v${t.version}</span></h1>
    <p class="lead">${t.direction} ${t.currency} ${money(t.notional, 0)} ${Number(t.fixed_rate_pct).toFixed(3)}% vs ${esc(t.float_leg)}, ${t.effective_date} to ${t.maturity_date}, with ${esc(String(t.legal_name).replace(/\.$/, ''))}.</p>

    <div class="grid cols-2">
      <div class="card"><h3>Trade header</h3><div class="kv">
        <div><span>UTI</span><b>${esc(t.uti)}</b></div><div><span>Counterparty LEI</span><b>${esc(t.cp_lei)}</b></div>
        <div><span>Trade date</span><b>${t.trade_date}</b></div><div><span>Executed</span><b>${ts(t.execution_ts)}</b></div>
        <div><span>Effective</span><b>${t.effective_date}</b></div><div><span>Maturity</span><b>${t.maturity_date}</b></div>
        <div><span>Book</span><b>${esc(t.book)}</b></div><div><span>Trader</span><b>${esc(t.trader)}</b></div>
        <div><span>Legal agreement</span><b>${t.agreement_type ?? 'NONE'}${t.has_csa ? ' + CSA' : ''} (${t.governing_law ?? '-'})</b></div>
        <div><span>Clearing / venue</span><b>${t.clearing_status} / ${t.execution_venue}</b></div>
      </div></div>
      <div class="card"><h3>Lifecycle actions</h3>
        <p class="note">Acting as <b>${esc(me.full_name)}</b> (${me.role}). Buttons for other roles still run, so you can see the database reject them.</p>
        <div class="actions">${actionHtml}</div>
      </div>
    </div>

    <h2>Legs</h2>
    ${resultTable(legs.map((l) => ({ leg: l.leg_no, type: l.leg_type, payer: l.payer, receiver: l.receiver,
      rate_or_index: l.leg_type === 'FIXED' ? `${(Number(l.fixed_rate) * 100).toFixed(4)}%` : `${l.float_index}${Number(l.spread_bps) ? ` + ${l.spread_bps}bp` : ''}`,
      frequency: `${l.pay_freq_months}M`, day_count: l.day_count, bdc: l.bdc })))}

    <h2>Confirmations</h2>
    ${resultTable(confs)}

    <h2>Settlements</h2>
    ${setts.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Value date</th><th>Type</th><th>Ccy</th><th>Net amount</th><th>Direction</th><th>Status</th><th>SSI</th><th>Settled</th><th></th></tr></thead><tbody>
      ${setts.map((s) => `<tr><td>${s.value_date}</td><td>${s.settlement_type}</td><td>${s.currency}</td><td class="num">${money(s.net_amount)}</td><td>${s.direction}</td>
        <td>${statusPill(s.status)}${s.fail_reason ? `<br/><small class="neg">${esc(s.fail_reason)}</small>` : ''}</td><td>${esc(s.account_ref ?? '')}</td><td>${ts(s.settled_ts)}</td>
        <td>${s.status === 'FAILED' ? `<button class="btn small primary" data-repair="${s.settlement_id}">Re-instruct</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">No settlements yet.</p>'}

    <h2>Cash-flow schedule <span class="note">(${cfs.length} rows)</span></h2>
    ${resultTable(cfs)}

    <h2>Audit trail</h2>
    <div class="card"><ul class="timeline">
      ${events.map((e) => `<li><div class="t">${ts(e.event_ts)}</div><div><b>${e.event_type.replaceAll('_', ' ')}</b>
        ${e.from_status && e.from_status !== e.to_status ? `${statusPill(e.from_status)} → ${statusPill(e.to_status)}` : ''}
        <span class="note">by ${esc(e.full_name)}</span>
        ${e.details && Object.keys(e.details).length ? `<div class="d">${esc(JSON.stringify(e.details))}</div>` : ''}</div></li>`).join('')}
    </ul></div>`);

  document.querySelectorAll<HTMLFormElement>('form.action').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const type = f.dataset.ev!;
    const fd = new FormData(f);
    try {
      if (type === 'AMEND') {
        const rate = Number(fd.get('rate')) / 100;
        await q('SELECT amend_fixed_rate($1, $2, $3, $4)', [id, rate, currentUser, fd.get('reason') || 'Amendment']);
      } else {
        const details: Record<string, unknown> = {};
        if (type === 'CONFIRMATION_DISPUTED') { details.break_field = fd.get('field'); details.break_detail = fd.get('detail') || null; }
        if (type === 'EARLY_TERMINATION') { details.unwind_fee = Number(fd.get('fee') || 0); details.fee_direction = fd.get('dir'); }
        if (type === 'CANCEL') details.reason = fd.get('reason') || null;
        if (type === 'SEND_CONFIRMATION') details.method = fd.get('method');
        await q('SELECT apply_lifecycle_event($1, $2, $3, $4::jsonb)', [id, type, currentUser, JSON.stringify(details)]);
      }
      const [last] = await q<{ event_type: string; from_status: string; to_status: string; details: Record<string, unknown> }>(
        'SELECT event_type, from_status, to_status, details FROM lifecycle_event WHERE trade_id = $1 ORDER BY event_id DESC LIMIT 1', [id]);
      await route();
      explainEvent(type, ref, { ...last.details, __from: last.from_status, __to: last.to_status });
    } catch (e) { explainRefusal(errMsg(e)); }
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-repair]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await q('SELECT reinstruct_settlement($1, $2)', [Number(b.dataset.repair), currentUser]);
      await route();
      guide('Failed payment repaired', 'Operations attached the settlement instruction that is valid today and put the payment back in the queue. The fix is logged as a SETTLEMENT REPAIR event in the audit trail.',
        'click <i>Run end of day</i>: the payment settles and leaves the exceptions list.');
    } catch (e) { explainRefusal(errMsg(e)); }
  }));
}

async function pageNew() {
  const cps = await q<{ short_name: string; legal_name: string; isda: boolean }>(`SELECT short_name, legal_name,
      EXISTS (SELECT 1 FROM legal_agreement la WHERE la.counterparty_id = p.party_id) AS isda FROM party p WHERE NOT is_internal ORDER BY short_name`);
  const books = await q<{ book_code: string }>('SELECT book_code FROM book ORDER BY book_code');
  const [d] = await q<{ bd: string; eff: string; mat: string; next: string }>(`SELECT business_date::text bd,
      adjust_bdc(business_date + 2, 'FOLLOWING')::text eff, (adjust_bdc(business_date + 2, 'FOLLOWING') + interval '5 years')::date::text mat,
      'IRS-' || lpad((count(t.*) + 1)::text, 4, '0') AS next FROM system_date LEFT JOIN trade t ON true GROUP BY business_date`);
  const [me] = await q<{ role: string; full_name: string }>('SELECT role, full_name FROM app_user WHERE user_id = $1', [currentUser]);
  await shell(`
    <h1>Capture a trade</h1>
    <p class="lead">Front Office trade capture for a vanilla IRS. The form calls <code>book_irs_trade()</code>, which checks the user's role, the ISDA Master Agreement, settlement instructions, rate tolerance and index, then creates the trade, both legs, a UTI, the cash-flow schedule and the EXECUTION audit event.</p>
    ${me.role !== 'TRADER' ? `<div class="alert warn" style="margin-bottom:14px">You are acting as ${esc(me.full_name)} (${me.role}). Only traders can capture trades; switch "Acting as" to a trader, or submit anyway to see the database refuse.</div>` : ''}
    <form class="card form" id="f">
      <label>Trade reference<input name="ref" value="${d.next}" required></label>
      <label>Counterparty<select name="cp">${cps.map((c) => `<option value="${c.short_name}">${c.short_name}: ${esc(c.legal_name)}${c.isda ? '' : ' (no ISDA)'}</option>`).join('')}</select></label>
      <label>Book<select name="book">${books.map((b) => `<option>${b.book_code}</option>`).join('')}</select></label>
      <label>Direction<select name="dir"><option value="pay">We pay fixed</option><option value="rec">We receive fixed</option></select></label>
      <label>Currency<select name="ccy"><option>USD</option><option>CAD</option></select></label>
      <label>Floating index<select name="idx"><option>USD-SOFR</option><option>CAD-CORRA</option></select></label>
      <label>Notional<input name="notional" type="number" value="25000000" min="0" step="1000" required></label>
      <label>Fixed rate (%)<input name="rate" type="number" value="3.50" step="0.0001" required></label>
      <label>Spread on float (bp)<input name="spread" type="number" value="0" step="0.5"></label>
      <label>Trade date<input name="td" type="date" value="${d.bd}" required></label>
      <label>Effective date<input name="eff" type="date" value="${d.eff}" required></label>
      <label>Maturity date<input name="mat" type="date" value="${d.mat}" required></label>
      <label>Fixed leg frequency<select name="ff"><option value="6">Semi-annual</option><option value="12">Annual</option><option value="3">Quarterly</option></select></label>
      <label>Float leg frequency<select name="lf"><option value="3">Quarterly</option><option value="1">Monthly</option><option value="6">Semi-annual</option><option value="12">Annual</option></select></label>
      <label>Fixed day count<select name="fdc"><option>30/360</option><option>ACT/360</option><option>ACT/365F</option></select></label>
      <label>Float day count<select name="ldc"><option>ACT/360</option><option>ACT/365F</option></select></label>
      <div class="full"><button class="btn primary" type="submit">Book trade</button>
        <span class="note">Try BLUEHERON (no ISDA), CEDARPOINT in CAD (no SSI), or a 35% fixed rate to see validations.</span></div>
    </form>`);
  const f = document.getElementById('f') as HTMLFormElement;
  const ccy = f.elements.namedItem('ccy') as HTMLSelectElement;
  const idx = f.elements.namedItem('idx') as HTMLSelectElement;
  const ldc = f.elements.namedItem('ldc') as HTMLSelectElement;
  ccy.addEventListener('change', () => { idx.value = ccy.value === 'CAD' ? 'CAD-CORRA' : 'USD-SOFR'; ldc.value = ccy.value === 'CAD' ? 'ACT/365F' : 'ACT/360'; });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(f)) as Record<string, string>;
    try {
      await q(`SELECT book_irs_trade($1,$2,$3,$4,$5::date,$6::date,$7::date,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, [
        v.ref, v.book, v.cp, currentUser, v.td, v.eff, v.mat, Number(v.notional), v.ccy, v.dir === 'pay',
        Number(v.rate) / 100, v.idx, Number(v.spread || 0), Number(v.ff), Number(v.lf), v.fdc, v.ldc]);
      const [t] = await q<{ uti: string; n: number }>(`SELECT uti, (SELECT count(*)::int FROM cashflow c WHERE c.trade_id = t.trade_id) AS n FROM trade t WHERE trade_ref = $1`, [v.ref]);
      location.hash = `#/trade/${v.ref}`;
      setTimeout(() => guide(`${v.ref} captured`, `The trade passed every booking check (legal agreement, settlement instructions, rate tolerance, dates). It received UTI <code>${t.uti}</code> for regulatory reporting and ${t.n} scheduled cash flows. Status <span class="pill">EXECUTED</span>.`,
        'switch <i>Acting as</i> to J. Chen (middle office) and <i>Book</i> it.'), 300);
    } catch (e) { explainRefusal(errMsg(e)); }
  });
}

let currentQuery = 0;
async function pageSql() {
  const sel = queries[currentQuery];
  await shell(`
    <h1>SQL workbench</h1>
    <p class="lead">Run the sample business queries from <a href="${REPO}/blob/main/db/queries.sql" target="_blank">queries.sql</a> or write your own against the <code>irs</code> schema. This is real PostgreSQL running in your browser.</p>
    <div class="sqlpage">
      <div class="qlist">${queries.map((x, i) => `<button data-i="${i}" class="${i === currentQuery ? 'on' : ''}">${esc(x.name)}</button>`).join('')}</div>
      <div>
        <p class="note" id="desc">${esc(sel?.desc ?? '')}</p>
        <textarea class="sql" id="sql" spellcheck="false">${esc(sel?.sql ?? '')}</textarea>
        <p><button class="btn primary" id="run">Run (Ctrl+Enter)</button> <span class="note" id="meta"></span></p>
        <div id="out"></div>
      </div>
    </div>`);
  const ta = document.getElementById('sql') as HTMLTextAreaElement;
  const run = async () => {
    const out = document.getElementById('out')!;
    const meta = document.getElementById('meta')!;
    const t0 = performance.now();
    try {
      const res = await db.query(ta.value);
      meta.textContent = `${res.rows.length} rows · ${(performance.now() - t0).toFixed(0)} ms`;
      out.innerHTML = res.fields.length ? resultTable(res.rows as Record<string, unknown>[], res.fields) : `<p class="note">Statement executed. ${res.affectedRows ?? 0} rows affected.</p>`;
    } catch (e) {
      meta.textContent = '';
      out.innerHTML = `<div class="alert bad">${esc(errMsg(e))}</div>`;
    }
  };
  document.getElementById('run')!.addEventListener('click', run);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } });
  document.querySelectorAll<HTMLButtonElement>('.qlist button').forEach((b) => b.addEventListener('click', () => { currentQuery = Number(b.dataset.i); route(); }));
  run();
}

async function pageLearn() {
  const rows = await q<CashflowRow>(`SELECT c.payment_date::text AS payment_date, l.leg_type, c.amount, c.rate
      FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) JOIN trade t ON t.trade_id = c.trade_id
     WHERE t.trade_ref = 'IRS-0004' AND c.status <> 'CANCELLED' ORDER BY c.payment_date, l.leg_type`);
  const ctx = { quarters: pairFlows(rows), automatedTests: AUTOMATED_TESTS, money };
  await shell(storyHtml(ctx));
  cleanup = wireStory(app, ctx, startTour);
}

async function pageUatDashboard() {
  await shell(uatDashboardHtml(uatSummary(), esc));
  cleanup = wireUatDashboard();
}

async function pageHeatmap() {
  const rows = await q<RiskRow>(RISK_SQL);
  const grid = buildRiskGrid(rows);
  const bd = (await q<{ d: string }>('SELECT business_date::text AS d FROM system_date'))[0].d;
  const fmt = { esc, money, pill: statusPill };
  await shell(heatmapHtml(grid, bd, fmt));
  wireHeatmap(grid, fmt);
}

async function pageLandscape() {
  const pts = await q<FlowPoint & { net: string }>(`
    WITH bd AS (SELECT business_date FROM system_date),
    flows AS (
      SELECT t.trade_ref, cp.short_name AS counterparty, t.status, c.payment_date, c.status AS cf_status,
             CASE WHEN l.receiver_party_id = t.our_party_id THEN 1 ELSE -1 END *
             coalesce(c.amount, round(t.notional * (
               (SELECT rf.rate FROM rate_fixing rf WHERE rf.float_index = l.float_index AND rf.fixing_date <= bd.business_date
                 ORDER BY rf.fixing_date DESC LIMIT 1) + l.spread_bps / 10000) * c.year_fraction, 2)) AS amt,
             EXISTS (SELECT 1 FROM settlement s WHERE s.trade_id = t.trade_id AND s.value_date = c.payment_date AND s.status = 'FAILED') AS failed
        FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) JOIN trade t ON t.trade_id = c.trade_id
        JOIN party cp ON cp.party_id = t.counterparty_id CROSS JOIN bd
       WHERE c.status <> 'CANCELLED')
    SELECT trade_ref, counterparty, status, date_trunc('month', payment_date)::date::text AS month, sum(amt) AS net,
           CASE WHEN bool_or(cf_status = 'PROJECTED') THEN 'PROJECTED' WHEN bool_or(failed) THEN 'FAILED'
                WHEN bool_and(cf_status = 'SETTLED') THEN 'SETTLED' ELSE 'KNOWN' END AS kind
      FROM flows GROUP BY 1, 2, 3, 4 ORDER BY 1, 4`);
  const points: FlowPoint[] = pts.map((p) => ({ ...p, net: Number(p.net) }));
  const bd = (await q<{ d: string }>('SELECT business_date::text AS d FROM system_date'))[0].d;
  const byTradeYear = new Map<string, Map<string, number>>();
  const years = [...new Set(points.map((p) => p.month.slice(0, 4)))].sort();
  for (const p of points) {
    const m = byTradeYear.get(p.trade_ref) ?? new Map();
    m.set(p.month.slice(0, 4), (m.get(p.month.slice(0, 4)) ?? 0) + p.net);
    byTradeYear.set(p.trade_ref, m);
  }
  await shell(`
    <h1>3D cash-flow landscape</h1>
    <p class="lead">Every net interest payment in the book, built live from the database: one row per swap, one bar per month.
      Height is the net amount for that month. Faded bars are future floating payments projected at the latest fixing.</p>
    <div class="legend">
      <span><i class="sw" style="background:#257de0"></i>We receive (bar up)</span>
      <span><i class="sw" style="background:#ec4647"></i>We pay (bar down)</span>
      <span><i class="sw" style="background:#257de0;opacity:.38"></i>Projected</span>
      <span><i class="sw" style="background:#fbb315"></i>Payment failed</span>
      <span class="note">Drag to rotate · scroll to zoom · right-drag to pan · click a bar to open the trade</span>
    </div>
    <div class="scene-wrap" id="scene"><div class="scene-tip" id="tip"></div></div>
    <details class="card" style="margin-top:16px"><summary><b>Data table</b>: net cash by trade and year (same data as the 3D view)</summary>
      <div class="table-wrap" style="margin-top:10px"><table class="data"><thead><tr><th>Trade</th>${years.map((y) => `<th>${y}</th>`).join('')}</tr></thead><tbody>
      ${[...byTradeYear.entries()].map(([ref, m]) => `<tr><td><a href="#/trade/${ref}">${ref}</a></td>${years.map((y) => `<td class="num">${m.has(y) ? money(m.get(y), 0) : ''}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div></details>`);
  const { mountLandscape } = await import('./landscape');
  const host = document.getElementById('scene')!;
  cleanup = mountLandscape(host, document.getElementById('tip')!, points, bd, (ref) => (location.hash = `#/trade/${ref}`));
}

// ---------------------------------------------------------------- router
let cleanup: (() => void) | null = null;
async function route() {
  const h = location.hash || '#/';
  if (cleanup) { cleanup(); cleanup = null; }
  try {
    if (h === '#/' || h === '') await pageOverview();
    else if (h === '#/learn') await pageLearn();
    else if (h === '#/brd') await renderDoc(brdMd);
    else if (h === '#/flows') await renderDoc(flowsMd);
    else if (h === '#/model') await renderDoc(modelMd);
    else if (h === '#/uat-dashboard') await pageUatDashboard();
    else if (h === '#/uat') await renderDoc(uatPlanMd);
    else if (h === '#/uat-results') await renderDoc(uatResultsMd);
    else if (h === '#/defects') await renderDoc(defectsMd);
    else if (h === '#/blotter') await pageBlotter();
    else if (h === '#/heatmap') await pageHeatmap();
    else if (h === '#/landscape') await pageLandscape();
    else if (h.startsWith('#/trade/')) await pageTrade(decodeURIComponent(h.slice(8)));
    else if (h === '#/new') await pageNew();
    else if (h === '#/sql') await pageSql();
    else await pageOverview();
    pageHint(h);
  } catch (e) {
    app.innerHTML = `<div class="content"><div class="alert bad">Something went wrong: ${esc(errMsg(e))}</div></div>`;
    console.error(e);
  }
}

window.addEventListener('hashchange', () => { closeGuide(); fadeNext = true; route(); window.scrollTo(0, 0); });

initTheme();
(async () => {
  app.innerHTML = loadingHtml('Starting PostgreSQL (WebAssembly)…');
  await initDb((s) => (app.innerHTML = loadingHtml(s)));
  await route();
  maybeAutoStartTour();
})();
