import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Ported from Broadway Scorecard (BRO-7049): body and card text never goes under 12px.
// Two logo-sized marks are exempt (the beta pill beside the wordmark and the initials in the outlet circle).
const EXEMPT = new Set(['src/components/Header.tsx', 'src/components/product-cards/OutletMark.tsx']);

const SMALL_TEXT = /text-\[(?:(?:\d|1[01])(?:\.\d+)?px|0?\.(?:[0-6]\d*|7(?![5-9])\d*)r?em)\]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(name) ? [p] : [];
  });
}

describe('font floor', () => {
  it('the pattern flags sub-12px sizes and lets 12px and up through', () => {
    for (const bad of [
      'text-[10px]',
      'text-[11.5px]',
      'text-[0.7rem]',
      'text-[.7rem]',
      'text-[0.7em]',
      'text-[0.65rem]',
    ])
      expect(SMALL_TEXT.test(bad), bad).toBe(true);
    for (const ok of ['text-[12px]', 'text-[14px]', 'text-[0.75rem]', 'text-[0.8rem]', 'text-xs', 'text-[100px]'])
      expect(SMALL_TEXT.test(ok), ok).toBe(false);
  });

  it('has no text under 12px outside the exempt marks', () => {
    const bad = files('src')
      .filter((f) => !EXEMPT.has(f))
      .filter((f) => SMALL_TEXT.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});

describe('multi-line clamps', () => {
  it('every line-clamp block also wraps a too-long word', () => {
    const bad = files('src')
      .flatMap((f) =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((l, i) => ({ f, l, i })),
      )
      .filter(({ l }) => /line-clamp-[2-9]/.test(l) && !/break-words|\[overflow-wrap/.test(l))
      .map(({ f, i }) => `${f}:${i + 1}`);
    expect(bad).toEqual([]);
  });
});
