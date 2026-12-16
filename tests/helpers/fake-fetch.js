/* A fetch stand-in: routes requests to handlers by URL and records every call. */

export function fakeFetch(routes) {
  const calls = [];
  async function fetchFn(url, init = {}) {
    url = String(url);
    const call = { url, method: init.method || 'GET', headers: init.headers || {}, body: init.body };
    calls.push(call);
    for (const [match, handler] of routes) {
      if (typeof match === 'string' ? url.includes(match) : match.test(url)) {
        const r = await handler(call, calls);
        return r instanceof Response ? r : Response.json(r);
      }
    }
    throw new Error('unexpected fetch: ' + url);
  }
  fetchFn.calls = calls;
  fetchFn.to = part => calls.filter(c => c.url.includes(part));
  return fetchFn;
}

/* Gemini-shaped reply with the given text (or object, sent as JSON text). */
export const geminiReply = body => Response.json({ candidates: [{ content: { parts: [{ text: typeof body === 'string' ? body : JSON.stringify(body) }] } }] });
export const status = (code, body = {}) => Response.json(body, { status: code });
