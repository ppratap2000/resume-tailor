/* Locks and paste buffers in Durable Objects: strongly consistent, one request at a time per object.
   (KV is eventually consistent and caches "not found", so a quick re-delivery could pass a KV check.)
   One object per chat: users never wait on each other's locks, so this scales out with users. */

const stub = (env, chat) => env.LOCKS.get(env.LOCKS.idFromName('chat:' + chat));
const post = (env, chat, path, body) => stub(env, chat).fetch('https://locks/' + path, { method: 'POST', body: JSON.stringify(body) });

/* true if this call took the lock k (free or expired), false if someone holds it. */
export const lock = async (env, chat, k, ttl) => (await (await post(env, chat, 'claim', { k, ttl })).text()) === '1';
export const unlock = (env, chat, k) => post(env, chat, 'release', { k });
// Adds a piece to the chat's paste. start: this piece may begin a new paste. Returns its number, or 0 if not part of a paste.
export const collect = (env, chat, id, text, start) => post(env, chat, 'collect', { chat, id, text, start }).then(r => r.json());
// The joined paste if no piece came after number seq (and clears it), else null.
export const take = (env, chat, seq) => post(env, chat, 'take', { chat, seq }).then(r => r.json());
export const pasteOpen = (env, chat) => post(env, chat, 'open', { chat }).then(r => r.json());

export class Locks {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const b = await req.json(), { k, ttl } = b, st = this.state.storage, now = Date.now(), path = new URL(req.url).pathname;
    if (path === '/collect' || path === '/take' || path === '/open') {
      const bk = 'paste:' + b.chat, buf = await st.get(bk);
      const live = buf && now - buf.at < 10000;
      if (path === '/open') return Response.json(!!live);
      if (path === '/take') {
        if (!buf || buf.seq !== b.seq) return Response.json(null);
        await st.delete(bk);
        return Response.json(buf.parts.sort((x, y) => x.id - y.id).map(x => x.text).join('\n'));
      }
      if (!live && !b.start) return Response.json(0);
      const nb = live ? buf : { parts: [], seq: 0 };
      nb.parts.push({ id: b.id, text: b.text }); nb.seq++; nb.at = now;
      await st.put(bk, nb);
      return Response.json(nb.seq);
    }
    if (path === '/release') { await st.delete(k); return new Response('1'); }
    const until = await st.get(k);
    if (until && until > now) return new Response('0');
    await st.put(k, now + ttl * 1000);
    // Drop expired marks now and then so storage stays small.
    if (!(await st.getAlarm())) await st.setAlarm(now + 3600 * 1000);
    return new Response('1');
  }
  async alarm() {
    const st = this.state.storage, now = Date.now(), old = [];
    for (const [k, until] of await st.list()) if (typeof until === 'number' && until <= now) old.push(k);
    for (let i = 0; i < old.length; i += 128) await st.delete(old.slice(i, i + 128));
    if ((await st.list({ limit: 1 })).size) await st.setAlarm(now + 3600 * 1000);
  }
}
