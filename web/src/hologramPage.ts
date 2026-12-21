// "Swap hologram" page: reads one swap's legs and cash-flow schedule from the
// in-browser database, then shows it as a 3D hologram (three.js, lazy-loaded)
// with a HUD of the live terms. Falls back to a flat SVG view when WebGL is
// unavailable or the visitor chooses it.
import type { HoloFlow, HoloSwap, HoloHandle } from './hologram';

type Q = <T = Record<string, any>>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface PageDeps {
  q: Q;
  shell: (inner: string) => Promise<void>;
  esc: (v: unknown) => string;
  setCleanup: (fn: () => void) => void;
  rerender: () => void;
}

const KEY_TRADE = 'irs-holo-trade';
const KEY_FLAT = 'irs-holo-flat';
const KEY_PAUSE = 'irs-holo-paused';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n: number, dp = 0) => n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });

interface TradeRow {
  trade_ref: string; counterparty: string; status: string; currency: string; notional: string;
  direction: string; fixed_rate_pct: string; float_leg: string; effective_date: string; maturity_date: string;
  next_payment_date: string | null;
}
interface LegRow { leg_type: 'FIXED' | 'FLOAT'; we: 'PAY' | 'RECEIVE'; pay_freq_months: number; day_count: string; float_index: string | null; spread_bps: string; fixing: string | null }
interface FlowRow { leg_type: 'FIXED' | 'FLOAT'; payment_date: string; amount: string; status: HoloFlow['status']; estimated: boolean }

async function load(q: Q, ref: string) {
  const [t] = await q<TradeRow>(`SELECT trade_ref, counterparty, status, currency, notional, direction, fixed_rate_pct, float_leg,
      effective_date, maturity_date, next_payment_date FROM v_trade_blotter WHERE trade_ref = $1`, [ref]);
  if (!t) return null;
  const legs = await q<LegRow>(`
    SELECT l.leg_type, CASE WHEN l.payer_party_id = t.our_party_id THEN 'PAY' ELSE 'RECEIVE' END AS we,
           l.pay_freq_months, l.day_count, l.float_index, l.spread_bps,
           (SELECT rf.rate FROM rate_fixing rf, system_date sd WHERE rf.float_index = l.float_index AND rf.fixing_date <= sd.business_date
             ORDER BY rf.fixing_date DESC LIMIT 1) AS fixing
      FROM irs_leg l JOIN trade t USING (trade_id) WHERE t.trade_ref = $1 ORDER BY l.leg_no`, [ref]);
  const flows = await q<FlowRow>(`
    WITH bd AS (SELECT business_date FROM system_date)
    SELECT l.leg_type, c.payment_date, c.status, c.amount IS NULL AS estimated,
           coalesce(c.amount, round(t.notional * (
             (SELECT rf.rate FROM rate_fixing rf WHERE rf.float_index = l.float_index AND rf.fixing_date <= bd.business_date
               ORDER BY rf.fixing_date DESC LIMIT 1) + l.spread_bps / 10000) * c.year_fraction, 2)) AS amount
      FROM cashflow c JOIN irs_leg l USING (trade_id, leg_no) JOIN trade t ON t.trade_id = c.trade_id CROSS JOIN bd
     WHERE t.trade_ref = $1 AND c.status <> 'CANCELLED'
     ORDER BY c.payment_date, l.leg_no`, [ref]);
  const [{ d: businessDate }] = await q<{ d: string }>('SELECT business_date::text AS d FROM system_date');
  return { t, legs, flows, businessDate };
}

