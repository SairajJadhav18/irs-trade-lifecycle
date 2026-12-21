// "Learn the story": the whole project told as a lesson for someone who has never seen a swap.
// Six chapters, each ending in a one-question checkpoint. Terms show a definition on hover or focus.
// Every number on this page comes from the repository: the BRD, the seed data, the UAT results
// or the live database. tests/story.test.ts checks the facts against those files.
import './story.css';

// ------------------------------------------------------------------ facts (checked by tests)
export const FACTS = {
  businessRequirements: 7,
  functionalRequirements: 16,
  userStories: 10,
  businessRules: 9,
  nonFunctional: 6,
  traceRows: 10,
  tables: 16,
  functions: 13,
  triggers: 2,
  trades: 12,
  uatScenarios: 20,
  cycle1Passed: 15,
  cycle2Passed: 20,
  defectsFixed: 5,
  defectsDeferred: 1,
  fixCommit: '129f4b8',
} as const;

// The worked example: IRS-0004 in the seed data. Atlas Freight has a floating-rate loan and
// pays fixed on this swap to lock its cost; Harbourfront receives fixed and pays SOFR.
export const EXAMPLE = {
  ref: 'IRS-0004',
  counterparty: 'Atlas Freight',
  notional: 25_000_000,
  currency: 'USD',
  fixedPct: 3.65,
  index: 'SOFR',
  effective: '2024-09-18',
  maturity: '2027-09-18',
} as const;

// ------------------------------------------------------------------ glossary
export const GLOSSARY: Record<string, string> = {
  swap: 'An agreement between two firms to exchange streams of interest payments for a set number of years.',
  notional: 'The amount the interest is calculated on. In a vanilla swap it is never actually paid over.',
  fixed: 'A rate agreed on the trade date that never changes for the life of the swap.',
  floating: 'A rate that is reset every period from a public benchmark, so each payment can be different.',
  SOFR: 'Secured Overnight Financing Rate: the benchmark for US dollar floating rates since LIBOR ended in 2023.',
  CORRA: 'Canadian Overnight Repo Rate Average: the benchmark for Canadian dollar floating rates.',
  netting: 'On a date when both sides owe each other, only the difference is paid, by whoever owes more.',
  OTC: 'Over the counter: agreed directly between two firms, not traded on an exchange.',
  ISDA: 'The ISDA Master Agreement: the standard legal contract two firms sign before they can trade swaps.',
  SSI: 'Standing settlement instructions: the bank account where a firm wants to be paid in a currency.',
  confirmation: 'A message sent to the other firm listing every term of the trade, so both sides agree in writing.',
  break: 'A confirmation break: the other firm disagrees with a term (for example the rate) and the trade cannot be confirmed yet.',
  'T+1': 'One business day after the trade date: the deadline for confirming a trade in this project.',
  UTI: 'Unique Transaction Identifier: the ID regulators use to track a trade.',
  FpML: 'Financial products Markup Language: the XML standard firms use to describe OTC derivatives to each other.',
  audit: 'The audit trail: an append-only log of who did what to a trade, when, and what changed.',
  EOD: 'End of day: the overnight batch that moves dates forward, fixes rates, builds payments and matures trades.',
  BRD: 'Business Requirements Document: what the business needs and why, before anyone talks about screens or tables.',
  FRD: 'Functional Requirements: what the system shall do, one testable statement at a time.',
  story: 'A user story: "As a role, I want something, so that a benefit", with acceptance criteria written as Given / When / Then.',
  UAT: 'User acceptance testing: business users run real scenarios to decide whether the system is fit to go live.',
  defect: 'A defect: a difference between what the requirement says and what the system did, logged with a severity and a fix.',
  traceability: 'A traceability matrix links each business need to its requirements, stories, implementation and tests, so nothing is lost.',
};

const escHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A glossary term: definition shows on hover or keyboard focus, and is read out by screen readers. */
export function term(key: string, label = key): string {
  const def = GLOSSARY[key];
  if (!def) throw new Error(`No glossary entry for "${key}"`);
  return `<span class="term" tabindex="0" data-tip="${escHtml(def)}">${escHtml(label)}<span class="sr-only"> (${escHtml(def)})</span></span>`;
}

// ------------------------------------------------------------------ the worked example
export interface CashflowRow { payment_date: string; leg_type: 'FIXED' | 'FLOAT'; amount: string | number | null; rate: string | number | null }
export interface Quarter { date: string; fixed: number; float: number; fixedPct: number; floatPct: number; net: number }

/** Pairs the fixed and floating payment of each date where both amounts are known. Net is from Harbourfront's side (receives fixed, pays floating). */
export function pairFlows(rows: CashflowRow[]): Quarter[] {
  const byDate = new Map<string, { fixed?: CashflowRow; float?: CashflowRow }>();
  for (const r of rows) {
    const e = byDate.get(r.payment_date) ?? {};
    if (r.leg_type === 'FIXED') e.fixed = r; else e.float = r;
    byDate.set(r.payment_date, e);
  }
  const out: Quarter[] = [];
  for (const [date, { fixed, float }] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!fixed || !float || fixed.amount === null || float.amount === null) continue;
    const fx = Number(fixed.amount);
    const fl = Number(float.amount);
    out.push({ date, fixed: fx, float: fl, fixedPct: Number(fixed.rate) * 100, floatPct: Number(float.rate) * 100, net: Math.round((fx - fl) * 100) / 100 });
  }
  return out;
}

/** One quarter of a swap, simplified to a quarter of a year: what the fixed payer pays minus what they receive. */
export function quarterNet(notional: number, fixedPct: number, floatPct: number, yearFraction = 0.25) {
  const fixed = Math.round(notional * (fixedPct / 100) * yearFraction * 100) / 100;
  const float = Math.round(notional * (floatPct / 100) * yearFraction * 100) / 100;
  return { fixed, float, net: Math.round((float - fixed) * 100) / 100 };
}

// ------------------------------------------------------------------ lifecycle steps
export interface LifecycleStep {
  id: string; title: string; who: string; status: string; simple: string; plain: string; analogy: string;
  tryHash: string; tryLabel: string; requirement: string; control: string; audit: string;
}

