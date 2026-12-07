import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Ported 2026-12-07 from Broadway Scorecard (BRO-8463). A skip link only works when its target
// exists and can take focus; Broadway's first version pointed at a <main> without tabIndex, so
// activating it changed nothing for keyboard users.
const layout = readFileSync(join(__dirname, '..', 'src', 'app', 'layout.tsx'), 'utf8');

describe('skip link', () => {
  it('comes before the header and targets the main landmark', () => {
    const link = layout.indexOf('href="#main-content"');
    expect(link).toBeGreaterThan(-1);
    expect(link).toBeLessThan(layout.indexOf('<Header />'));
    expect(layout).toMatch(/<main[^>]*id="main-content"/);
  });

  it('main can take focus and clears the sticky header', () => {
    const main = layout.match(/<main id=[^>]*>/)?.[0] ?? '';
    expect(main).toContain('tabIndex={-1}');
    expect(main).toContain('scroll-mt-16');
  });
});
