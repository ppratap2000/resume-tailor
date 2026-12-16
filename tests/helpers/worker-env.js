/* In-memory stand-ins for the Worker's bindings: KV, and a Durable Object namespace that runs the
   real Locks class. Plus helpers to send Telegram updates and private API calls. */
import worker, { Locks } from '../../worker/src/index.js';
import { fakeFetch } from './fake-fetch.js';

class MemoryKV {
  constructor() { this.m = new Map(); }
  async get(k) { return this.m.has(k) ? this.m.get(k) : null; }
  async put(k, v) { this.m.set(k, String(v)); }
}
class MemoryStorage {
  constructor() { this.m = new Map(); this.alarm = null; }
  async get(k) { return this.m.get(k); }
  async put(k, v) { this.m.set(k, structuredClone(v)); }
  async delete(k) { for (const x of [].concat(k)) this.m.delete(x); }
  async list({ limit } = {}) { return new Map([...this.m].sort().slice(0, limit ?? Infinity)); }
  async getAlarm() { return this.alarm; }
  async setAlarm(t) { this.alarm = t; }
}
class DONamespace {
  constructor() { this.objects = new Map(); }
  idFromName(name) { return name; }
  get(id) {
    if (!this.objects.has(id)) this.objects.set(id, new Locks({ storage: new MemoryStorage() }));
    const obj = this.objects.get(id);
    return { fetch: (url, init) => obj.fetch(new Request(url, init)) };
  }
}

export const OWNER = '111', FRIEND = '222', STRANGER = '999';

export function createWorld(extraEnv = {}) {
  const env = {
    RT: new MemoryKV(), LOCKS: new DONamespace(),
    TG_TOKEN: 'tg', TG_SECRET: 'hook-secret', ALLOWED_CHAT_ID: `${OWNER}, ${FRIEND}`, GH_TOKEN: 'gh', API_SECRET: 'api-secret',
    GH_REPO: 'me/resume-tailor', APP_URL: 'https://app.test/', APP_ORIGIN: 'https://app.test', PASTE_WAIT_MS: '20', ...extraEnv
  };
  const files = new Map();
  const f = fakeFetch([
    ['api.github.com', () => new Response(null, { status: world.githubStatus })],
    ['api.telegram.org/file/', c => new Response(files.get(c.url.split('/').pop()))],
    ['/getFile', c => ({ ok: true, result: { file_path: JSON.parse(c.body).file_id } })],
    ['api.telegram.org', () => ({ ok: true, result: {} })]
  ]);
  let update = 1, inflight = 0, realFetch;
  const pending = [];
  const ctx = { waitUntil: p => pending.push(p) };

  // The Worker calls the global fetch: swap it in while any request is in flight (requests may overlap).
  async function request(path, { method = 'GET', body, headers = {} } = {}) {
    if (!inflight++) { realFetch = globalThis.fetch; globalThis.fetch = f; }
    try {
      const res = await worker.fetch(new Request('https://relay.test' + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env, ctx);
      while (pending.length) await pending.shift();
      return res;
    } finally { if (!--inflight) globalThis.fetch = realFetch; }
  }
  const tgUpdate = (u, secret = env.TG_SECRET) => request('/telegram', { method: 'POST', body: { update_id: u.update_id ?? update++, ...u }, headers: { 'X-Telegram-Bot-Api-Secret-Token': secret } });

  const world = {
    githubStatus: 204,
    env, f, files,
    request,
    api: (path, opts = {}) => request(path, { ...opts, headers: { Authorization: 'Bearer ' + env.API_SECRET, ...(opts.headers || {}) } }),
    send: (chat, text, extra = {}) => tgUpdate({ message: { message_id: update, chat: { id: +chat }, text, ...extra } }),
    tap: (chat, data) => tgUpdate({ callback_query: { id: 'q' + update, data, message: { chat: { id: +chat } } } }),
    tgUpdate,
    /* Messages the bot sent, as parsed JSON bodies. */
    said: () => f.to('/sendMessage').map(c => JSON.parse(c.body)),
    answers: () => f.to('/answerCallbackQuery').map(c => JSON.parse(c.body)),
    dispatches: () => f.to('api.github.com').map(c => JSON.parse(c.body))
  };
  return world;
}