export const STEPS: LifecycleStep[] = [
  { id: 'execute', simple: 'The salesperson (the trader) and the client shake hands on a deal. The trader types it into the system once.', title: 'Execution', who: 'Trader', status: 'EXECUTED',
    plain: 'The trader agrees the terms with the client: amount, rates, dates. The trade is captured once, with a UTI for regulators and a full cash-flow schedule.',
    analogy: 'Like a waiter writing down the order: if it is wrong here, every later step is wrong too.',
    tryHash: '#/new', tryLabel: 'Capture a trade', requirement: 'FR-01, FR-02, FR-03', control: 'book_irs_trade()', audit: 'EXECUTION' },
  { id: 'validate', simple: 'Before saving, the computer checks: is there a signed contract? Do we know where to send money? Does the rate look sensible? If not, it says no.', title: 'Booking checks', who: 'Trader (system checks)', status: 'refused',
    plain: 'Before anything is saved the system checks the legal contract (ISDA), where to pay (SSI), that the rate is within tolerance and that the index exists. A failed check saves nothing.',
    analogy: 'Like a shop refusing a card with no signature: better to stop at the till than chase the money later.',
    tryHash: '#/new', tryLabel: 'Book with BLUEHERON (no ISDA)', requirement: 'FR-04, FR-05, FR-06', control: 'book_irs_trade() validations', audit: 'nothing written: the booking is rolled back' },
  { id: 'book', simple: "A second person, from Middle Office, checks the trader's work and approves it. The trader cannot approve their own deal.", title: 'Booking', who: 'Middle Office', status: 'BOOKED',
    plain: 'Middle Office reviews the executed trade and books it. Only Middle Office may do this; the database refuses anyone else.',
    analogy: 'The kitchen checks the order ticket before cooking. The waiter cannot skip that step.',
    tryHash: '#/trade/IRS-0008', tryLabel: 'Book IRS-0008', requirement: 'FR-07', control: 'apply_lifecycle_event() + allowed_transition', audit: 'BOOK' },
  { id: 'confirm', simple: 'The bank sends the client a summary of the deal. The client replies "yes, that is right". Now both sides agree in writing.', title: 'Confirmation', who: 'Middle Office and the counterparty', status: 'CONFIRMED',
    plain: 'The terms go to the client as an FpML confirmation. When they agree, the trade is confirmed. Anything still unconfirmed after T+1 is flagged on the ageing report.',
    analogy: 'Both sides sign the same copy of the contract, so nobody can later say "that is not what we agreed".',
    tryHash: '#/trade/IRS-0012', tryLabel: 'Send IRS-0012\'s confirmation', requirement: 'FR-08, FR-09', control: 'apply_lifecycle_event() + ageing query Q2', audit: 'SEND_CONFIRMATION, CONFIRMATION_MATCHED' },
  { id: 'break', simple: 'Uh oh: the client says the rate was 3.125%, but the bank typed 3.150%. Middle Office fixes the typo, keeps a record, and sends the summary again.', title: 'Fixing a break', who: 'Middle Office', status: 'DISPUTED',
    plain: 'IRS-0007: the client says 3.125%, we booked 3.150%. Middle Office checks what was agreed, amends the rate (the trade version goes up and the schedule is rebuilt), re-sends and records the match.',
    analogy: 'Spotting a typo in a contract before anyone signs, and keeping a record of the correction.',
    tryHash: '#/trade/IRS-0007', tryLabel: 'Resolve IRS-0007', requirement: 'FR-15', control: 'amend_fixed_rate()', audit: 'CONFIRMATION_DISPUTED, AMEND' },
  { id: 'live', simple: 'On the start date the deal switches on. Every few months the computer looks up the new market rate to work out the next payment.', title: 'Going live and rate resets', who: 'End-of-day batch', status: 'LIVE',
    plain: 'On the effective date the overnight batch makes the swap LIVE. Each period it fixes the floating rate from the benchmark and calculates the coupon.',
    analogy: 'A gym membership that starts on the 1st, with a price that is re-read from a public board every quarter.',
    tryHash: '#/trade/IRS-0010', tryLabel: 'Run end of day: IRS-0010 goes LIVE', requirement: 'FR-10, FR-11', control: 'run_end_of_day(), generate_schedule()', audit: 'ACTIVATE, RATE_RESET' },
  { id: 'settle', simple: "On each payment day only the difference is paid. Once, a payment bounced because the client's bank details were out of date, so Operations fixed it.", title: 'Settlement and repair', who: 'Operations', status: 'SETTLED',
    plain: 'On each payment date the two legs are netted into one payment to the client\'s SSI. IRS-0003\'s November payment failed because the client\'s SSI had expired; Operations re-instructs it.',
    analogy: 'Paying a friend back by bank transfer: if they closed that account, the money bounces and someone must fix it.',
    tryHash: '#/trade/IRS-0003', tryLabel: 'Repair IRS-0003', requirement: 'FR-11, FR-13', control: 'reinstruct_settlement()', audit: 'SETTLEMENT, SETTLEMENT_REPAIR' },
  { id: 'end', simple: 'After the last payment the deal is finished. Every step is kept in a diary (the audit trail) that nobody can rub out.', title: 'Maturity', who: 'End-of-day batch', status: 'MATURED',
    plain: 'After the final payment the swap matures and can never change again. Every step above is in an audit trail that nobody, not even an administrator, can edit.',
    analogy: 'The loan is paid off and the statement history is locked.',
    tryHash: '#/trade/IRS-0011', tryLabel: 'Run end of day twice: IRS-0011 matures', requirement: 'FR-11, FR-12', control: 'run_end_of_day() + audit_append_only trigger', audit: 'MATURITY' },
];

// ------------------------------------------------------------------ checkpoints
export interface Quiz { q: string; options: { text: string; correct?: boolean }[]; why: string }
export interface Chapter { id: string; title: string; nav: string; kicker: string; plain: string; quiz: Quiz }

