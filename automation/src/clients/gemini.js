/* Gemini client with overload handling.
   On 503 (overloaded) or 429 (rate limit) it alternates between models with short waits,
   tells the user once that it is still trying, and finally reports "busy" honestly. */

export const DEFAULT_WAITS = [3000, 8000, 15000, 25000, 40000];

export function createGemini({ apiKey, models, fetchFn = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), waits = DEFAULT_WAITS, onBusy = async () => {}, log = console.log }) {
  let warned = false;
  const key = () => typeof apiKey === 'function' ? apiKey() : apiKey;

  /* Returns the model's text. With tools (e.g. url_context) the reply is free text, otherwise JSON mode. */
  async function generate(prompt, { tools } = {}) {
    const pool = [...models];
    for (let attempt = 0; attempt <= waits.length; attempt++) {
      const model = pool[attempt % pool.length];
      const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          ...(tools ? { tools } : {}),
          generationConfig: { temperature: 0.3, ...(tools ? {} : { responseMimeType: 'application/json' }) }
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404 && pool.length > 1 && model !== pool[0]) { log(`Model ${model} not available, dropping it`); pool.splice(pool.indexOf(model), 1); continue; }
      if (res.status === 429 || res.status >= 500) {
        if (attempt === waits.length) break;
        log(`Gemini ${res.status} on ${model}, retrying in ${waits[attempt] / 1000}s`);
        if (attempt >= 1 && !warned) { warned = true; await onBusy().catch(() => {}); }
        await sleep(waits[attempt]);
        continue;
      }
      if (!res.ok) throw new Error('Gemini error: ' + ((data.error && data.error.message) || res.status));
      return ((data.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
    }
    throw new BusyError();
  }

  /* Same as generate, then parses the JSON object in the reply. */
  const json = async (prompt, opts) => parseJSON(await generate(prompt, opts));
  return { generate, json };
}

export class BusyError extends Error {
  constructor() { super('Gemini is busy or the free-tier limit was reached. Try again in a few minutes.'); this.name = 'BusyError'; }
}

/* Takes the outermost {...} so stray text or code fences around the JSON don't break parsing. */
export function parseJSON(raw) {
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('unexpected AI reply');
  return JSON.parse(raw.slice(a, b + 1));
}
