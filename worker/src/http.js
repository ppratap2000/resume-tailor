/* HTTP helpers: private-API auth and CORS for the web app. */

/* Bearer API_SECRET, compared in constant time so the check can't be timed. */
export function authed(req, env) {
  const a = req.headers.get('Authorization') || '', b = 'Bearer ' + env.API_SECRET;
  if (!env.API_SECRET || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/* Only the web app's origin may read drafts from a browser. */
export function cors(res, env) {
  const h = new Headers(res.headers);
  h.set('Access-Control-Allow-Origin', env.APP_ORIGIN || '*');
  h.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  h.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, headers: h });
}
