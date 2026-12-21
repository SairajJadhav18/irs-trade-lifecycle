// Risk heatmap page body: currency x tenor grid of net PV01 with drill-down to the trades.
import './heatmap.css';
import { TENOR_BUCKETS, BUCKET_PV01_LIMIT, type RiskGrid, type RiskCell } from './risk';

interface Fmt {
  esc: (v: unknown) => string;
  money: (v: unknown, dp?: number) => string;
  pill: (s: string) => string;
}

const k = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1000 ? `${(a / 1000).toFixed(a >= 100_000 ? 0 : 1)}k` : a.toFixed(0);
  return `${n < 0 ? '−' : n > 0 ? '+' : ''}${s}`;
};

export function heatmapHtml(g: RiskGrid, bd: string, f: Fmt) {
  const cellHtml = (c: RiskCell) => {
    const empty = !c.trades.length;
    const tone = empty ? 'empty' : c.pv01 >= 0 ? 'pos' : 'neg';
    const label = empty
      ? `${c.currency} ${c.bucket}: no open trades`
      : `${c.currency} ${c.bucket}: net PV01 ${k(c.pv01)} ${c.currency} per bp, ${c.trades.length} trade(s)${c.large ? ', over the bucket limit' : ''}. Click for trades.`;
    return `<button class="hm-cell ${tone} ${c.large ? 'large' : ''} ${c.intensity > 0.5 ? 'deep' : ''}" style="--t:${c.intensity.toFixed(3)}"
        data-ccy="${c.currency}" data-bucket="${c.bucket}" ${empty ? 'disabled' : ''} title="${f.esc(label)}" aria-label="${f.esc(label)}">
        ${empty ? '<span class="hm-dash">·</span>' : `<span class="hm-val">${k(c.pv01)}</span><span class="hm-sub">${c.trades.length} trade${c.trades.length > 1 ? 's' : ''} · ${f.money(c.notional / 1e6, 0)}m</span>${c.large ? '<span class="hm-flag">▲ over limit</span>' : ''}`}
      </button>`;
  };
  return `
    <h1>Risk heatmap</h1>
    <p class="lead">Interest rate sensitivity of the open book, computed live from the swap database for business date ${f.esc(bd)}:
      net <b>PV01</b> (value change for a 1 basis point rise in rates) by currency and remaining tenor.
      Paying fixed gains when rates rise, receiving fixed loses. Buckets at or above the ${BUCKET_PV01_LIMIT.toLocaleString('en-US')} per bp limit pulse.
      Click a bucket to see the trades behind it.</p>
    <div class="legend hm-legend">
      <span><i class="sw" style="background:var(--hm-pos)"></i>Gains if rates rise (net pay fixed)</span>
      <span><i class="sw" style="background:var(--hm-neg)"></i>Loses if rates rise (net receive fixed)</span>
      <span><i class="sw hm-sw-limit"></i>Over the bucket limit</span>
      <span class="note">Deeper colour = larger exposure. Figures are in each row's own currency.</span>
    </div>
    <div class="hm-wrap glass-panel">
      <div class="hm-grid" style="--cols:${TENOR_BUCKETS.length}" role="grid" aria-label="Net PV01 by currency and tenor">
        <div class="hm-corner">Ccy \\ tenor</div>
        ${TENOR_BUCKETS.map((b) => `<div class="hm-head">${b}</div>`).join('')}
        <div class="hm-head">Net</div>
        ${g.currencies.map((ccy) => `
          <div class="hm-row-head">${ccy}</div>
          ${g.cells.filter((c) => c.currency === ccy).map(cellHtml).join('')}
          <div class="hm-total">${k(g.totals[ccy])}</div>`).join('')}
      </div>
    </div>
    <div id="hm-drill" class="hm-drill" aria-live="polite"><p class="note">Select a bucket to drill down to its trades.</p></div>
    <details class="card" style="margin-top:16px"><summary><b>How it is calculated</b></summary>
      <p>For each open swap (not matured, terminated or cancelled): PV01 = notional × annuity factor × 0.0001, where the annuity factor
      (1 − (1 + r)<sup>−T</sup>) / r uses the fixed rate r and the remaining years T from today (or from the effective date for forward-starting trades).
      The sign is + for pay fixed and − for receive fixed. Trades are bucketed by years from the business date to maturity.
      It is a first-order approximation of the kind a BA would spec for a risk dashboard, not a full curve-based risk engine.
      The SQL lives in <code>web/src/risk.ts</code> and is covered by tests.</p>
    </details>`;
}

export function wireHeatmap(g: RiskGrid, f: Fmt) {
  const drill = document.getElementById('hm-drill')!;
  const show = (btn: HTMLButtonElement) => {
    document.querySelectorAll('.hm-cell.on').forEach((x) => x.classList.remove('on'));
    btn.classList.add('on');
    const c = g.cells.find((x) => x.currency === btn.dataset.ccy && x.bucket === btn.dataset.bucket)!;
    drill.innerHTML = `
      <h2>${c.currency} ${c.bucket}: net PV01 ${k(c.pv01)} per bp ${c.large ? '<span class="pill bad">Over limit</span>' : ''}</h2>
      <div class="table-wrap"><table class="data"><thead><tr><th>Trade</th><th>Counterparty</th><th>Status</th><th>Direction</th>
        <th class="num">Notional</th><th class="num">Fixed %</th><th>Maturity</th><th class="num">Years left</th><th class="num">PV01</th></tr></thead><tbody>
      ${[...c.trades].sort((a, b) => Math.abs(b.pv01) - Math.abs(a.pv01)).map((t) => `<tr class="click" data-ref="${f.esc(t.trade_ref)}">
        <td><a href="#/trade/${f.esc(t.trade_ref)}">${f.esc(t.trade_ref)}</a></td><td>${f.esc(t.counterparty)}</td><td>${f.pill(t.status)}</td>
        <td>${t.pay_fixed ? 'PAY FIXED' : 'RECEIVE FIXED'}</td><td class="num">${f.money(t.notional, 0)}</td>
        <td class="num">${(t.fixed_rate * 100).toFixed(3)}</td><td>${f.esc(t.maturity_date)}</td><td class="num">${t.tenor_years.toFixed(2)}</td>
        <td class="num">${f.money(t.pv01, 0)}</td></tr>`).join('')}
      </tbody></table></div>`;
    drill.querySelectorAll<HTMLTableRowElement>('tr.click').forEach((tr) => tr.addEventListener('click', () => (location.hash = `#/trade/${tr.dataset.ref}`)));
    drill.classList.remove('in'); void drill.offsetWidth; drill.classList.add('in');
  };
  document.querySelectorAll<HTMLButtonElement>('.hm-cell:not([disabled])').forEach((b) => b.addEventListener('click', () => show(b)));
  // Open the largest bucket by default so the drill-down is visible straight away.
  const top = [...g.cells].sort((a, b) => b.intensity - a.intensity)[0];
  const btn = top && document.querySelector<HTMLButtonElement>(`.hm-cell[data-ccy="${top.currency}"][data-bucket="${top.bucket}"]`);
  if (btn && !btn.disabled) show(btn);
}
