import { describe, expect, it } from 'vitest';
import {
  articleParagraphs,
  containsQuote,
  decodeEntities,
  hostOf,
  jsonLd,
  isoDate,
  normQuote,
  pageText,
  reviewPages,
  wholeSentence,
} from '../scripts/lib/page';
import { parseJsonReply } from '../scripts/lib/models';

const LONG = 'The battery lasts two full days and the screen is the best on any phone this year.';

describe('pageText', () => {
  it('keeps body text, drops scripts and styles, and joins inline tags', () => {
    const html = `<html><head><style>p{}</style><script>var x="secret"</script></head>
      <body><p>Pixel</a>&#8217;s camera</p><div>is great&nbsp;&amp; fast</div></body></html>`;
    expect(pageText(html)).toBe("Pixel's camera is great & fast");
  });
});

describe('articleParagraphs', () => {
  it('returns long paragraphs only, without navigation, footers or asides', () => {
    const html = `<nav><p>${LONG} nav</p></nav><p class="x">${LONG}</p><p>Short byline</p>
      <aside><p>${LONG} aside</p></aside><footer><p>${LONG} footer</p></footer><p>&ldquo;Quoted&rdquo; <b>bold</b> text that runs long enough to keep.</p>`;
    expect(articleParagraphs(html)).toEqual([LONG, '"Quoted" bold text that runs long enough to keep.']);
  });
});

describe('decodeEntities', () => {
  it('turns curly quotes and dash entities into plain characters', () => {
    expect(decodeEntities('a &ndash; b &mdash; c &#39;d&#x27; &quot;e&quot;')).toBe('a - b - c \'d\' "e"');
  });

  it('decodes every numeric entity, padded or hex, like html.unescape, without decoding twice', () => {
    expect(decodeEntities('Apple&#039;s iPhone')).toBe("Apple's iPhone");
    expect(decodeEntities('caf&#233; &#x2122; &lt;b&gt;')).toBe('café ™ <b>');
    expect(decodeEntities('&amp;#039; stays')).toBe('&#039; stays');
    expect(decodeEntities('bad &#99999999; kept')).toBe('bad \ufffd kept');
    expect(decodeEntities('it&#146;s &pound;800 &unknown;')).toBe('it’s £800 &unknown;');
  });

  it('matches a stored excerpt that still carries entities, as verify-quotes.py does', () => {
    expect(containsQuote("Google's latest foldable phone", 'Google&#039;s latest foldable phone')).toBe(true);
    expect(containsQuote("Google's latest foldable phone", 'Apple&#039;s latest foldable phone')).toBe(false);
  });
});

describe('quote matching', () => {
  it('ignores case, spacing, curly quotes and dashes, like verify-quotes.py', () => {
    expect(normQuote('  It’s  “GREAT” — really ')).toBe('it\'s "great" - really');
    expect(
      containsQuote('Overall, it’s the best phone — for most people.', "It's the best phone - for most people."),
    ).toBe(true);
    expect(containsQuote('Overall, it is fine.', "It's the best phone.")).toBe(false);
    expect(containsQuote('Ultra 3 - *BUY* if you want it. *SKIP* if not.', 'BUY if you want it. SKIP if not.')).toBe(
      true,
    );
    expect(containsQuote('Ultra 3 - *BUY* if you want it.', 'SKIP if you want it.')).toBe(false);
  });
});

describe('wholeSentence', () => {
  // Tom's Guide, Motorola Razr Ultra 2026: the stored quote stopped before "despite...".
  const verdict =
    "Tom's Guide Verdict The Motorola Razr 2026 is a solidly constructed flip phone with a lot of style, but minimum hardware upgrades paired with a steeper $200 year-over-year price hike makes it less appealing despite being one of the most powerful foldable phones around. $1,299.99 at Best Buy";
  const cut =
    'The Motorola Razr 2026 is a solidly constructed flip phone with a lot of style, but minimum hardware upgrades paired with a steeper $200 year-over-year price hike makes it less appealing';

  it('completes a quote the page carries on with, using the page’s own words', () => {
    const whole = wholeSentence(verdict, cut);
    expect(whole).toBe(`${cut} despite being one of the most powerful foldable phones around.`);
    expect(containsQuote(verdict, whole as string)).toBe(true);
  });

  it('keeps the quote as picked when the sentence cannot be completed', () => {
    expect(wholeSentence(verdict, cut, 35)).toBe(cut);
    expect(wholeSentence('It is fast, and cheap Buy now', 'It is fast')).toBe('It is fast');
  });

  it('ends a sentence on "No."', () => {
    expect(wholeSentence('It suits anyone who would answer No. Next', 'It suits anyone')).toBe(
      'It suits anyone who would answer No.',
    );
  });

  it('leaves complete sentences, verdict lines before a byline or heading, and unmatched quotes alone', () => {
    expect(wholeSentence('A great phone. More text.', 'A great phone.')).toBe('A great phone.');
    const byline = 'This is one seriously good PC Written by Ann Example published on 14 May';
    expect(wholeSentence(byline, 'This is one seriously good PC')).toBe('This is one seriously good PC');
    expect(wholeSentence('Other text entirely.', 'A quote not on the page')).toBe('A quote not on the page');
  });

  it('does not end on an abbreviation, and keeps a closing quote mark', () => {
    expect(wholeSentence('It is better vs. the Pixel 10 in daylight. Next.', 'It is better')).toBe(
      'It is better vs. the Pixel 10 in daylight.',
    );
    expect(wholeSentence('He said it is "fast but not great." Next', 'He said it is "fast but not')).toBe(
      'He said it is "fast but not great."',
    );
  });

  it('continues after a comma too', () => {
    expect(wholeSentence('It is fast, and it lasts two days. Next.', 'It is fast')).toBe(
      'It is fast, and it lasts two days.',
    );
  });
});

