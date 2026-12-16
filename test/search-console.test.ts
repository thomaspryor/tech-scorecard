import { describe, expect, it } from 'vitest';
import { addHistory, HISTORY_WEEKS, pickSite, windows } from '../scripts/lib/search-console';

describe('search console helpers', () => {
  it('prefers the domain property, then the www property, and skips unverified ones', () => {
    const www = { siteUrl: 'https://www.thetechscorecard.com/', permissionLevel: 'siteRestrictedUser' };
    const dom = { siteUrl: 'sc-domain:thetechscorecard.com', permissionLevel: 'siteRestrictedUser' };
    expect(pickSite([www, dom])).toBe(dom.siteUrl);
    expect(pickSite([www])).toBe(www.siteUrl);
    expect(pickSite([{ ...dom, permissionLevel: 'siteUnverifiedUser' }])).toBeNull();
    expect(pickSite([{ siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' }])).toBeNull();
  });

  it('reads 28 days ending 3 days ago, and the 28 before', () => {
    const w = windows(new Date('2026-12-16T07:00:00Z'));
    expect(w.current).toEqual({ startDate: '2026-11-16', endDate: '2026-12-13' });
    expect(w.previous).toEqual({ startDate: '2026-10-19', endDate: '2026-11-15' });
  });

  it('replaces a same-week entry and keeps two years', () => {
    const h = Array.from({ length: HISTORY_WEEKS }, (_, i) => ({ endDate: `2025-${String(i).padStart(3, '0')}` }));
    const next = addHistory(h, { endDate: '2027-01-01' });
    expect(next).toHaveLength(HISTORY_WEEKS);
    expect(next.at(-1)).toEqual({ endDate: '2027-01-01' });
    expect(addHistory([{ endDate: 'a', n: 1 }], { endDate: 'a', n: 2 })).toEqual([{ endDate: 'a', n: 2 }]);
  });
});
