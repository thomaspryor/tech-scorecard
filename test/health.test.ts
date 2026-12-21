import { describe, expect, it } from 'vitest';
import { issueBody, keyFindings, modelFindings, storedVerdict } from '../scripts/lib/health';

describe('keyFindings', () => {
  it('reports a rejected key as something only the owner can fix', () => {
    expect(keyFindings({ name: 'OpenAI', kind: 'required', status: 401 })[0].level).toBe('action');
    expect(keyFindings({ name: 'Gemini', kind: 'required', status: 400, body: { error: {} } })[0].level).toBe('action');
    // ScrapingDog answers a bad key with success:false (HTTP 400 or 500), not 401.
    expect(keyFindings({ name: 'ScrapingDog', kind: 'required', status: 500, body: { success: false } })[0].level).toBe(
      'action',
    );
  });

  it('does not call a key rejected when a proxy in between answered 403', () => {
    expect(keyFindings({ name: 'Bright Data', kind: 'fallback', status: 403 })).toEqual([
      { level: 'note', text: 'Bright Data: could not be checked (HTTP 403).' },
    ]);
    expect(
      keyFindings({ name: 'Bright Data', kind: 'fallback', status: 403, body: { message: 'Invalid token' } })[0].level,
    ).toBe('action');
  });

  it('flags low or spent credits: owner action for a service the site depends on, a note for a fallback', () => {
    const dog = (used: number) =>
      keyFindings({
        name: 'ScrapingDog',
        kind: 'required',
        status: 200,
        body: { requestLimit: 1000, requestUsed: used },
      });
    expect(dog(500)).toEqual([]);
    expect(dog(950)[0]).toMatchObject({ level: 'action', text: 'ScrapingDog: under 10% of its credits left.' });
    // The changing numbers stay out of the line the alert compares, so a lasting problem is not posted again every week.
    expect(dog(960)[0].text).toBe(dog(950)[0].text);
    expect(dog(950)[0].detail).toMatch(/50 of 1000 left/);
    expect(dog(1000)[0].text).toMatch(/out of credits/);
    // The same numbers on a fallback service are only a note.
    const fallback = keyFindings({
      name: 'ScrapingDog',
      kind: 'fallback',
      status: 200,
      body: { requestLimit: 250000, requestUsed: 249000 },
    });
    expect(fallback).toEqual([
      { level: 'note', text: 'ScrapingDog: under 10% of its credits left.', detail: '1000 of 250000 left (0%).' },
    ]);
  });

  it('treats a quota error as owner action only for a service the site depends on', () => {
    expect(keyFindings({ name: 'OpenAI', kind: 'required', status: 429 })[0].level).toBe('action');
    expect(keyFindings({ name: 'Bright Data', kind: 'fallback', status: 429 })[0].level).toBe('note');
  });
});

describe('modelFindings', () => {
  it('asks for a new model only when the list plainly lacks it', () => {
    const openai = { data: [{ id: 'gpt-5.4' }, { id: 'gpt-5.5' }] };
    expect(modelFindings('OpenAI', openai, 'gpt-5.4')).toEqual([]);
    expect(modelFindings('OpenAI', openai, 'gpt-5.2')[0]).toMatchObject({ level: 'action' });
    expect(modelFindings('OpenAI', openai, 'gpt-5.2')[0].text).toContain('(gpt-5.2) is no longer offered');
    const gemini = { models: [{ name: 'models/gemini-3.1-pro-preview' }] };
    expect(modelFindings('Gemini', gemini, 'gemini-3.1-pro-preview')).toEqual([]);
    expect(modelFindings('Gemini', gemini, 'gemini-2.5-pro')[0].level).toBe('action');
  });

  it('proves nothing from a list it could not read in full', () => {
    expect(modelFindings('OpenAI', undefined, 'gpt-5.4')).toEqual([]);
    expect(modelFindings('OpenAI', { data: [] }, 'gpt-5.4')).toEqual([]);
    expect(
      modelFindings('Gemini', { models: [{ name: 'models/x' }], nextPageToken: 'p2' }, 'gemini-3.1-pro-preview'),
    ).toEqual([]);
  });
});

describe('storedVerdict', () => {
  const base = { status: 200, blocked: false, textLength: 9000, quoteFound: true };
  it('finds gone pages and full pages without the quote, and nothing else', () => {
    expect(storedVerdict(base)).toBe('ok');
    expect(storedVerdict({ ...base, status: 404 })).toBe('gone');
    expect(storedVerdict({ ...base, status: 410 })).toBe('gone');
    expect(storedVerdict({ ...base, quoteFound: false })).toBe('quote-missing');
  });
  it('does not judge a page it could not read properly', () => {
    expect(storedVerdict({ ...base, status: 403, quoteFound: false })).toBe('unknown');
    expect(storedVerdict({ ...base, blocked: true, quoteFound: false })).toBe('unknown');
    expect(storedVerdict({ ...base, textLength: 1200, quoteFound: false })).toBe('unknown');
    expect(storedVerdict({ ...base, quoteFound: false, incomplete: true })).toBe('unknown');
    expect(storedVerdict({ ...base, incomplete: true })).toBe('ok');
    expect(storedVerdict({ ...base, status: 0 })).toBe('unknown');
  });
});

describe('issueBody', () => {
  it('is empty without an action finding, so a note alone never opens an issue', () => {
    expect(issueBody('Intro', [{ level: 'note', text: 'Fallback low.' }])).toBe('');
  });
  it('lists action findings as "- " lines and notes apart', () => {
    const body = issueBody('Intro', [
      { level: 'action', text: 'OpenAI: rejected.' },
      { level: 'note', text: 'Bright Data: low.' },
    ]);
    expect(body).toContain('- OpenAI: rejected.');
    expect(body).not.toContain('- Bright Data');
    expect(body).toContain('  Bright Data: low.');
    const withDetail = issueBody('Intro', [{ level: 'action', text: 'X: low.', detail: '5 of 100 left.' }]);
    expect(withDetail.split('\n').filter((l) => l.startsWith('- '))).toEqual(['- X: low.']);
    expect(withDetail).toContain('  5 of 100 left.');
  });
});
