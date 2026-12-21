// A small guide pop-up that explains, in business terms, what just happened
// and what a user would normally do next. Also shows a one-time hint per page.

type Tone = 'ok' | 'bad' | 'info';
const KEY_OFF = 'irs-guide-off';
const KEY_SEEN = 'irs-guide-seen';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const guideEnabled = () => localStorage.getItem(KEY_OFF) !== '1';
export function setGuideEnabled(on: boolean) {
  localStorage.setItem(KEY_OFF, on ? '0' : '1');
  if (!on) closeGuide();
}

export function closeGuide() {
  document.querySelectorAll('.guide').forEach((g) => g.remove());
}

/** Show the guide card. Errors always show; other messages respect the on/off setting. */
export function guide(title: string, body: string, next?: string, tone: Tone = 'ok') {
  if (tone !== 'bad' && !guideEnabled()) return;
  closeGuide();
  const el = document.createElement('div');
  el.className = `guide ${tone}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <button class="guide-x" aria-label="Close">×</button>
    <div class="guide-tag">${tone === 'bad' ? 'Refused by the system' : tone === 'info' ? 'Guide' : 'What just happened'}</div>
    <div class="guide-title">${esc(title)}</div>
    <div class="guide-body">${body}</div>
    ${next ? `<div class="guide-next"><b>Next:</b> ${next}</div>` : ''}`;
  el.querySelector('.guide-x')!.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
}

// ------------------------------------------------------------ lifecycle events
const ROLE_NAME: Record<string, string> = {
  TRADER: 'a trader', MIDDLE_OFFICE: 'J. Chen (middle office)', OPERATIONS: 'R. Diaz (operations)', SYSTEM: 'the batch',
};

export function explainEvent(type: string, ref: string, d: Record<string, unknown>) {
  const s = (from: string, to: string) => `Status <span class="pill">${from}</span> → <span class="pill">${to}</span>.`;
  const audit = ' An audit entry records who did it and when.';
  switch (type) {
    case 'BOOK':
      return guide(`${ref} booked`, `Middle Office checked the trade against the ISDA, settlement instructions and rate limits and accepted it into the books. ${s(String(d.__from), String(d.__to))}${audit}`,
        'send the confirmation to the counterparty.');
    case 'SEND_CONFIRMATION':
      return guide(`Confirmation sent for ${ref}`, `An FpML confirmation was sent ${d.method === 'PAPER' ? 'on paper' : 'to the electronic matching platform'}. Until the counterparty agrees, the trade is not legally confirmed and the T+1 clock is running. ${s(String(d.__from), String(d.__to))}`,
        'record the counterparty\'s answer: <i>Confirmation matched</i> or <i>Confirmation disputed</i>.');
    case 'CONFIRMATION_MATCHED':
      return guide(`${ref} confirmed`, `The counterparty agrees with every economic term, so both firms hold the same legal record of the trade. ${s(String(d.__from), String(d.__to))}${audit}`,
        'click <i>Run end of day</i>. On its effective date the swap goes LIVE and starts accruing interest.');
    case 'CONFIRMATION_DISPUTED':
      return guide(`Break on ${ref}`, `The counterparty disagrees on <b>${esc(d.break_field)}</b>. This is a confirmation break: the trade now appears on the ageing report until it is resolved. ${s(String(d.__from), String(d.__to))}`,
        'check what was actually agreed (chat or voice record), <i>Amend</i> the trade, then send the confirmation again.');
    case 'AMEND':
      return guide(`${ref} amended`, `The fixed rate changed from ${esc(d.old)} to ${esc(d.new)}. The trade version went up by one, the cash-flow schedule was rebuilt, and the audit trail keeps both values.`,
        'send the confirmation again. The earlier one is marked SUPERSEDED.');
    case 'CANCEL':
      return guide(`${ref} cancelled`, `The trade was withdrawn before confirmation (for example booked in error). All its cash flows were cancelled. CANCELLED is a final status; the history stays in the audit trail.`);
    case 'EARLY_TERMINATION':
      return guide(`${ref} unwound`, `The swap ended before maturity by agreement. Every unpaid future cash flow was cancelled${Number(d.unwind_fee) ? ` and an unwind fee of ${Number(d.unwind_fee).toLocaleString()} (${esc(d.fee_direction === 'PAY' ? 'we pay' : 'we receive')}) was booked as a settlement for T+2` : ''}. ${s(String(d.__from), String(d.__to))}`,
        Number(d.unwind_fee) ? 'run end of day on the value date and Operations settles the fee.' : undefined);
    default:
      return guide(`${type.replaceAll('_', ' ')} applied`, `${ref} was updated.${audit}`);
  }
}