export async function pageHologram({ q, shell, esc, setCleanup, rerender }: PageDeps) {
  const trades = await q<{ trade_ref: string; counterparty: string; status: string }>(`
    SELECT t.trade_ref, cp.short_name AS counterparty, t.status FROM trade t JOIN party cp ON cp.party_id = t.counterparty_id
     WHERE EXISTS (SELECT 1 FROM cashflow c WHERE c.trade_id = t.trade_id AND c.status <> 'CANCELLED')
     ORDER BY (t.status = 'LIVE') DESC,
              (SELECT count(*) FROM cashflow c WHERE c.trade_id = t.trade_id AND c.status <> 'CANCELLED') DESC, t.trade_ref`);
  if (!trades.length) { await shell('<h1>Swap hologram</h1><p class="note">No trades with cash flows in the book.</p>'); return; }
  let ref = localStorage.getItem(KEY_TRADE) ?? '';
  if (!trades.some((x) => x.trade_ref === ref)) ref = trades[0].trade_ref;
  const data = await load(q, ref);
  if (!data) return;
  const { t, legs, flows, businessDate } = data;

  const fixed = legs.find((l) => l.leg_type === 'FIXED')!;
  const flt = legs.find((l) => l.leg_type === 'FLOAT')!;
  const next = t.next_payment_date;
  const nextOf = (leg: 'FIXED' | 'FLOAT') => flows.find((f) => f.leg_type === leg && f.status !== 'SETTLED' && f.payment_date >= businessDate);
  const nFix = nextOf('FIXED'), nFlt = nextOf('FLOAT');
  const onNext = (f: FlowRow | undefined) => (f && f.payment_date === next ? f : undefined);
  const signed = (f: FlowRow | undefined, l: LegRow) => (f ? Number(f.amount) * (l.we === 'RECEIVE' ? 1 : -1) : 0);
  const net = signed(onNext(nFix), fixed) + signed(onNext(nFlt), flt);
  const ccy = esc(t.currency);
  const fixRate = Number(t.fixed_rate_pct).toFixed(3);
  const floatName = esc(t.float_leg);
  const fixingPct = flt.fixing !== null ? (Number(flt.fixing) * 100).toFixed(3) + '%' : 'n/a';
  const freq = (m: number) => ({ 1: 'Monthly', 3: 'Quarterly', 6: 'Semi-annual', 12: 'Annual' }[m] ?? `${m}M`);
  const amt = (f: FlowRow | undefined) => (f ? `<b>${ccy} ${fmt(Number(f.amount))}${f.estimated ? ' <small>est.</small>' : ''}</b><br/><span class="holo-dim">on ${esc(f.payment_date)}</span>` : '—');

  const swap: HoloSwap = {
    ref: t.trade_ref, effective: t.effective_date, maturity: t.maturity_date, businessDate, nextPayment: next,
    fixedLabel: `FIXED ${fixRate}% · we ${fixed.we.toLowerCase()}`,
    floatLabel: `${t.float_leg} · we ${flt.we.toLowerCase()}`,
    flows: flows.map((f) => ({ leg: f.leg_type, payment_date: f.payment_date, amount: Math.abs(Number(f.amount)), status: f.status })),
  };

  const flat = localStorage.getItem(KEY_FLAT) === '1';
  const rm = reducedMotion();
  const paused = rm || localStorage.getItem(KEY_PAUSE) === '1';

  await shell(`
    <h1>Swap hologram</h1>
    <p class="lead">One swap from the live book, projected as a hologram: the tube is the notional over the swap's life,
      <span class="holo-c">cyan spokes</span> above it are fixed-leg coupons and <span class="holo-m">magenta spokes</span> below are floating-leg coupons,
      each sized against the largest coupon on its own leg. The white ring is today and the pulsing rings mark the next payment. Everything is read from the database each time the page opens.</p>
    <div class="holo-bar">
      <label>Trade <select id="holoTrade">${trades.map((x) => `<option value="${esc(x.trade_ref)}" ${x.trade_ref === ref ? 'selected' : ''}>${esc(x.trade_ref)} · ${esc(x.counterparty)} · ${esc(x.status)}</option>`).join('')}</select></label>
      <button class="btn small" id="holoMotion" ${rm || flat ? 'disabled' : ''} aria-pressed="${!paused}">${paused ? 'Play motion' : 'Pause motion'}</button>
      <button class="btn small" id="holoFlat" aria-pressed="${flat}">${flat ? '3D view' : 'Flat view'}</button>
      <a class="btn small" href="#/trade/${esc(ref)}">Open trade ▸</a>
      ${rm ? '<span class="note">Motion is off because your system asks for reduced motion.</span>' : ''}
    </div>
    <div class="holo-wrap ${paused ? 'still' : ''}" id="holo">
      <div class="holo-hud" aria-live="polite">
        <div class="holo-id">
          <div class="holo-kicker">◈ SWAP HOLOGRAM · ${esc(businessDate)}</div>
          <div class="holo-ref">${esc(t.trade_ref)}</div>
          <div>${esc(t.counterparty)} · <b>${esc(t.status)}</b></div>
          <div class="holo-big">${ccy} ${fmt(Number(t.notional))}</div>
          <div class="holo-dim">Notional · ${esc(t.effective_date)} → ${esc(t.maturity_date)}</div>
        </div>
        <div class="holo-legs">
          <div class="holo-leg c">
            <div class="holo-kicker">FIXED LEG · WE ${fixed.we}</div>
            <div class="holo-big">${fixRate}%</div>
            <div class="holo-dim">${freq(fixed.pay_freq_months)} · ${esc(fixed.day_count)}</div>
            <div>Next coupon ${amt(nFix)}</div>
          </div>
          <div class="holo-leg m">
            <div class="holo-kicker">FLOATING LEG · WE ${flt.we}</div>
            <div class="holo-big">${floatName}</div>
            <div class="holo-dim">Latest fixing ${fixingPct} · ${freq(flt.pay_freq_months)} · ${esc(flt.day_count)}</div>
            <div>Next coupon ${amt(nFlt)}</div>
          </div>
        </div>
        <div class="holo-next">${next
          ? `NEXT PAYMENT <b>${esc(next)}</b> · NET <b class="${net >= 0 ? 'holo-c' : 'holo-m'}">${net >= 0 ? 'RECEIVE' : 'PAY'} ${ccy} ${fmt(Math.abs(net))}</b>`
          : 'NO FUTURE PAYMENTS · ' + esc(t.status)}</div>
      </div>
      <div class="holo-scanlines"></div>
      <div class="holo-vignette"></div>
      <div class="holo-tip">Drag to spin</div>
    </div>
    <details class="card" style="margin-top:16px"><summary><b>Cash-flow schedule</b>: the numbers behind the hologram</summary>
      <div class="table-wrap" style="margin-top:10px"><table class="data"><thead><tr><th>Payment date</th><th>Leg</th><th>We</th><th>Status</th><th>Amount (${ccy})</th></tr></thead><tbody>
      ${flows.map((f) => { const l = f.leg_type === 'FIXED' ? fixed : flt; return `<tr${f.payment_date === next ? ' class="holo-row-next"' : ''}><td>${esc(f.payment_date)}</td><td>${f.leg_type}</td><td>${l.we}</td><td>${esc(f.status)}</td><td class="num">${fmt(Number(f.amount), 2)}${f.estimated ? ' (est.)' : ''}</td></tr>`; }).join('')}
      </tbody></table></div></details>`);

  document.getElementById('holoTrade')!.addEventListener('change', (e) => {
    localStorage.setItem(KEY_TRADE, (e.target as HTMLSelectElement).value);
    rerender();
  });
  document.getElementById('holoFlat')!.addEventListener('click', () => {
    localStorage.setItem(KEY_FLAT, flat ? '0' : '1');
    rerender();
  });

  const host = document.getElementById('holo')!;
  const showFlat = (why?: string) => {
    host.classList.add('flat');
    host.insertAdjacentHTML('afterbegin', flatSvg(swap) + (why ? `<div class="holo-why">${esc(why)}</div>` : ''));
  };
  if (flat) { showFlat(); return; }

  const { mountHologram } = await import('./hologram');
  if (!document.body.contains(host)) return; // navigated away while loading
  const handle: HoloHandle | null = mountHologram(host, swap, { motion: !paused });
  if (!handle) { showFlat('WebGL is not available in this browser, so this is the flat version of the hologram.'); return; }
  setCleanup(() => handle.dispose());

  const mBtn = document.getElementById('holoMotion') as HTMLButtonElement;
  let on = !paused;
  mBtn.addEventListener('click', () => {
    on = !on;
    handle.setMotion(on);
    host.classList.toggle('still', !on);
    mBtn.textContent = on ? 'Pause motion' : 'Play motion';
    mBtn.setAttribute('aria-pressed', String(on));
    localStorage.setItem(KEY_PAUSE, on ? '0' : '1');
  });
}

