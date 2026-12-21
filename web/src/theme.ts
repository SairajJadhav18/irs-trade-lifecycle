// Light/dark theme with a glass-style UI, plus a subtle parallax on the hero background.
// The first visit follows the operating system (prefers-color-scheme); a click on the
// toggle is remembered in localStorage and wins from then on.
import './theme.css';

export type Theme = 'light' | 'dark';
const KEY = 'irs-theme';
const mq = () => window.matchMedia('(prefers-color-scheme: dark)');
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function savedTheme(): Theme | null {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : null;
}
export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function apply(t: Theme, animate: boolean) {
  const root = document.documentElement;
  if (animate && !reducedMotion()) {
    root.classList.add('theme-anim');
    window.setTimeout(() => root.classList.remove('theme-anim'), 450);
  }
  root.dataset.theme = t;
  root.style.colorScheme = t;
  document.querySelectorAll<HTMLButtonElement>('#themeBtn').forEach(syncButton);
  window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
}

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  apply(t, true);
}

export function toggleTheme() {
  setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}

function syncButton(b: HTMLButtonElement) {
  const dark = currentTheme() === 'dark';
  b.innerHTML = `<span class="theme-ico" aria-hidden="true">${dark ? '☀' : '☾'}</span> ${dark ? 'Light' : 'Dark'}`;
  b.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
  b.setAttribute('aria-pressed', String(dark));
}

/** Markup for the topbar toggle; call wireThemeButton() after it is in the DOM. */
export const themeButtonHtml = () => `<button class="btn small theme-btn" id="themeBtn" type="button" title="Switch light / dark theme"></button>`;
export function wireThemeButton() {
  const b = document.getElementById('themeBtn') as HTMLButtonElement | null;
  if (!b) return;
  syncButton(b);
  b.addEventListener('click', toggleTheme);
}

let parallaxOn = false;
function startParallax() {
  if (parallaxOn) return;
  parallaxOn = true;
  const root = document.documentElement;
  let mx = 0, my = 0, frame = 0;
  const paint = () => {
    frame = 0;
    if (reducedMotion()) { root.style.setProperty('--par-x', '0px'); root.style.setProperty('--par-y', '0px'); return; }
    const sy = Math.min(window.scrollY, 600);
    root.style.setProperty('--par-x', `${(mx * 14).toFixed(1)}px`);
    root.style.setProperty('--par-y', `${(sy * 0.25 + my * 10).toFixed(1)}px`);
  };
  const queue = () => { if (!frame) frame = requestAnimationFrame(paint); };
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('pointermove', (e) => {
    mx = e.clientX / window.innerWidth - 0.5;
    my = e.clientY / window.innerHeight - 0.5;
    queue();
  }, { passive: true });
}

/** Call once, before the first render, so there is no flash of the wrong theme. */
export function initTheme() {
  apply(savedTheme() ?? (mq().matches ? 'dark' : 'light'), false);
  mq().addEventListener('change', (e) => { if (!savedTheme()) apply(e.matches ? 'dark' : 'light', true); });
  startParallax();
}
