// Guided "recruiter tour": a 60-second auto-play that visits each feature, spotlights it
// and explains it in a caption. Play/pause, skip and exit controls; Space, → and Esc work too.
import './tour.css';

export interface TourStep { hash: string; target: string; title: string; text: string; seconds: number }

export const TOUR_STEPS: TourStep[] = [
  { hash: '#/', target: '.hero', seconds: 5, title: 'A swap, from trade to maturity',
    text: 'A business-analysis portfolio project: the full lifecycle of a vanilla interest rate swap, with the documents a BA writes and a working PostgreSQL system that enforces them.' },
  { hash: '#/learn', target: '.story-hero', seconds: 5, title: 'Learn the story',
    text: 'New to swaps? A 10-minute lesson in six chapters: a real trade animated quarter by quarter, the people involved, each lifecycle step linked to the demo, and a checkpoint per chapter.' },
  { hash: '#/brd', target: '.doc', seconds: 5, title: 'Requirements: BRD / FRD',
    text: '16 functional requirements, 10 user stories with Given/When/Then acceptance criteria, business rules, FpML data mapping and a traceability matrix.' },
  { hash: '#/flows', target: '.doc .mermaid', seconds: 5, title: 'Process flows',
    text: 'Swim-lane flow across Front Office, Middle Office, the counterparty, Operations and the overnight batch, plus the trade status state model.' },
  { hash: '#/model', target: '.doc .mermaid', seconds: 5, title: 'Data model',
    text: '16 tables, triggers and 13 PL/pgSQL functions: the lifecycle rules live in the database, not just on paper.' },
  { hash: '#/blotter', target: '.alerts', seconds: 7, title: 'Trade blotter and exceptions',
    text: 'Every swap and its status. The coloured alerts are what an operations team chases first: failed payments, T+1 confirmation breaches, upcoming maturities.' },
  { hash: '#/trade/IRS-0007', target: '.actions', seconds: 7, title: 'Controls you can try',
    text: 'Only the actions valid for the current status are offered, and the database checks the user\'s role. Switch "Acting as" to a trader and the booking is refused.' },
  { hash: '#/heatmap', target: '.hm-wrap', seconds: 6, title: 'Risk heatmap',
    text: 'Net PV01 by currency and tenor, computed live from the swap book. Buckets over the risk limit pulse; click one to drill down to the trades.' },
  { hash: '#/landscape', target: '#scene', seconds: 5, title: '3D cash-flow landscape',
    text: 'Every monthly net payment as an interactive three.js surface: receive vs pay, settled vs projected. Drag to rotate, click a bar to open the trade.' },
  { hash: '#/uat-dashboard', target: '#cmp', seconds: 7, title: 'UAT: 15/20 to 20/20',
    text: 'Two test cycles from the real results: five defects found in cycle 1, fixed, then a full regression in cycle 2 with every scenario passing.' },
  { hash: '#/sql', target: '.sqlpage', seconds: 3, title: 'Real SQL, in your browser',
    text: 'Eleven business queries and a free-form editor on PostgreSQL compiled to WebAssembly. Now it is your turn: explore anything on the left.' },
];

export const TOUR_SECONDS = TOUR_STEPS.reduce((s, x) => s + x.seconds, 0);

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let active: Tour | null = null;
export const tourRunning = () => active !== null;

