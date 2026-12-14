import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Ported from Broadway Scorecard (BRO-7049): body and card text never goes under 12px.
// Two logo-sized marks are exempt (the beta pill beside the wordmark and the initials in the outlet circle).
const EXEMPT = new Set(['src/components/Header.tsx', 'src/components/product-cards/OutletMark.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(name) ? [p] : [];
  });
}

describe('font floor', () => {
  it('has no text under 12px outside the exempt marks', () => {
    const bad = files('src')
      .filter((f) => !EXEMPT.has(f))
      .filter((f) =>
        /text-\[(?:(?:\d|1[01])(?:\.\d+)?px|0?\.(?:[0-6]\d*|7[0-4]\d*)rem)\]/.test(readFileSync(f, 'utf8')),
      );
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