/** Turn a database refusal into a plain explanation of the control that stopped it. */
export function explainRefusal(msg: string) {
  const role = msg.match(/requires (\w+)/)?.[1];
  let why = 'The rule lives in the database, so no screen or script can get around it.';
  let next: string | undefined;
  if (/Role .* may not perform|Only a TRADER/.test(msg)) {
    why = 'Each step of the lifecycle belongs to one team (segregation of duties). The person who trades should not also confirm or pay.';
    next = role ? `switch <i>Acting as</i> to ${ROLE_NAME[role] ?? role} and try again.` : 'switch <i>Acting as</i> to a trader.';
  } else if (/not allowed when trade is/.test(msg)) {
    why = 'That step is not valid from the trade\'s current status. The state model stops steps happening out of order, such as cancelling a trade that is already confirmed.';
    next = 'use one of the actions listed for this status.';
  } else if (/ISDA/.test(msg)) {
    why = 'Without an ISDA Master Agreement there is no legal framework for the trade (netting, default terms), so it must not be booked.';
  } else if (/SSI/.test(msg)) {
    why = 'There are no settlement instructions for that counterparty and currency, so we could not pay or be paid.';
  } else if (/tolerance/.test(msg)) {
    why = 'The rate is outside the expected range, which usually means a fat-finger error (for example 35 instead of 3.5).';
  } else if (/business day|Maturity|Effective|Notional/.test(msg)) {
    why = 'The trade\'s dates or amounts are not consistent, so the schedule and payments would be wrong.';
  } else if (/UTI/.test(msg)) {
    why = 'Each trade needs a unique transaction identifier for regulatory reporting.';
    next = 'choose a different trade reference.';
  }
  guide(msg, why, next, 'bad');
}

// ------------------------------------------------------------ page hints
const PAGE_HINTS: Record<string, [string, string]> = {
  '#/': ['Welcome', 'This is a working model of an interest rate swap\'s life, from trade to maturity. Read the analysis on the left, or open the <b>Trade blotter</b> and try the scenarios below. These boxes explain what happens as you go; switch them off with the <i>Guide</i> button at the top.'],
  '#/blotter': ['Trade blotter', 'Every swap and its status. The coloured boxes are exceptions an operations team would chase first. Click a trade to act on it.'],
  '#/uat-dashboard': ['UAT dashboard', 'The two test cycles at a glance: 15 of 20 scenarios passed in cycle 1, all 20 in cycle 2 after the five defects were fixed. Drag the slider to compare the cycles scenario by scenario.'],
  '#/heatmap': ['Risk heatmap', 'Each square is the net interest rate sensitivity (PV01) of all open swaps in one currency and tenor bucket. Blue gains if rates rise, red loses. Pulsing squares are over the risk limit. Click a square to list the trades behind it.'],
  '#/landscape': ['3D cash-flow landscape', 'Each bar is one month of net cash for one swap: up and blue means we receive, down and red means we pay. Faded bars are future payments projected at today\'s rate. Drag to rotate, scroll to zoom, click a bar to open the trade.'],
  '#/hologram': ['Swap hologram', 'One swap drawn as a hologram. Cyan spokes above the tube are the fixed leg\'s coupons, magenta spokes below are the floating leg\'s, each sized against the largest coupon on its own leg; dashed spokes are projected at the latest fixing. The pulsing rings mark the next payment. Pick another trade at the top, drag to spin, or switch to the flat view.'],
  '#/new': ['Capture a trade', 'This is the trader\'s booking ticket. Submitting runs the same checks a real booking system would: legal agreement, settlement instructions, rate tolerance and dates.'],
  '#/sql': ['SQL workbench', 'The same reports a BA would write for operations and risk. Pick one on the left or write your own query. Nothing you do here can break the demo; <i>Reset demo data</i> restores it.'],
  '#/trade': ['Trade detail', 'Everything about one swap: terms, legs, confirmations, payments and the full audit trail. The <b>Lifecycle actions</b> box only offers steps that are valid for the current status. Use <i>Acting as</i> to switch between trader, middle office and operations.'],
};

export function pageHint(hash: string) {
  const key = hash.startsWith('#/trade/') ? '#/trade' : hash || '#/';
  const hint = PAGE_HINTS[key];
  if (!hint) return;
  const seen = new Set<string>(JSON.parse(sessionStorage.getItem(KEY_SEEN) || '[]'));
  if (seen.has(key)) return;
  seen.add(key);
  sessionStorage.setItem(KEY_SEEN, JSON.stringify([...seen]));
  guide(hint[0], hint[1], undefined, 'info');
}

export function showPageHint(hash: string) {
  const key = hash.startsWith('#/trade/') ? '#/trade' : hash || '#/';
  const hint = PAGE_HINTS[key] ?? ['Guide', 'Use the menu on the left: analysis documents, UAT evidence, and the live demo.'];
  const wasOff = !guideEnabled();
  if (wasOff) localStorage.setItem(KEY_OFF, '0');
  guide(hint[0], hint[1], undefined, 'info');
  if (wasOff) localStorage.setItem(KEY_OFF, '1');
}