class Tour {
  i = 0;
  stepElapsed = 0;
  playing = true;
  last = 0;
  raf = 0;
  target: Element | null = null;
  waitingSince = 0;
  root: HTMLDivElement;
  spot: HTMLDivElement;
  card: HTMLDivElement;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); this.stop(); }
    else if (e.key === ' ' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); this.toggle(); }
    else if (e.key === 'ArrowRight' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); this.next(); }
  };

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'tour';
    this.root.innerHTML = `
      <div class="tour-spot" aria-hidden="true"></div>
      <div class="tour-card" role="dialog" aria-label="Recruiter tour" aria-live="polite">
        <div class="tour-meta"><span class="tour-count"></span><span class="tour-time"></span></div>
        <div class="tour-title"></div>
        <div class="tour-text"></div>
        <div class="tour-bar"><i></i></div>
        <div class="tour-ctrl">
          <button class="btn small" data-act="play" type="button"></button>
          <button class="btn small" data-act="skip" type="button" title="Next feature (→)">Skip ⏭</button>
          <span class="spacer"></span>
          <button class="btn small" data-act="exit" type="button" title="End the tour (Esc)">Exit ✕</button>
        </div>
      </div>`;
    this.spot = this.root.querySelector('.tour-spot')!;
    this.card = this.root.querySelector('.tour-card')!;
    this.root.querySelector('[data-act="play"]')!.addEventListener('click', () => this.toggle());
    this.root.querySelector('[data-act="skip"]')!.addEventListener('click', () => this.next());
    this.root.querySelector('[data-act="exit"]')!.addEventListener('click', () => this.stop());
  }

  start() {
    document.body.appendChild(this.root);
    document.documentElement.classList.add('touring');
    document.addEventListener('keydown', this.onKey);
    this.go(0);
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  go(i: number) {
    this.i = i;
    this.stepElapsed = 0;
    this.target = null;
    this.waitingSince = performance.now();
    const s = TOUR_STEPS[i];
    this.card.querySelector('.tour-count')!.textContent = `${i + 1} / ${TOUR_STEPS.length}`;
    this.card.querySelector('.tour-title')!.textContent = s.title;
    this.card.querySelector('.tour-text')!.textContent = s.text;
    this.card.classList.remove('in'); void this.card.offsetWidth; this.card.classList.add('in');
    this.spot.classList.remove('on');
    if (location.hash !== s.hash) location.hash = s.hash;
    this.renderControls();
  }

  frame(t: number) {
    const dt = Math.min(t - this.last, 100);
    this.last = t;
    const s = TOUR_STEPS[this.i];
    // Find the step's element once the page has rendered it.
    if (!this.target || !this.target.isConnected) {
      const el = document.querySelector(s.target);
      if (el) {
        this.target = el;
        el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
        this.spot.classList.add('on');
      }
    }
    // The clock only runs once the feature is on screen (or after a 6 s fallback).
    const ready = !!this.target || t - this.waitingSince > 6000;
    if (this.playing && ready) this.stepElapsed += dt;
    if (this.target) this.place(this.target);
    if (this.stepElapsed >= s.seconds * 1000) {
      if (this.i + 1 < TOUR_STEPS.length) this.go(this.i + 1);
      else { this.stop(true); return; }
    }
    const done = TOUR_STEPS.slice(0, this.i).reduce((a, x) => a + x.seconds, 0) * 1000 + this.stepElapsed;
    (this.card.querySelector('.tour-bar i') as HTMLElement).style.width = `${(100 * done) / (TOUR_SECONDS * 1000)}%`;
    this.card.querySelector('.tour-time')!.textContent = `${Math.max(0, Math.ceil(TOUR_SECONDS - done / 1000))} s left`;
    this.raf = requestAnimationFrame((x) => this.frame(x));
  }

  place(el: Element) {
    const r = el.getBoundingClientRect();
    const pad = 8;
    const top = Math.max(r.top - pad, 4);
    const bottom = Math.min(r.bottom + pad, window.innerHeight - 4);
    Object.assign(this.spot.style, {
      left: `${r.left - pad}px`, top: `${top}px`, width: `${r.width + pad * 2}px`, height: `${Math.max(bottom - top, 0)}px`,
    });
  }

  toggle() { this.playing = !this.playing; this.renderControls(); }
  next() {
    if (this.i + 1 < TOUR_STEPS.length) this.go(this.i + 1);
    else this.stop(true);
  }

  renderControls() {
    const b = this.root.querySelector('[data-act="play"]') as HTMLButtonElement;
    b.textContent = this.playing ? 'Pause ⏸' : 'Play ▶';
    b.title = this.playing ? 'Pause (Space)' : 'Play (Space)';
    this.root.classList.toggle('paused', !this.playing);
  }

  stop(finished = false) {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.onKey);
    document.documentElement.classList.remove('touring');
    this.root.remove();
    active = null;
    if (finished) location.hash = '#/sql';
  }
}

export function startTour() {
  if (active) return;
  active = new Tour();
  active.start();
}

export function stopTour() { active?.stop(); }

export const tourButtonHtml = () =>
  `<button class="btn small primary tour-btn" id="tourBtn" type="button" title="60-second guided tour of every feature">▶ 60s tour</button>`;
export function wireTourButton() {
  document.getElementById('tourBtn')?.addEventListener('click', startTour);
}

/** Start straight away when the link carries ?tour (handy to send to a recruiter). */
export function maybeAutoStartTour() {
  if (new URLSearchParams(location.search).has('tour')) startTour();
}