export const CHAPTERS: Chapter[] = [
  { id: 'problem', plain: 'Two companies agree to trade interest payments: one pays the same amount every time, the other pays an amount that goes up and down.', nav: 'The swap', kicker: 'Chapter 1', title: 'What is an interest rate swap?',
    quiz: { q: 'On IRS-0004, does the USD 25 million change hands?',
      options: [{ text: 'Yes, at the start' }, { text: 'Yes, at maturity' }, { text: 'No, only the interest payments do', correct: true }],
      why: 'The notional is only the number the interest is calculated on. Only the (netted) interest is ever paid.' } },
  { id: 'people', plain: 'Different people do different jobs, and nobody is allowed to do every job alone.', nav: 'The people', kicker: 'Chapter 2', title: 'Who is involved?',
    quiz: { q: 'A trader tries to book their own trade. What happens?',
      options: [{ text: 'It works: they know the trade best' }, { text: 'The database refuses: booking belongs to Middle Office', correct: true }, { text: 'It works, but a warning is shown' }],
      why: 'Separation of duties: the person who agreed the trade is not the person who checks it. The rule is enforced in the database, so no screen can skip it.' } },
  { id: 'lifecycle', plain: 'A swap goes through 8 steps, a bit like a parcel you can track from "ordered" to "delivered".', nav: 'The lifecycle', kicker: 'Chapter 3', title: 'The life of one trade',
    quiz: { q: 'The client says 3.125%; we booked 3.150%. What is this called?',
      options: [{ text: 'A failed settlement' }, { text: 'A confirmation break', correct: true }, { text: 'A rate reset' }],
      why: 'A break is a disagreement on a confirmed term. It must be investigated, the trade amended, and the confirmation sent again, all with a record.' } },
  { id: 'analysis', plain: 'A business analyst turns "what keeps going wrong" into clear rules that can be built and then checked.', nav: 'Requirements', kicker: 'Chapter 4', title: 'Turning problems into requirements',
    quiz: { q: 'Where does the rule "only Middle Office can approve a trade" live?',
      options: [{ text: 'Only in a written document' }, { text: 'Only on the web page' }, { text: 'Written down in the requirements, and built into the database so nobody can skip it', correct: true }],
      why: 'FR-07 is written in the FRD and enforced by apply_lifecycle_event() with the allowed_transition table. The traceability matrix links the two.' } },
  { id: 'testing', plain: 'Real users tried 20 situations. The first time 15 worked; after fixing the problems, all 20 worked.', nav: 'Testing', kicker: 'Chapter 5', title: 'Proving it works',
    quiz: { q: 'Why was DEF-04 the most serious problem found?',
      options: [{ text: 'A payment could be sent to an account that was no longer valid', correct: true }, { text: 'An error message was too technical' }, { text: 'A screen loaded slowly' }],
      why: 'DEF-04: a payment used the SSI found when it was built, not the SSI in force on the value date. Money going to the wrong account is a real loss, so it was fixed first.' } },
  { id: 'proves', plain: 'A good business analyst makes sure what the business wants, what gets built and what gets tested all match.', nav: 'Why it matters', kicker: 'Chapter 6', title: 'What this shows about a BA',
    quiz: { q: 'What is the single best one-line summary of this project?',
      options: [{ text: 'A trading app' }, { text: 'Requirements a business can sign off, traced to working rules and tested evidence', correct: true }, { text: 'A pricing model for swaps' }],
      why: 'Pricing and valuation are explicitly out of scope. The project is about the analysis: clear requirements, controlled processes, and proof they work.' } },
];

// ------------------------------------------------------------------ rendering
export interface StoryCtx { quarters: Quarter[]; automatedTests: number; money: (v: unknown, dp?: number) => string }

const fmt0 = (n: number) => Math.round(n).toLocaleString('en-US');

function quizHtml(c: Chapter, i: number) {
  return `<div class="checkpoint" data-quiz="${i}">
    <div class="cp-tag">Checkpoint ${i + 1} of ${CHAPTERS.length}</div>
    <p class="cp-q" id="q${i}">${escHtml(c.quiz.q)}</p>
    <div class="cp-opts" role="group" aria-labelledby="q${i}">
      ${c.quiz.options.map((o, j) => `<button type="button" class="cp-opt" data-j="${j}" data-ok="${o.correct ? 1 : 0}">${escHtml(o.text)}</button>`).join('')}
    </div>
    <p class="cp-why" aria-live="polite" hidden></p>
  </div>`;
}

function chapterHead(c: Chapter) {
  return `<header class="ch-head"><span class="ch-kicker">${c.kicker}</span><h2>${escHtml(c.title)}</h2>
    <p class="plain-words"><span>In plain words</span>${escHtml(c.plain)}</p></header>`;
}

/** Two versions of the same passage: the toggle shows the student (simple) or professional (detailed) one. */
export const lv = (student: string, pro: string, cls = '') =>
  `<div class="lv-s ${cls}">${student}</div><div class="lv-p ${cls}">${pro}</div>`;

export type Level = 'student' | 'pro';
const LEVEL_KEY = 'irs-story-level';

function swapChart(qs: Quarter[]) {
  if (!qs.length) return '<p class="note">No known payments for IRS-0004 in the current data. Use <i>Reset demo data</i> to restore the sample book.</p>';
  const W = 700, H = 240, padL = 8, padB = 34, top = 30;
  const max = Math.max(...qs.flatMap((q) => [q.fixed, q.float]));
  const slot = (W - padL * 2) / qs.length;
  const bw = Math.min(22, slot / 3);
  const y = (v: number) => (H - padB) - ((H - padB - top) * v) / max;
  const bars = qs.map((q, i) => {
    const x = padL + slot * i + slot / 2;
    return `<g class="qtr" data-i="${i}">
      <rect class="bar fixed" x="${x - bw - 2}" y="${y(q.fixed)}" width="${bw}" height="${(H - padB) - y(q.fixed)}" rx="3"><title>${q.date}: fixed ${q.fixedPct.toFixed(2)}% = ${fmt0(q.fixed)}</title></rect>
      <rect class="bar float" x="${x + 2}" y="${y(q.float)}" width="${bw}" height="${(H - padB) - y(q.float)}" rx="3"><title>${q.date}: SOFR ${q.floatPct.toFixed(2)}% = ${fmt0(q.float)}</title></rect>
      <text class="net ${q.net < 0 ? 'pay' : 'rec'}" x="${x}" y="${Math.min(y(q.fixed), y(q.float)) - 8}" text-anchor="middle">${q.net < 0 ? '−' : '+'}${(Math.abs(q.net) / 1000).toFixed(1)}k</text>
      <text class="ax" x="${x}" y="${H - padB + 16}" text-anchor="middle">${q.date.slice(2, 7)}</text>
    </g>`;
  }).join('');
  return `<svg class="swap-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Quarterly fixed and floating payments on IRS-0004">
    <line class="base" x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}"/>${bars}</svg>`;
}

