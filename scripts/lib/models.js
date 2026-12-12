// The two model APIs the pipeline calls (OpenAI and Gemini), shared by score-reviews.js and
// refresh.js. Calls use fetch with the key in a header: a key on a curl command line can be
// read from the process list and is echoed in execFileSync's error message.

const OPENAI_MODEL = 'gpt-5.4';
const GEMINI_MODEL = 'gemini-3.1-pro-preview';

/**
 * POST a JSON body and return the parsed reply. An HTTP or API error throws with the status
 * and the API's message, never the request headers.
 * @param {string} url
 * @param {Record<string, string>} headers
 * @param {unknown} body
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
async function postJson(url, headers, body, timeoutMs = 90_000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    // A cut-off or HTML reply is an error, never an empty answer: an empty answer would
    // read as "no reviews found" and mark the product as checked.
    throw new Error(`HTTP ${res.status}: ${res.ok ? 'reply is not JSON' : res.statusText}`);
  }
  if (!res.ok || out.error) throw new Error(`HTTP ${res.status}: ${out.error?.message ?? res.statusText}`);
  return out;
}

/**
 * The text of an OpenAI chat completion, asked for as a JSON object. Needs OPENAI_API_KEY.
 * @param {string} prompt
 * @returns {Promise<string>}
 */
async function openaiText(prompt) {
  const out = await postJson(
    'https://api.openai.com/v1/chat/completions',
    { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    {
      model: OPENAI_MODEL,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    },
  );
  return out.choices?.[0]?.message?.content || '';
}

/**
 * The text of a Gemini answer. With `search` the model may use Google Search grounding (and
 * then cannot be held to JSON output); without it the answer is JSON. Needs GEMINI_API_KEY.
 * @param {string} prompt
 * @param {{search?: boolean, timeoutMs?: number}} [opts]
 * @returns {Promise<string>}
 */
async function geminiText(prompt, { search = false, timeoutMs } = {}) {
  /** @type {Record<string, unknown> & {generationConfig: Record<string, unknown>}} */
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0 } };
  if (search) {
    body.tools = [{ google_search: {} }];
    // Discovery returns candidates, not scores. Bound reasoning latency so
    // grounded searches can finish within the four-minute request window.
    body.generationConfig.thinkingConfig = { thinkingLevel: 'low' };
  } else body.generationConfig.responseMimeType = 'application/json';
  const out = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
    body,
    timeoutMs,
  );
  return (out.candidates?.[0]?.content?.parts || []).map((/** @type {{text?: string}} */ x) => x.text || '').join('');
}

/**
 * Gemini's JSON answer about one image (a JPEG), e.g. whether it is a usable product photo. Needs GEMINI_API_KEY.
 * @param {string} prompt
 * @param {Buffer} jpeg
 * @returns {Promise<string>}
 */
async function geminiImageText(prompt, jpeg) {
  const out = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
    {
      contents: [
        {
          role: 'user',
          parts: [{ inline_data: { mime_type: 'image/jpeg', data: jpeg.toString('base64') } }, { text: prompt }],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    },
  );
  return (out.candidates?.[0]?.content?.parts || []).map((/** @type {{text?: string}} */ x) => x.text || '').join('');
}

/**
 * Runs `fn` again after a rate limit (429), a server error (5xx) or a timeout, waiting 20s, then 60s. Other errors,
 * such as a refused request, are thrown at once.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {number[]} [waits] milliseconds before each retry
 * @returns {Promise<T>}
 */
async function withRetry(fn, waits = [20_000, 60_000]) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
      if (i >= waits.length || !/HTTP (429|5\d\d)|TimeoutError|aborted|fetch failed/.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}

/**
 * Gemini's JSON answer about several images (JPEGs, shown in order), e.g. an original photo and an edited copy.
 * @param {string} prompt
 * @param {Buffer[]} jpegs
 * @returns {Promise<string>}
 */
async function geminiImagesText(prompt, jpegs) {
  const out = await withRetry(() =>
    postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      {
        contents: [
          {
            role: 'user',
            parts: [
              ...jpegs.map((j) => ({ inline_data: { mime_type: 'image/jpeg', data: j.toString('base64') } })),
              { text: prompt },
            ],
          },
        ],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      },
      180_000,
    ),
  );
  return (out.candidates?.[0]?.content?.parts || []).map((/** @type {{text?: string}} */ x) => x.text || '').join('');
}

