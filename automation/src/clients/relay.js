/* Client for the Cloudflare Worker's private API (Bearer API_SECRET).
   The Worker owns all storage: profiles (resume, details), drafts and job locks. */

export function createRelay({ url, secret, fetchFn = fetch }) {
  const val = v => typeof v === 'function' ? v() : v;

  async function request(method, path, body) {
    const res = await fetchFn(val(url) + path, {
      method,
      headers: { Authorization: 'Bearer ' + val(secret), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Relay ${path.split('?')[0]} failed (${res.status}). Check WORKER_URL and API_SECRET.`);
    return res.text();
  }
  const q = chat => chat ? '?chat=' + encodeURIComponent(chat) : '';

  return {
    url: () => val(url),
    getResume: async chat => ((await request('GET', '/resume' + q(chat))) || '').trim(),
    getDetails: async chat => ((await request('GET', '/details' + q(chat))) || '').trim(),
    saveDraft: async draft => JSON.parse(await request('POST', '/draft', draft)).id,
    getDraft: async id => { const raw = await request('GET', '/draft/' + id); return raw ? JSON.parse(raw) : null; },
    releaseJob: (key, chat) => request('DELETE', '/job/' + key + q(chat))
  };
}
