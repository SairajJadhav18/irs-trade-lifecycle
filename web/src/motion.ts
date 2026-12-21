// Small, dependency-free motion helpers for the overview page.
// Every effect checks prefers-reduced-motion and falls back to the final state.

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Types `text` into `el` one character at a time. Screen readers get the full text from aria-label. */
export function typewriter(el: HTMLElement, text: string, msPerChar = 55): () => void {
  el.setAttribute('aria-label', text);
  const target = el.querySelector<HTMLElement>('.tw-text') ?? el;
  if (reducedMotion()) { target.textContent = text; el.classList.add('tw-done'); return () => {}; }
  let i = 0;
  let timer = 0;
  target.textContent = '';
  const step = () => {
    if (!el.isConnected) return;
    target.textContent = text.slice(0, ++i);
    if (i < text.length) timer = window.setTimeout(step, msPerChar + (text[i - 1] === ' ' ? 40 : 0));
    else el.classList.add('tw-done');
  };
  timer = window.setTimeout(step, 350);
  return () => window.clearTimeout(timer);
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Counts every `[data-count]` element under `root` from 0 up to its value the first time it
 * scrolls into view. The HTML already holds the final number, so without JavaScript, or with
 * reduced motion, the real value is what shows.
 */
export function countUpOnView(root: ParentNode, durationMs = 1800): () => void {
  const els = [...root.querySelectorAll<HTMLElement>('[data-count]')];
  if (!els.length || reducedMotion() || !('IntersectionObserver' in window)) return () => {};
  const frames = new Set<number>();
  const run = (el: HTMLElement) => {
    const to = Number(el.dataset.count);
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      el.textContent = Math.round(to * easeOutCubic(t)).toLocaleString('en-US');
      if (t < 1 && el.isConnected) frames.add(requestAnimationFrame(tick));
    };
    frames.add(requestAnimationFrame(tick));
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      run(e.target as HTMLElement);
    }
  }, { threshold: 0.6 });
  for (const el of els) { el.textContent = '0'; io.observe(el); }
  return () => { io.disconnect(); frames.forEach(cancelAnimationFrame); };
}