/**
 * Picks the best Gemini image-editing model from the account's model list: a "pro" image model before a "flash" one,
 * then the highest version. Image models are renamed often (preview, GA, new versions), so the name is not hard-coded.
 * @param {{name: string, supportedGenerationMethods?: string[]}[]} models
 * @returns {string | null} the model id, without the "models/" prefix
 */
function pickImageModel(models) {
  const ids = models
    .filter((m) => (m.supportedGenerationMethods || ['generateContent']).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((id) => /^gemini-.*image/.test(id) && !/lite|tts|embedding|live|audio/.test(id));
  const version = (/** @type {string} */ id) => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] || 0);
  const rank = (/** @type {string} */ id) =>
    (/pro/.test(id) ? 1000 : 0) + version(id) * 10 + (/preview|exp/.test(id) ? 0 : 1);
  return ids.sort((a, b) => rank(b) - rank(a))[0] || null;
}

/** @type {Promise<string> | null} */
let imageModelPromise = null;
/** The image-editing model in use: GEMINI_IMAGE_MODEL when set, else the best one the key can call. */
function geminiImageModel() {
  if (process.env.GEMINI_IMAGE_MODEL) return Promise.resolve(process.env.GEMINI_IMAGE_MODEL);
  imageModelPromise ??= (async () => {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: listing Gemini models failed`);
    const picked = pickImageModel((await res.json()).models || []);
    if (!picked) throw new Error('no Gemini image model is available to this key');
    return picked;
  })();
  return imageModelPromise;
}

/**
 * An edited copy of one image (a JPEG), as image bytes (PNG or JPEG). Throws when the model returns no image.
 * @param {string} prompt
 * @param {Buffer} jpeg
 * @param {{aspectRatio?: string}} [opts]
 * @returns {Promise<{image: Buffer, model: string}>}
 */
async function geminiImageEdit(prompt, jpeg, { aspectRatio = '3:4' } = {}) {
  const model = await geminiImageModel();
  const out = await withRetry(() =>
    postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      {
        contents: [
          {
            role: 'user',
            parts: [{ inline_data: { mime_type: 'image/jpeg', data: jpeg.toString('base64') } }, { text: prompt }],
          },
        ],
        generationConfig: {
          responseModalities: ['IMAGE'],
          // Only the Pro image models take a size; the others reject the field.
          imageConfig: /pro/.test(model) ? { aspectRatio, imageSize: '2K' } : { aspectRatio },
        },
      },
      240_000,
    ),
  );
  const parts = out.candidates?.[0]?.content?.parts || [];
  // Thinking models can return draft images first ("thought" parts); the last real image is the answer.
  const img = parts
    .filter((/** @type {any} */ p) => !p.thought && (p.inlineData || p.inline_data)?.data)
    .map((/** @type {any} */ p) => (p.inlineData || p.inline_data).data)
    .pop();
  if (!img) throw new Error(`${model} returned no image (${out.candidates?.[0]?.finishReason || 'no reason given'})`);
  return { image: Buffer.from(img, 'base64'), model };
}

/**
 * The JSON value in a model reply: the text from the first `open` to the last `close`, parsed.
 * Null when there is none or it does not parse.
 * @param {unknown} s
 * @param {'{' | '['} [open]
 * @returns {any}
 */
function parseJsonReply(s, open = '{') {
  const close = open === '{' ? '}' : ']';
  const t = String(s || '');
  const a = t.indexOf(open);
  const b = t.lastIndexOf(close);
  if (a < 0 || b < a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    return null;
  }
}

module.exports = {
  OPENAI_MODEL,
  GEMINI_MODEL,
  postJson,
  openaiText,
  geminiText,
  geminiImageText,
  geminiImagesText,
  geminiImageEdit,
  geminiImageModel,
  pickImageModel,
  withRetry,
  parseJsonReply,
};
