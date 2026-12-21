import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOUR_STEPS, TOUR_SECONDS } from '../web/src/tour';

const main = readFileSync(resolve(__dirname, '../web/src/main.ts'), 'utf8');

describe('recruiter tour', () => {
  it('lasts exactly 60 seconds', () => {
    expect(TOUR_SECONDS).toBe(60);
    expect(TOUR_STEPS.every((s) => s.seconds >= 3 && s.seconds <= 8)).toBe(true);
  });

  it('visits each feature once, on routes the app serves', () => {
    const hashes = TOUR_STEPS.map((s) => s.hash);
    expect(new Set(hashes).size).toBe(hashes.length);
    for (const h of hashes) {
      const served = h === '#/' || h.startsWith('#/trade/') || main.includes(`h === '${h}'`);
      expect(served, h).toBe(true);
    }
    for (const must of ['#/heatmap', '#/uat-dashboard', '#/landscape', '#/hologram', '#/blotter', '#/brd']) expect(hashes).toContain(must);
  });

  it('has a caption for every step', () => {
    for (const s of TOUR_STEPS) {
      expect(s.title.length, s.hash).toBeGreaterThan(5);
      expect(s.text.length, s.hash).toBeGreaterThan(40);
      expect(s.target, s.hash).toMatch(/^[.#]/);
    }
  });
});
