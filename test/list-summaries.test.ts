import { describe, expect, it } from 'vitest';
import { getRoundups, roundupSummary } from '@/lib/roundups';
import { lists, problems } from '../scripts/write-list-summaries';

describe('write-list-summaries.js', () => {
  it('sees the same lists, in the same order, as the site', () => {
    const shape = (all: { slug: string; products: { id: string }[] }[]) =>
      all.map((l) => [l.slug, l.products.map((p) => p.id)]);
    expect(shape(lists())).toEqual(shape(getRoundups()));
  });

  it('rejects missing, overlong and off-voice copy', () => {
    expect(problems(null)).toHaveLength(1);
    expect(problems({ summary: 'word '.repeat(90) })).toHaveLength(1);
    expect(problems({ summary: 'A truly good phone.' })).toHaveLength(1);
    expect(problems({ summary: 'A good phone, rated 9/10.' })).toHaveLength(1);
    expect(problems({ summary: 'Get the Ear (3a) for its noise canceling.' })).toEqual([]);
  });

  it('hides a summary once a product it was written from leaves the list', () => {
    const list = getRoundups()[0];
    const copy = (products: string[]) => ({ [list.slug]: { summary: 'Get it.', products } });
    expect(roundupSummary(list, copy([list.products[0].id]))).toBe('Get it.');
    expect(roundupSummary(list, copy([list.products[0].id, 'gone']))).toBeUndefined();
  });
});