describe('jsonLd', () => {
  const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

  it('reads rating, critic and date from a Review block', () => {
    const html = ld({
      '@type': 'Review',
      reviewRating: { '@type': 'Rating', ratingValue: '4.5', bestRating: '5' },
      author: [{ '@type': 'Person', name: 'Jane Critic' }],
      datePublished: '2026-09-20T10:00:00Z',
    });
    expect(jsonLd(html)).toEqual({ rating: '4.5/5', critic: 'Jane Critic', date: '2026-09-20' });
  });

  it('flags a page with two different ratings, but not the same rating on two scales', () => {
    const two = ld([
      { '@type': 'Review', reviewRating: { ratingValue: 4, bestRating: 5 } },
      { '@type': 'Review', reviewRating: { ratingValue: 3, bestRating: 5 } },
    ]);
    expect(jsonLd(two).ambiguous).toBe(true);
    const same = ld([
      { '@type': 'Review', reviewRating: { ratingValue: 4, bestRating: 5 } },
      { '@type': 'Review', reviewRating: { ratingValue: 8, bestRating: 10 } },
    ]);
    expect(jsonLd(same).ambiguous).toBeUndefined();
    expect(
      jsonLd(ld({ aggregateRating: { '@type': 'AggregateRating', ratingValue: 3 }, reviewRating: { ratingValue: 4 } }))
        .ambiguous,
    ).toBeUndefined();
  });

  it('defaults bestRating to 5, rejects impossible ratings and skips malformed blocks', () => {
    expect(jsonLd(ld({ reviewRating: { ratingValue: 4 } })).rating).toBe('4/5');
    expect(jsonLd(ld({ reviewRating: { ratingValue: 9, bestRating: 5 } })).rating).toBeUndefined();
    expect(jsonLd('<script type="application/ld+json">{not json</script>')).toEqual({});
  });
});

describe('reviewPages', () => {
  it('adds GSMArena continuation pages and leaves other URLs alone', () => {
    const pages = reviewPages('https://www.gsmarena.com/apple_iphone_17-review-2900.php');
    expect(pages).toHaveLength(9);
    expect(pages[1]).toBe('https://www.gsmarena.com/apple_iphone_17-review-2900p2.php');
    expect(reviewPages('https://www.gsmarena.com/apple_iphone_17-review-2900p3.php')).toHaveLength(1);
    expect(reviewPages('https://www.theverge.com/review/1')).toEqual(['https://www.theverge.com/review/1']);
  });
});

describe('hostOf', () => {
  it('strips www and survives bad URLs', () => {
    expect(hostOf('https://www.theverge.com/x')).toBe('theverge.com');
    expect(hostOf('not a url')).toBe('');
  });
});

describe('parseJsonReply', () => {
  it('pulls an object or an array out of surrounding prose', () => {
    expect(parseJsonReply('Sure: {"a": 1} done')).toEqual({ a: 1 });
    expect(parseJsonReply('Found [{"url": "https://x.com"}].', '[')).toEqual([{ url: 'https://x.com' }]);
  });
  it.each([null, '', 'none', '{bad}', '] [', '}{'])('returns null for %j', (s) => {
    expect(parseJsonReply(s)).toBeNull();
    expect(parseJsonReply(s, '[')).toBeNull();
  });
});

describe('isoDate', () => {
  it('cuts ISO dates to the day and reads written dates as UTC', () => {
    expect(isoDate('2026-09-20T14:30:00-04:00')).toBe('2026-09-20');
    expect(isoDate('17 July 2026')).toBe('2026-07-17');
    expect(isoDate('July 17, 2026')).toBe('2026-07-17');
    expect(isoDate('2026-07-17 09:00:00 GMT')).toBe('2026-07-17');
  });

  it('leaves what it cannot read to fail the date check', () => {
    expect(isoDate('sometime in July')).toBe('sometime i');
  });

  it('is used for the JSON-LD date', () => {
    const html = '<script type="application/ld+json">{"@type":"Review","datePublished":"17 July 2026"}</script>';
    expect(jsonLd(html).date).toBe('2026-07-17');
  });
});