export function storyHtml(ctx: StoryCtx): string {
  const qs = ctx.quarters;
  const first = qs[0];
  const last = qs[qs.length - 1];
  const totalNet = qs.reduce((s, q) => s + q.net, 0);
  const [c1, c2, c3, c4, c5, c6] = CHAPTERS;
  const one = quarterNet(EXAMPLE.notional, EXAMPLE.fixedPct, 4.3);

  return `
  <div class="story" id="story" data-level="student">
    <div class="story-progress" aria-hidden="true"><i></i></div>

    <section class="story-hero hero">
      <p class="eyebrow">Learn the story · a 10-minute lesson</p>
      <h1>How one swap travels from a handshake to its last payment</h1>
      ${lv(`<p>No finance knowledge needed. This page explains the project in everyday words, like a lesson at school. Read it top to bottom:
         six short chapters, each with a quick question at the end. Underlined words show what they mean when you point at them.</p>`,
       `<p>This page explains the whole project as if you had never heard of a derivative. Read it top to bottom: six short chapters,
         each ending with a one-question checkpoint. Underlined words show a definition when you point at them or tab to them.</p>`)}
      <p class="story-meta">Personal portfolio project by Sairaj Jadhav, December 2026. Harbourfront Markets and every client, rate and account are fictional.</p>
    </section>

    <nav class="story-nav" aria-label="Chapters">
      ${CHAPTERS.map((c, i) => `<a href="#/learn" data-go="${c.id}" class="sn-item"><span class="sn-dot">${i + 1}</span><span class="sn-label">${escHtml(c.nav)}</span></a>`).join('')}
      <span class="sn-level" role="group" aria-label="Explanation level">
        <button type="button" class="lvl-btn" data-level="student" aria-pressed="true">🎒 Student</button><button type="button" class="lvl-btn" data-level="pro" aria-pressed="false">💼 Professional</button>
      </span>
      <span class="sn-score" aria-live="polite">Checkpoints <b>0</b>/${CHAPTERS.length}</span>
    </nav>

    <!-- 1 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c1.id}" data-ch="0">
      ${chapterHead(c1)}
      <div class="ch-grid">
        <div class="reveal">
          ${lv(`<p class="big">Imagine you borrow money to buy a car. The interest on your loan changes every few months: some months it is high,
            some months it is low, so you never know what you will pay. A friend offers a deal: <i>"Pay me the same amount every time, and I will
            pay your changing interest for you."</i> Now your cost never changes. That deal is called a ${term('swap')}.</p>
          <p>In this project a company called <b>${EXAMPLE.counterparty}</b> does exactly that with a bank called Harbourfront. (Both are made up.)
            Atlas pays the bank the same rate every time: <b>${EXAMPLE.fixedPct.toFixed(2)}%</b> a year. That is the ${term('fixed', 'fixed rate')}.
            The bank pays Atlas a rate that moves with the market, called ${term('SOFR')}. That is the ${term('floating', 'floating rate')}.</p>
          <p>The interest is worked out on <b>${EXAMPLE.currency} 25 million</b>, but that 25 million never actually changes hands.
            It is only used to do the maths. People call it the ${term('notional')}. The deal is trade <a href="#/trade/${EXAMPLE.ref}">${EXAMPLE.ref}</a>.</p>`, `
          <p class="big">Imagine two people with loans. One has a <b>variable</b> rate and is scared rates will rise. The other would happily take the risk. They agree:
            <i>"I will pay you a fixed amount every quarter, you pay me whatever the variable rate turns out to be."</i> Neither hands over the loan itself.
            That agreement is an interest rate ${term('swap')}.</p>
          <p>In this project, <b>${EXAMPLE.counterparty}</b> (a fictional freight company) has a floating-rate loan. On trade
            <a href="#/trade/${EXAMPLE.ref}">${EXAMPLE.ref}</a> it pays Harbourfront a ${term('fixed', 'fixed rate')} of <b>${EXAMPLE.fixedPct.toFixed(2)}%</b>
            and receives a ${term('floating', 'floating rate')} (${term('SOFR')}) on a ${term('notional')} of <b>${EXAMPLE.currency} 25 million</b>, from
            ${EXAMPLE.effective} to ${EXAMPLE.maturity}. Whatever SOFR does, its loan now costs a known 3.65%.</p>`)}
        </div>
        <div class="card reveal play-card">
          <div class="pc-head"><b>Watch the payments, quarter by quarter</b>
            <button type="button" class="btn small" id="playSwap">▶ Play</button></div>
          <div class="legend"><span><i class="sw fixed"></i>Fixed: Atlas pays Harbourfront</span><span><i class="sw float"></i>Floating (SOFR): Harbourfront pays Atlas</span><span>Number above a pair: the net Harbourfront paid</span></div>
          <p class="note">Amounts come from the live database. SOFR fixings in the demo data are illustrative, shaped like 2024 to 2026 but not published rates.</p>
          ${swapChart(qs)}
          <p class="pc-caption" id="swapCaption" aria-live="polite">${first ? `Press play. ${qs.length} quarterly payments of IRS-0004 are already known in the database.` : ''}</p>
        </div>
      </div>
      ${first ? `<div class="reveal callout">${lv(`
        <b>What the chart shows.</b> Green is what Atlas pays (always about the same). Orange is what the bank pays (it changes).
        At the start the market rate was ${first.floatPct.toFixed(2)}%, more than 3.65%, so the bank owed more. They do not both send money:
        only the difference is paid, ${ctx.money(-first.net, 0)} from the bank to Atlas. This is called ${term('netting')}.
        Later the market rate dropped to ${last.floatPct.toFixed(2)}%, so the difference shrank to just ${ctx.money(Math.abs(last.net), 0)}.
        Either way, Atlas always knew its cost.`, `
        <b>What the chart teaches.</b> In ${first.date.slice(0, 7)} SOFR was ${first.floatPct.toFixed(2)}%, above the fixed 3.65%, so Harbourfront paid Atlas the difference:
        ${ctx.money(-first.net, 0)}. By ${last.date.slice(0, 7)} SOFR was ${last.floatPct.toFixed(2)}% and the gap had shrunk to ${ctx.money(Math.abs(last.net), 0)}.
        On each date only that difference moves, in one payment: this is ${term('netting')} (the small number above each pair).
        Across these ${qs.length} quarters ${totalNet < 0 ? 'Harbourfront paid' : 'Atlas paid'} a net ${ctx.money(Math.abs(totalNet), 0)}, and Atlas's loan cost stayed fixed.`)}
      </div>` : ''}
      <div class="card reveal try-it">
        <b>Try it yourself.</b> Move SOFR and see who pays whom for one quarter (simplified to a quarter of a year).
        <label class="slider-row">SOFR <input type="range" id="sofr" min="0" max="8" step="0.05" value="4.3" aria-describedby="sofrOut"> <output id="sofrVal">4.30%</output></label>
        <p id="sofrOut" aria-live="polite">Fixed leg ${ctx.money(one.fixed, 0)}, floating leg ${ctx.money(one.float, 0)}. Harbourfront pays Atlas ${ctx.money(one.net, 0)}.</p>
      </div>
      <div class="reveal">${lv(`
        <h3>So what is the problem?</h3>
        <p>A swap lasts for years and many people work on it. The bank in this story keeps track using spreadsheets, and things go wrong:</p>
        <ol class="problems">
          <li><b>P1</b> Anyone can change a trade, and nobody can prove who did it.</li>
          <li><b>P2</b> Deals that the client has not agreed to yet are spotted too late.</li>
          <li><b>P3</b> When the bank and the client disagree (3.150% or 3.125%?), the argument gets lost in emails.</li>
          <li><b>P4</b> Payments bounce because the client's bank details are out of date.</li>
          <li><b>P5</b> Nobody can see all the upcoming payments in one place.</li>
        </ol>
        <p>This project fixes all five.</p>`, `
        <h3>So what is the business problem?</h3>
        <p>A swap is an ${term('OTC')} contract that lives for years, and different teams touch it at each stage. The fictional bank in this case still
          tracked parts of that in spreadsheets, so the BRD lists five problems:</p>
        <ol class="problems">
          <li><b>P1</b> Status is changed by hand, so nobody can prove who changed what.</li>
          <li><b>P2</b> Unconfirmed trades are found late.</li>
          <li><b>P3</b> Rate disagreements (3.150% vs 3.125%) are emailed around with no record.</li>
          <li><b>P4</b> Payments fail because the client's ${term('SSI')} expired.</li>
          <li><b>P5</b> No single view of upcoming payments, maturities and exposures.</li>
        </ol>`)}
      </div>
      ${quizHtml(c1, 0)}
    </section>

    <!-- 2 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c2.id}" data-ch="1">
      ${chapterHead(c2)}
      <div class="reveal">${lv(`<p class="big">Think of a restaurant. The waiter takes your order. The kitchen checks it and cooks it. The cashier takes the money.
        The manager keeps an eye on everything. A bank works the same way. In the demo you can pretend to be each person: use the <i>Acting as</i> menu at the top.</p>`,
        `<p class="big">Think of a restaurant. The waiter takes the order, the kitchen checks and cooks it, the cashier takes the money, and the manager
        watches the whole room. A swap desk works the same way, and the demo lets you play every role with the <i>Acting as</i> menu at the top.</p>`)}</div>
      <div class="roles">
        <div class="role card reveal"><div class="ri">🧑‍💼</div><b>Trader</b><small>A. Lee, M. Singh</small><p>Agrees the deal with the client and captures it. The waiter.</p></div>
        <div class="role card reveal"><div class="ri">🔎</div><b>Middle Office</b><small>J. Chen</small><p>Checks and books the trade, sends the ${term('confirmation')}, fixes ${term('break', 'breaks')}. The kitchen.</p></div>
        <div class="role card reveal"><div class="ri">💸</div><b>Operations</b><small>R. Diaz</small><p>Makes sure each payment goes to the right account on the right day. The cashier.</p></div>
        <div class="role card reveal"><div class="ri">📈</div><b>Risk</b><small>K. Okonkwo</small><p>Watches exposure by currency and tenor on the risk heatmap. The manager.</p></div>
        <div class="role card reveal"><div class="ri">🌙</div><b>End-of-day batch</b><small>System</small><p>Runs overnight: starts trades, fixes rates, builds payments, matures trades. The night shift.</p></div>
        <div class="role card reveal"><div class="ri">🏢</div><b>Counterparty</b><small>e.g. Atlas Freight, Granite Life</small><p>The client on the other side, who must agree every term. The customer.</p></div>
      </div>
      <div class="reveal">${lv(`<p class="note">Why so many people? So that one person's mistake (or trick) gets caught by someone else. Banks call this "separation of duties".</p>`,
        `<p class="note">Every role is a user in the database, and every lifecycle event is owned by exactly one role (business rule BRL-03): separation of duties.</p>`)}</div>
      ${quizHtml(c2, 1)}
    </section>

    <!-- 3 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c3.id}" data-ch="2">
      ${chapterHead(c3)}
      <div class="reveal">${lv(`<p class="big">When you order something online you can track it: ordered, packed, shipped, delivered. A swap has steps too.
        Click each step to read what happens. Then press <i>Try it</i> to do that step yourself in the demo.</p>`,
        `<p class="big">Here is every stage a swap goes through. Pick a step to see it in plain words, then open the live demo and do it yourself.
        Each step also shows the requirement it comes from, the rule in the database that enforces it, and the entry it leaves in the ${term('audit', 'audit trail')}.</p>`)}</div>
      <div class="lc reveal">
        <ol class="lc-track" role="tablist" aria-label="Lifecycle steps">
          ${STEPS.map((s, i) => `<li role="presentation"><button type="button" role="tab" class="lc-step${i === 0 ? ' on' : ''}" id="tab-${s.id}" aria-controls="panel-lc" aria-selected="${i === 0}" data-step="${i}"><span class="lc-n">${i + 1}</span><span>${escHtml(s.title)}</span></button></li>`).join('')}
        </ol>
        <div class="lc-panel card" id="panel-lc" role="tabpanel" aria-labelledby="tab-${STEPS[0].id}" aria-live="polite">${stepPanel(STEPS[0])}</div>
      </div>
      <div class="reveal">${lv(`<p class="note">The demo has ${FACTS.trades} practice trades, each stopped at a different step. To move time forward one day, click <i>Run end of day</i> at the top.</p>`,
        `<p class="note">Statuses a trade can be in: EXECUTED, BOOKED, PENDING_CONFIRMATION, DISPUTED, CONFIRMED, LIVE, then MATURED, TERMINATED or CANCELLED.
        The ${FACTS.trades} sample trades cover all nine. The overnight step is the ${term('EOD', 'end-of-day')} batch: click <i>Run end of day</i> in the top bar.</p>`)}</div>
      ${quizHtml(c3, 2)}
    </section>

    <!-- 4 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c4.id}" data-ch="3">
      ${chapterHead(c4)}
      ${lv(`<p class="big">Think of a school. Problem: homework keeps going missing. A good rule: every piece of homework gets a receipt when it is handed in.
        A check: at the end of the week, the teacher counts the receipts. A business analyst (BA) does the same thing for a bank: find the problem,
        write a clear rule, and make sure it can be checked. Here is one problem from start to finish:</p>
      <ol class="thread" aria-label="From problem to test">
        <li><span class="tk">The problem</span>When the bank and the client disagree on a rate, the argument gets lost in emails.</li>
        <li><span class="tk">What the business needs</span>Every disagreement must be written down and fixed, with a history.</li>
        <li><span class="tk">The rule for the computer</span>Save what the disagreement is about, and let Middle Office correct the rate.</li>
        <li><span class="tk">The story, from the user's side</span>"As a Middle Office worker, I want to fix a wrong rate, so that both sides agree."</li>
        <li><span class="tk">Building it</span>A small program inside the database makes the fix and keeps the old value.</li>
        <li><span class="tk">Checking it</span>Test UAT-12 tried exactly this, and it passed. <a href="#/trade/IRS-0007">Try it yourself on IRS-0007</a>.</li>
      </ol>`, `<p class="big">A business analyst's job is to turn "rate disagreements get lost in email" into something a developer can build and a tester can prove.
        Follow one problem all the way down:</p>
      <ol class="thread" aria-label="From problem to test">
        <li><span class="tk">Problem</span><b>P3</b> Breaks are emailed around with no record.</li>
        <li><span class="tk">Business requirement</span><b>BR-03</b> Every trade must be confirmed, and breaks recorded and resolved with a full history.</li>
        <li><span class="tk">Functional requirement</span><b>FR-08, FR-15</b> Record the break field and detail; allow the fixed rate to be amended on a disputed trade, with a new version and schedule.</li>
        <li><span class="tk">User story</span><b>US-05</b> As Middle Office, I want to resolve a confirmation break, with Given / When / Then acceptance criteria.</li>
        <li><span class="tk">Rule in the database</span><b>amend_fixed_rate()</b> plus the confirmation side effects in apply_lifecycle_event().</li>
        <li><span class="tk">Proof</span><b>UAT-12</b> "Resolve a fixed-rate break: amend, re-send, match": passed in both cycles. <a href="#/trade/IRS-0007">Do it on IRS-0007</a>.</li>
      </ol>`, 'reveal thread-wrap')}
      <div class="reveal">
        ${lv('<p>The project does this for every problem. Here is how much was written down and built:</p>', '<p>The same chain exists for every requirement. The documents behind it:</p>')}
        <div class="facts">
          <a class="fact card" href="#/brd"><b>${FACTS.businessRequirements}</b><span>business requirements (${term('BRD')})</span></a>
          <a class="fact card" href="#/brd"><b>${FACTS.functionalRequirements}</b><span>functional requirements (${term('FRD')})</span></a>
          <a class="fact card" href="#/brd"><b>${FACTS.userStories}</b><span>user ${term('story', 'stories')} with acceptance criteria</span></a>
          <a class="fact card" href="#/brd"><b>${FACTS.businessRules}</b><span>business rules</span></a>
          <a class="fact card" href="#/brd"><b>${FACTS.traceRows}</b><span>rows in the ${term('traceability', 'traceability matrix')}</span></a>
          <a class="fact card" href="#/model"><b>${FACTS.tables}</b><span>PostgreSQL tables, ${FACTS.functions} functions, ${FACTS.triggers} triggers</span></a>
        </div>
        ${lv(`<p>The computer also stops anyone from secretly changing a trade or rubbing out the diary of what happened. That fixes problem P1.
          Want to see the diagrams? Look at the <a href="#/flows">process flows</a> and the <a href="#/model">data model</a>.</p>`, `<p>Data matters as much as process: the BRD maps every field to ${term('FpML')}, the industry format for confirmations, and each trade gets a ${term('UTI')}.
          Two database triggers stop anyone from changing a trade's status directly or editing the audit trail, which answers P1.
          See the <a href="#/flows">process flows</a> and the <a href="#/model">data model</a>.</p>`)}
      </div>
      ${quizHtml(c4, 3)}
    </section>

    <!-- 5 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c5.id}" data-ch="4">
      ${chapterHead(c5)}
      <div class="reveal">${lv(`<p class="big">Before a school play there is a dress rehearsal, so mistakes happen in practice and not on the night. Software has the same thing.
        It is called ${term('UAT')}: real users try ${FACTS.uatScenarios} everyday situations and say whether the system is ready.</p>`,
        `<p class="big">Requirements are only promises until someone tests them. ${term('UAT')} is a dress rehearsal: business users run ${FACTS.uatScenarios} realistic
        scenarios, each traced to a user story, and decide whether the system is ready.</p>`)}</div>
      <div class="uat-race card reveal" id="uatRace">
        <div class="ur-row"><span class="ur-label">Cycle 1</span><div class="ur-bar"><i class="pass" style="--w:${(100 * FACTS.cycle1Passed) / FACTS.uatScenarios}%"></i></div><b>${FACTS.cycle1Passed}/${FACTS.uatScenarios}</b></div>
        <div class="ur-row"><span class="ur-label">Cycle 2</span><div class="ur-bar"><i class="pass" style="--w:${(100 * FACTS.cycle2Passed) / FACTS.uatScenarios}%"></i></div><b>${FACTS.cycle2Passed}/${FACTS.uatScenarios}</b></div>
      </div>
      <div class="reveal">${lv(`
        <p>In round 1, ${FACTS.cycle1Passed} of ${FACTS.uatScenarios} worked. The ${FACTS.uatScenarios - FACTS.cycle1Passed} that failed showed ${FACTS.defectsFixed} problems (called ${term('defect', 'defects')}):</p>
        <ul class="defects">
          <li>A trade dated on a Saturday was allowed, even though banks are closed.</li>
          <li>Two error messages were confusing computer-speak instead of plain words.</li>
          <li><b>The serious one:</b> a payment could go to an old bank account the client no longer used.</li>
          <li>When a deal was ended early, the fee for ending it was forgotten.</li>
        </ul>
        <p>All ${FACTS.defectsFixed} were fixed. In round 2 every situation was tried again: <b>${FACTS.cycle2Passed} out of ${FACTS.uatScenarios} worked</b>.
          One small idea (bank holidays) was left for later on purpose and written down. On top of that, ${ctx.automatedTests} automatic checks run by themselves every time the code changes.</p>`, `
        <p>Cycle 1 passed ${FACTS.cycle1Passed} of ${FACTS.uatScenarios}. Each failure became a logged ${term('defect')} with a severity and a root cause:</p>
        <ul class="defects">
          <li><b>DEF-01</b> A trade dated on a Saturday was accepted (UAT-07).</li>
          <li><b>DEF-02</b> Bad dates and a zero notional showed a technical database error (UAT-06).</li>
          <li><b>DEF-03</b> A duplicate UTI showed a technical unique-key error (UAT-08).</li>
          <li><b>DEF-04 · High</b> A payment used the SSI found when it was built, not the one in force on the value date (UAT-17).</li>
          <li><b>DEF-05</b> The unwind fee on an early termination was not created as a payment (UAT-18).</li>
        </ul>
        <p>All five were fixed in commit <code>${FACTS.fixCommit}</code>, then cycle 2 re-ran the full set: <b>${FACTS.cycle2Passed}/${FACTS.uatScenarios}</b>, no regressions.
          One observation (DEF-06, public holidays) was <b>deferred</b> on purpose and written down, because holiday calendars were out of scope.
          On top of UAT, ${ctx.automatedTests} automated tests run on every change in continuous integration.</p>`)}
        <p><a class="btn small" href="#/uat-dashboard">Open the UAT dashboard</a> <a class="btn small" href="#/defects">Read the defect log</a></p>
      </div>
      ${quizHtml(c5, 4)}
    </section>

    <!-- 6 ------------------------------------------------------------------------------------------- -->
    <section class="chapter" id="ch-${c6.id}" data-ch="5">
      ${chapterHead(c6)}
      <div class="reveal">${lv(`<p class="big">If you remember one thing: a business analyst is a translator. They listen to the business, write down exactly what is needed,
        check that it gets built, and prove that it works. This project shows each of those skills:</p>`,
        `<p class="big">If you only remember one thing: a good BA makes sure the business, the system and the tests all say the same thing, and can prove it.</p>`)}</div>
      <div class="proves">
        <a class="card reveal" href="#/brd"><b>Understands the business</b><p>Explains swaps, roles and the lifecycle in plain words, and frames five real-world problems.</p></a>
        <a class="card reveal" href="#/brd"><b>Writes requirements people can sign off</b><p>BRD and FRD, user stories with Given / When / Then, business rules, non-functional needs and scope.</p></a>
        <a class="card reveal" href="#/flows"><b>Models process and data</b><p>Swim-lane flows, a trade state model, an entity diagram and FpML mapping.</p></a>
        <a class="card reveal" href="#/sql"><b>Speaks SQL</b><p>The rules run in PostgreSQL; eleven business queries answer operations and risk questions.</p></a>
        <a class="card reveal" href="#/uat-dashboard"><b>Plans and runs UAT</b><p>Entry and exit criteria, ${FACTS.uatScenarios} scenarios, two cycles, a defect log with root causes.</p></a>
        <a class="card reveal" href="#/blotter"><b>Ships something that works</b><p>A live demo you can break and fix yourself, in your browser.</p></a>
      </div>
      ${quizHtml(c6, 5)}
      <div class="story-end card reveal" id="storyEnd">
        <b>You made it.</b> <span id="endScore">Answer the checkpoints to see your score.</span>
        <p>Next: take the <a href="#/" data-tour>60-second tour</a>, or open the <a href="#/blotter">trade blotter</a> and try the scenarios on the overview page.</p>
      </div>
      <details class="card glossary reveal"><summary><b>Glossary</b>: every term on this page</summary>
        <dl>${Object.entries(GLOSSARY).map(([k, v]) => `<dt>${escHtml(k)}</dt><dd>${escHtml(v)}</dd>`).join('')}</dl>
      </details>
    </section>
  </div>`;
}

export function stepPanel(s: LifecycleStep): string {
  return `<div class="lp-head"><h3>${escHtml(s.title)}</h3><span class="pill">${escHtml(s.who)}</span>${s.status === 'refused' ? '<span class="pill bad">refused</span>' : `<span class="pill info">→ ${escHtml(s.status)}</span>`}</div>
    ${lv(`<p>${escHtml(s.simple)}</p>`, `<p>${escHtml(s.plain)}</p>`)}
    <p class="lp-analogy">${escHtml(s.analogy)}</p>
    <p class="lv-s lp-try"><a class="btn small" href="${s.tryHash}">Try it: ${escHtml(s.tryLabel)} →</a></p>
    <dl class="lp-links lv-p">
      <div><dt>Try it</dt><dd><a href="${s.tryHash}">${escHtml(s.tryLabel)} →</a></dd></div>
      <div><dt>Requirement</dt><dd><a href="#/brd">${escHtml(s.requirement)}</a></dd></div>
      <div><dt>Database control</dt><dd><code>${escHtml(s.control)}</code></dd></div>
      <div><dt>Audit entry</dt><dd><code>${escHtml(s.audit)}</code></dd></div>
    </dl>`;
}

// ------------------------------------------------------------------ behaviour
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function wireStory(root: HTMLElement, ctx: StoryCtx, onTour: () => void): () => void {
  const story = root.querySelector<HTMLElement>('#story');
  if (!story) return () => {};
  const offs: (() => void)[] = [];
  const on = <K extends keyof WindowEventMap>(t: Window, ev: K, fn: (e: WindowEventMap[K]) => void) => { t.addEventListener(ev, fn, { passive: true }); offs.push(() => t.removeEventListener(ev, fn)); };
  const topbar = document.querySelector<HTMLElement>('.topbar');
  const setTop = () => story.style.setProperty('--topbar-h', `${topbar?.offsetHeight ?? 0}px`);
  setTop();

  // Student / Professional level
  const levelBtns = [...story.querySelectorAll<HTMLButtonElement>('.lvl-btn')];
  const setLevel = (lvl: Level, save = true) => {
    story.dataset.level = lvl;
    levelBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === lvl)));
    // Passages that were hidden never scrolled into view: show them straight away.
    story.querySelectorAll<HTMLElement>(`.lv-${lvl === 'pro' ? 'p' : 's'}.reveal, .lv-${lvl === 'pro' ? 'p' : 's'} .reveal`).forEach((el) => el.classList.add('in'));
    if (save) localStorage.setItem(LEVEL_KEY, lvl);
  };
  levelBtns.forEach((b) => b.addEventListener('click', () => { setLevel(b.dataset.level as Level); onScroll(); }));
  if (localStorage.getItem(LEVEL_KEY) === 'pro') story.dataset.level = 'pro';
  levelBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === story.dataset.level)));

  // Reveal on scroll
  const reveals = [...story.querySelectorAll<HTMLElement>('.reveal')];
  let io: IntersectionObserver | null = null;
  if (reducedMotion() || !('IntersectionObserver' in window)) reveals.forEach((el) => el.classList.add('in'));
  else {
    story.classList.add('animate');
    io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io!.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    reveals.forEach((el) => io!.observe(el));
  }

  // Progress bar and current chapter
  const bar = story.querySelector<HTMLElement>('.story-progress i')!;
  const chapters = [...story.querySelectorAll<HTMLElement>('.chapter')];
  const navItems = [...story.querySelectorAll<HTMLAnchorElement>('.sn-item')];
  const onScroll = () => {
    const r = story.getBoundingClientRect();
    const total = r.height - window.innerHeight;
    const p = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 1;
    bar.style.width = `${(p * 100).toFixed(1)}%`;
    const mid = window.innerHeight * 0.35;
    let cur = 0;
    chapters.forEach((c, i) => { if (c.getBoundingClientRect().top < mid) cur = i; });
    navItems.forEach((a, i) => { a.classList.toggle('current', i === cur); a.classList.toggle('seen', i < cur); if (i === cur) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
  };
  on(window, 'scroll', onScroll);
  on(window, 'resize', () => { setTop(); onScroll(); });
  onScroll();

  navItems.forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const target = story.querySelector<HTMLElement>(`#ch-${a.dataset.go}`);
    if (!target) return;
    const y = target.getBoundingClientRect().top + window.scrollY - (topbar?.offsetHeight ?? 0) - 64;
    window.scrollTo({ top: y, behavior: reducedMotion() ? 'auto' : 'smooth' });
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }));
  story.querySelectorAll<HTMLElement>('.ch-head h2').forEach((h) => h.setAttribute('tabindex', '-1'));

  // Swap animation
  const qtrs = [...story.querySelectorAll<SVGGElement>('.qtr')];
  const caption = story.querySelector<HTMLElement>('#swapCaption');
  const playBtn = story.querySelector<HTMLButtonElement>('#playSwap');
  let timer = 0;
  const show = (n: number) => {
    qtrs.forEach((g, i) => g.classList.toggle('shown', i < n));
    const q = ctx.quarters[n - 1];
    if (q && caption) {
      caption.innerHTML = `<b>${q.date}</b>: Atlas pays fixed ${q.fixedPct.toFixed(2)}% = ${ctx.money(q.fixed, 0)}; SOFR was ${q.floatPct.toFixed(2)}%, so Harbourfront owes ${ctx.money(q.float, 0)}. `
        + (q.net < 0 ? `Net: <b>Harbourfront pays ${ctx.money(-q.net, 0)}</b>.` : `Net: <b>Atlas pays ${ctx.money(q.net, 0)}</b>.`);
    }
  };
  if (qtrs.length) {
    story.querySelector('.swap-chart')?.classList.add('steppable');
    show(reducedMotion() ? qtrs.length : 0);
    if (!reducedMotion() && caption) caption.textContent = `Press play. ${qtrs.length} quarterly payments of IRS-0004 are already known in the database.`;
  }
  const stop = () => { window.clearTimeout(timer); timer = 0; if (playBtn) playBtn.textContent = '▶ Play'; };
  playBtn?.addEventListener('click', () => {
    if (timer) { stop(); return; }
    let n = 0;
    playBtn.textContent = '⏸ Pause';
    const tick = () => {
      n += 1; show(n);
      if (n < qtrs.length) timer = window.setTimeout(tick, reducedMotion() ? 0 : 1300);
      else { timer = 0; playBtn.textContent = '↺ Replay'; }
    };
    if (reducedMotion()) { show(qtrs.length); playBtn.textContent = '↺ Replay'; return; }
    show(0); tick();
  });
  offs.push(stop);

  // SOFR slider
  const slider = story.querySelector<HTMLInputElement>('#sofr');
  slider?.addEventListener('input', () => {
    const v = Number(slider.value);
    const r = quarterNet(EXAMPLE.notional, EXAMPLE.fixedPct, v);
    story.querySelector('#sofrVal')!.textContent = `${v.toFixed(2)}%`;
    const who = r.net > 0 ? `Harbourfront pays Atlas ${ctx.money(r.net, 0)}` : r.net < 0 ? `Atlas pays Harbourfront ${ctx.money(-r.net, 0)}` : 'Nobody pays: the legs cancel out';
    story.querySelector('#sofrOut')!.innerHTML = `Fixed leg ${ctx.money(r.fixed, 0)}, floating leg ${ctx.money(r.float, 0)}. ${who}. Atlas's loan still costs ${EXAMPLE.fixedPct.toFixed(2)}%.`;
  });

  // Lifecycle tabs
  const tabs = [...story.querySelectorAll<HTMLButtonElement>('.lc-step')];
  const panel = story.querySelector<HTMLElement>('#panel-lc')!;
  const select = (i: number, focus = false) => {
    tabs.forEach((t, j) => { t.classList.toggle('on', j === i); t.classList.toggle('done', j < i); t.setAttribute('aria-selected', String(j === i)); t.tabIndex = j === i ? 0 : -1; });
    panel.setAttribute('aria-labelledby', tabs[i].id);
    panel.innerHTML = stepPanel(STEPS[i]);
    if (!reducedMotion()) { panel.classList.remove('swap-in'); void panel.offsetWidth; panel.classList.add('swap-in'); }
    if (focus) tabs[i].focus();
  };
  tabs.forEach((t, i) => {
    t.tabIndex = i === 0 ? 0 : -1;
    t.addEventListener('click', () => select(i));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); select((i + 1) % tabs.length, true); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); select((i - 1 + tabs.length) % tabs.length, true); }
    });
  });

  // UAT race animates when it scrolls into view (the CSS shows the final state otherwise)
  const race = story.querySelector<HTMLElement>('#uatRace');
  if (race && io) {
    const rio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { race.classList.add('go'); rio.disconnect(); } }), { threshold: 0.5 });
    race.classList.add('armed');
    rio.observe(race);
    offs.push(() => rio.disconnect());
  }

  // Checkpoints
  const answered = new Map<number, boolean>();
  const score = story.querySelector<HTMLElement>('.sn-score b')!;
  const endScore = story.querySelector<HTMLElement>('#endScore')!;
  story.querySelectorAll<HTMLElement>('.checkpoint').forEach((cp) => {
    const i = Number(cp.dataset.quiz);
    const why = cp.querySelector<HTMLElement>('.cp-why')!;
    cp.querySelectorAll<HTMLButtonElement>('.cp-opt').forEach((b) => b.addEventListener('click', () => {
      const ok = b.dataset.ok === '1';
      if (!answered.has(i)) answered.set(i, ok);
      cp.querySelectorAll<HTMLButtonElement>('.cp-opt').forEach((o) => { o.classList.remove('picked'); if (o.dataset.ok === '1' && ok) o.classList.add('right'); });
      b.classList.add('picked', ok ? 'right' : 'wrong');
      why.hidden = false;
      why.innerHTML = `<b>${ok ? 'Correct.' : 'Not quite, try again.'}</b> ${ok ? escHtml(CHAPTERS[i].quiz.why) : ''}`;
      if (ok) cp.classList.add('passed');
      navItems[i]?.classList.toggle('quiz-ok', [...cp.querySelectorAll('.cp-opt.right')].length > 0);
      const done = [...story.querySelectorAll('.checkpoint.passed')].length;
      score.textContent = String(done);
      const firstTry = [...answered.values()].filter(Boolean).length;
      endScore.textContent = done === CHAPTERS.length
        ? `All ${CHAPTERS.length} checkpoints done, ${firstTry} right first time. You can now explain this project to someone else.`
        : `${done} of ${CHAPTERS.length} checkpoints done.`;
    }));
  });

  story.querySelector<HTMLAnchorElement>('[data-tour]')?.addEventListener('click', (e) => { e.preventDefault(); onTour(); });

  return () => { offs.forEach((f) => f()); io?.disconnect(); };
}
