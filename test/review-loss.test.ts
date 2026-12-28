import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lostReviews } from '../scripts/lib/review-loss';

const r = (productId: string, outletId: string, score = 80) => ({ productId, outletId, score });

describe('lostReviews', () => {
  it('lists reviews that are gone, and not new or changed ones', () => {
    const before = [r('pixel-10', 'cnet'), r('pixel-10', 'wired'), r('iphone-17', 'cnet')];
    const after = [r('pixel-10', 'cnet', 91), r('iphone-17', 'cnet'), r('iphone-17', 'wired')];
    expect(lostReviews(before, after)).toEqual(['pixel-10/wired']);
    expect(lostReviews(before, before)).toEqual([]);
  });
});

describe('the daily refresh', () => {
  it('runs the check on both ways it can finish, before the steps that spend on photos and copy', () => {
    const sh = readFileSync(join(__dirname, '..', 'scripts', 'refresh-pipeline.sh'), 'utf8');
    expect(sh).toMatch(/drop-thin-products\.js\nfi\n(#.*\n)*node scripts\/check-review-loss\.js\nphoto_studio\n/);
    expect(sh).toMatch(/nothing new"; node scripts\/check-review-loss\.js; photo_studio;.*exit 0/);
  });
});