// Non-3D version: the same picture as a flat SVG (no WebGL, no motion).
function flatSvg(s: HoloSwap) {
  const W = 1000, H = 520, X0 = 90, X1 = 900, MID = 270, R = 14, MAXH = 200;
  const day = (d: string) => Date.parse(d + 'T00:00:00Z');
  const t0 = day(s.effective), t1 = day(s.maturity);
  const x = (d: string) => X0 + ((day(d) - t0) / Math.max(t1 - t0, 1)) * (X1 - X0);
  const max = { FIXED: 1, FLOAT: 1 };
  s.flows.forEach((f) => { max[f.leg] = Math.max(max[f.leg], f.amount); });
  const today = day(s.businessDate);
  const bars = s.flows.map((f) => {
    const up = f.leg === 'FIXED';
    const h = 6 + (f.amount / max[f.leg]) * (MAXH - 6);
    const op = day(f.payment_date) < today ? 0.35 : f.status === 'PROJECTED' ? 0.75 : 1;
    const y = up ? MID - R - h : MID + R;
    return `<rect x="${x(f.payment_date) - 3}" y="${y}" width="6" height="${h}" class="${up ? 'c' : 'm'}${f.status === 'PROJECTED' ? ' dash' : ''}" opacity="${op}"/>`;
  }).join('');
  const tx = (today - t0) / Math.max(t1 - t0, 1);
  const todayX = X0 + tx * (X1 - X0);
  const nx = s.nextPayment ? x(s.nextPayment) : null;
  const e = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  return `<svg class="holo-flat" viewBox="0 0 ${W} ${H}" role="img" aria-label="Flat view of ${e(s.ref)}: fixed-leg coupons above the line, floating-leg coupons below">
    <defs><pattern id="hg" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#3ef2ff" stroke-opacity=".12"/></pattern></defs>
    <rect width="${W}" height="${H}" fill="url(#hg)"/>
    <rect x="${X0}" y="${MID - R}" width="${X1 - X0}" height="${2 * R}" class="tube"/>
    ${bars}
    ${tx > 0 && tx < 1 ? `<line x1="${todayX}" x2="${todayX}" y1="40" y2="${H - 30}" class="today"/><text x="${todayX}" y="24" class="lbl w" text-anchor="middle">TODAY</text>` : ''}
    ${nx !== null ? `<circle cx="${nx}" cy="${MID}" r="26" class="next"/>` : ''}
    <text x="${X1}" y="24" class="lbl c" text-anchor="end">${e(s.fixedLabel)}</text>
    <text x="${X1}" y="${H - 10}" class="lbl m" text-anchor="end">${e(s.floatLabel)}</text>
    <text x="${X0}" y="${MID + 5}" class="lbl d" text-anchor="end" dx="-10">${e(s.effective.slice(0, 7))}</text>
    <text x="${X1}" y="${MID + 5}" class="lbl d" dx="10">${e(s.maturity.slice(0, 7))}</text>
  </svg>`;
}
