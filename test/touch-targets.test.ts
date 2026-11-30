import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Clickable labels (the CSS-only sort and filter toggles) are styled in globals.css, not with
// classes in TSX, so the 44px touch-target rule has to be checked here. Ported 2026-11-30 after
// the sort labels were found 16-20px tall and the category chips 42px on phones.
const css = readFileSync(join(__dirname, '..', 'src', 'app', 'globals.css'), 'utf8');

/** Every CSS rule whose selector ends in a label and whose body makes it clickable. */
function clickableLabelRules(source: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of source.matchAll(/([^{};/]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    const body = m[2];
    if (/\blabel$/.test(selector) && /cursor-pointer|cursor:\s*pointer/.test(body)) out.push({ selector, body });
  }
  return out;
}

describe('touch targets', () => {
  it('finds the clickable label rules', () => {
    expect(clickableLabelRules(css).map((r) => r.selector)).toEqual(
      expect.arrayContaining(['.sort-toggle .sort-labels label', '.filter-labels label']),
    );
  });

  it('every clickable label is at least 44px tall', () => {
    for (const r of clickableLabelRules(css)) expect(r.body, r.selector).toMatch(/\bmin-h-11\b/);
  });
});
