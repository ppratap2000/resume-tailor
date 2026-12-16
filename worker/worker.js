/* Resume Tailor bot relay (Cloudflare Worker, free tier).
   - Receives Telegram messages (webhook) from the one allowed chat.
   - Starts the GitHub Action with repository_dispatch.
   - Keeps the base resume, extra details and drafts in KV, so nothing private is committed to the public repo.

   Secrets (wrangler secret put): TG_TOKEN, TG_SECRET, ALLOWED_CHAT_ID, GH_TOKEN, API_SECRET
   Vars (wrangler.toml): GH_REPO, APP_URL, APP_ORIGIN.  KV binding: RT.  Durable Object: LOCKS */

const DAY = 86400, DRAFT_TTL = 14 * DAY;
const JOB_TTL = 15 * 60; // a job counts as "in progress" for at most 15 min (the Action times out after 10)
let ORIGIN = ''; // this Worker's own URL, used in the "Edit in app" link
const HELP = [
  '<b>Resume Tailor bot</b>',
  '',
  '1. Save your base resume once: send your resume as a Word (.docx) file, or <code>/resume</code> followed by your full resume text.',
  '2. Optional: <code>/details</code> followed by true facts that are not on your resume yet (skills, projects, certifications).',
  '3. Send a job link (LinkedIn or any job page). If the page can’t be read, paste the job description text instead.',
  '',
  'You get a draft with its ATS score. Then tap a PDF or Word template, tap <b>Edit in app</b>, or reply to the draft with your corrected text.',
  '',
  'Other commands: <code>/company Name</code> sets the company for the latest draft (used in the file name). <code>/myresume</code> shows your saved resume.'
].join('\n');

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname;
    ORIGIN = url.origin;
    try {
      if (req.method === 'OPTIONS') return cors(new Response(null, { status: 204 }), env);
      if (p === '/telegram' && req.method === 'POST') return await telegram(req, env, ctx);
      if (p.startsWith('/draft/') && req.method === 'GET') {
        const id = p.slice(7);
        const v = /^[a-f0-9]{32}$/.test(id) ? await env.RT.get('draft:' + id) : null;
        return cors(v ? new Response(v, { headers: { 'Content-Type': 'application/json' } }) : new Response('not found', { status: 404 }), env);
      }
      if (p === '/') return new Response('Resume Tailor relay is running.');
      if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
      if (p === '/resume' && req.method === 'GET') return new Response((await env.RT.get('resume')) || '');
      if (p === '/details' && req.method === 'GET') return new Response((await env.RT.get('details')) || '');
      if (p.startsWith('/job/') && req.method === 'DELETE') {
        const key = p.slice(5);
        if (/^[a-z]+-[a-f0-9]{32}$/.test(key)) await unlock(env, 'job:' + key);
        return new Response('ok');
      }
      if (p === '/draft' && req.method === 'POST') {
        const d = await req.json(), id = await saveDraft(env, d);
        return Response.json({ id });
      }
      return new Response('not found', { status: 404 });
    } catch (e) {
      return new Response('error: ' + e.message, { status: 500 });
    }
  }
};

/* ---------- Telegram webhook ---------- */
async function telegram(req, env, ctx) {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TG_SECRET) return new Response('forbidden', { status: 403 });
  const u = await req.json();
  const chat = u.callback_query ? u.callback_query.message?.chat?.id : u.message?.chat?.id;
  // Only the owner's chat is served; everyone else is ignored silently.
  if (!chat || String(chat) !== String(env.ALLOWED_CHAT_ID)) return new Response('ok');
  // Telegram re-delivers an update if it thinks we missed it: handle each update only once.
  // (A Durable Object lock, not KV: KV is eventually consistent and caches "not found",
  // so a quick re-delivery could pass a KV check and start a second run.)
  if (u.update_id !== undefined && !(await lock(env, 'upd:' + u.update_id, 3600))) return new Response('ok');
  // Answer Telegram at once and do the work afterwards: a slow reply makes Telegram re-send the update.
  ctx.waitUntil((async () => {
    try {
      if (u.callback_query) await onButton(env, u.callback_query, chat);
      else if (u.message) await onMessage(env, u.message, chat);
    } catch (e) {
      await say(env, chat, '⚠️ ' + esc(e.message)).catch(() => {});
    }
  })());
  return new Response('ok'); // always 200, or Telegram keeps retrying
}

async function onButton(env, q, chat) {
  const m = /^(pdf|doc):(modern|executive|minimal|compact):([a-f0-9]{32})$/.exec(q.data || ''), kind = m && m[1] === 'doc' ? 'Word file' : 'PDF';
  if (!m) return tg(env, 'answerCallbackQuery', { callback_query_id: q.id });
  if (!(await env.RT.get('draft:' + m[3]))) {
    await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: 'This draft has expired. Send the job link again.', show_alert: true });
    return;
  }
  const key = await startJob(env, 'export', m[1] + ':' + m[2] + ':' + m[3]);
  if (!key) return tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: `Already making this ${kind}. It will arrive here shortly.` });
  await dispatch(env, 'export', { id: m[3], theme: m[2], format: m[1], chat, key });
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: `Making your ${kind}… about a minute.` });
}

async function onMessage(env, msg, chat) {
  let text = (msg.text || msg.caption || '').trim();
  if (msg.document) {
    const doc = msg.document, name = doc.file_name || '';
    const isDocx = /\.docx$/i.test(name) || doc.mime_type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isTxt = /\.txt$/i.test(name) || doc.mime_type === 'text/plain';
    if (!isDocx && !isTxt) return say(env, chat, 'I can read Word (.docx) and .txt files. For a PDF, open it in Word and save it as .docx, or paste the text.');
    if (doc.file_size > 3000000) return say(env, chat, 'That file is too big. Send one under 3 MB.');
    const f = await tg(env, 'getFile', { file_id: doc.file_id });
    const res = await fetch(`https://api.telegram.org/file/bot${env.TG_TOKEN}/${f.result.file_path}`);
    let body;
    try { body = isDocx ? await docxText(await res.arrayBuffer()) : await res.text(); }
    catch (e) { return say(env, chat, 'I couldn’t read that Word file (' + esc(e.message) + '). Save it again as .docx, or paste the text.'); }
    // A Word file sent on its own (no caption, not a reply) is your base resume.
    if (isDocx && !text && !msg.reply_to_message) text = '/resume';
    text = (text ? text + '\n' : '') + body.trim();
  }
  const cmd = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(text);
  if (cmd) return command(env, chat, cmd[1].toLowerCase(), cmd[2].trim());

  const link = /https?:\/\/[^\s<>"]+/.exec(text);
  // A long reply to one of the bot's drafts = the user's edited version of that draft.
  if (msg.reply_to_message && !link && text.length > 300) {
    const r = msg.reply_to_message, ref = /ref: ([a-f0-9]{32})/.exec((r.text || '') + ' ' + (r.caption || ''));
    const baseId = ref ? ref[1] : await env.RT.get('last:' + chat);
    const base = baseId && JSON.parse((await env.RT.get('draft:' + baseId)) || 'null');
    if (!base) return say(env, chat, 'That draft has expired. Send the job link again.');
    const id = await saveDraft(env, { ...base, resume: text, edited: true });
    return say(env, chat, `Got your edited version. Pick a PDF or Word template.\nref: ${id}`, keyboard(id, env));
  }
  if (link && !(await pasteOpen(env, chat))) {
    const key = await startJob(env, 'tailor', jobUrl(link[0]));
    if (!key) return say(env, chat, BUSY);
    await dispatch(env, 'tailor', { url: link[0], chat, key });
    return say(env, chat, 'Got it. Reading the job page and tailoring your resume: about 1–2 minutes.');
  }
  // Telegram splits a long paste into several messages (4096 characters each): join them into one JD.
  const seq = await collect(env, chat, msg.message_id, text, !link && text.length > 300);
  if (seq) {
    await new Promise(r => setTimeout(r, PASTE_WAIT));
    const whole = await take(env, chat, seq);
    if (whole === null) return; // a later piece arrived; that one finishes the job
    const jd = whole.slice(0, 20000), key = await startJob(env, 'tailor', 'jd:' + jd.replace(/\s+/g, ' '));
    if (!key) return say(env, chat, BUSY);
    await dispatch(env, 'tailor', { jd, chat, key });
    return say(env, chat, 'Got the job description. Tailoring your resume: about 1–2 minutes.');
  }
  return say(env, chat, HELP);
}

async function command(env, chat, name, arg) {
  if (name === 'resume') {
    if (arg.length < 200) return say(env, chat, 'Send me your resume as a Word (.docx) file, or <code>/resume</code> followed by your full resume text.');
    await env.RT.put('resume', arg);
    const first = arg.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2).join(' · ');
    return say(env, chat, `Saved your base resume (${arg.split(/\s+/).length} words), starting with: <b>${esc(first.slice(0, 120))}</b>\n\nSend /myresume to check how I read it. Now send me a job link.`);
  }
  if (name === 'details') {
    await env.RT.put('details', arg);
    return say(env, chat, arg ? 'Saved your additional details.' : 'Cleared your additional details.');
  }
  if (name === 'myresume') {
    const r = (await env.RT.get('resume')) || '';
    return say(env, chat, r ? '<pre>' + esc(r.slice(0, 3800)) + '</pre>' : 'No resume saved yet. Send <code>/resume</code> followed by your resume text.');
  }
  if (name === 'company') {
    const id = await env.RT.get('last:' + chat), d = id && JSON.parse((await env.RT.get('draft:' + id)) || 'null');
    if (!d) return say(env, chat, 'No recent draft. Send a job link first.');
    if (!arg) return say(env, chat, 'Send <code>/company Name</code>, for example <code>/company Google</code>.');
    d.company = arg.slice(0, 80);
    await env.RT.put('draft:' + id, JSON.stringify(d), { expirationTtl: DRAFT_TTL });
    return say(env, chat, `Company set to <b>${esc(d.company)}</b> for the latest draft. Pick a PDF or Word template.\nref: ${id}`, keyboard(id, env));
  }
  return say(env, chat, HELP);
}

/* ---------- Word (.docx) to plain text, no libraries ----------
   A .docx is a zip; the text is in word/document.xml. Bullet/numbered paragraphs become "- " lines. */
async function docxText(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a valid .docx');
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    if (name === 'word/document.xml') {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      let xml;
      if (method === 0) xml = new TextDecoder().decode(data);
      else if (method === 8) xml = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      else throw new Error('unsupported compression');
      return xmlToText(xml);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('no document text found');
}
function xmlToText(xml) {
  const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  const lines = [];
  for (const [para] of xml.matchAll(/<w:p(?=[\s>])[\s\S]*?<\/w:p>/g)) {
    let t = '';
    for (const m of para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) t += m[1] !== undefined ? dec(m[1]) : m[0] === '<w:tab/>' ? ' ' : '\n';
    t = t.replace(/[ \t]+/g, ' ').trim();
    const isList = /<w:numPr>/.test(para) || /<w:pStyle w:val="[^"]*(List|Bullet)[^"]*"/i.test(para);
    if (t && isList && !/^[-•*▪●]/.test(t)) t = '- ' + t;
    lines.push(t);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- one run per job ----------
   The same link (or JD, or PDF button) sent again while it is still running is ignored.
   The Action removes the mark when it finishes, so a failed job can be retried at once. */
const BUSY = 'I’m already working on that job. The draft will arrive here in a minute or two.';
async function startJob(env, type, what) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(type + '|' + what)));
  const key = type + '-' + [...h.slice(0, 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  return (await lock(env, 'job:' + key, JOB_TTL)) ? key : null;
}

/* ---------- locks (one Durable Object: strongly consistent, one request at a time) ---------- */
const PASTE_WAIT = 3000; // ms of quiet after the last piece of a split paste
const lockStub = env => env.LOCKS.get(env.LOCKS.idFromName('locks'));
async function lock(env, k, ttl) {
  const r = await lockStub(env).fetch('https://locks/claim', { method: 'POST', body: JSON.stringify({ k, ttl }) });
  return (await r.text()) === '1';
}
const call = (env, path, body) => lockStub(env).fetch('https://locks/' + path, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
// Adds a piece to the chat's paste. start: this piece may begin a new paste. Returns its number, or 0 if not part of a paste.
const collect = (env, chat, id, text, start) => call(env, 'collect', { chat, id, text, start });
// The joined paste if no piece came after number seq (and clears it), else null.
const take = (env, chat, seq) => call(env, 'take', { chat, seq });
const pasteOpen = (env, chat) => call(env, 'open', { chat });
const unlock = (env, k) => lockStub(env).fetch('https://locks/release', { method: 'POST', body: JSON.stringify({ k }) });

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
    for (const [k, until] of await st.list()) if (until <= now) old.push(k);
    for (let i = 0; i < old.length; i += 128) await st.delete(old.slice(i, i + 128));
    if ((await st.list({ limit: 1 })).size) await st.setAlarm(now + 3600 * 1000);
  }
}
// Same job, different link forms: LinkedIn search/collection links and /jobs/view/ links share the job id.
function jobUrl(u) {
  const li = /linkedin\.com.*?(?:currentJobId=|\/jobs\/view\/(?:[^\/?#]*-)?)(\d{6,})/i.exec(u);
  if (li) return 'linkedin:' + li[1];
  return u.replace(/#.*$/, '').replace(/[?&]utm_[^&]*/g, '').replace(/\/+$/, '').toLowerCase();
}

/* ---------- helpers ---------- */
async function saveDraft(env, d) {
  const b = crypto.getRandomValues(new Uint8Array(16)), id = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.RT.put('draft:' + id, JSON.stringify(d), { expirationTtl: DRAFT_TTL });
  if (d.chat) await env.RT.put('last:' + d.chat, id, { expirationTtl: DRAFT_TTL });
  return id;
}
function keyboard(id, env) {
  const T = ['modern', 'executive', 'minimal', 'compact'], btn = (f, k) => ({ text: (f === 'pdf' ? '📄 PDF ' : '📝 Word ') + k[0].toUpperCase() + k.slice(1), callback_data: `${f}:${k}:${id}` });
  const rows = ['pdf', 'doc'].flatMap(f => [[btn(f, T[0]), btn(f, T[1])], [btn(f, T[2]), btn(f, T[3])]]);
  if (env.APP_URL) rows.push([{ text: '✏️ Edit in app', url: `${env.APP_URL}#draft=${id}&w=${encodeURIComponent(ORIGIN)}` }]);
  return { inline_keyboard: rows };
}
async function dispatch(env, type, payload) {
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'resume-tailor-relay', 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_type: type, client_payload: payload })
  });
  if (r.status !== 204 && payload.key) await unlock(env, 'job:' + payload.key);
  if (r.status !== 204) throw new Error('Could not start the GitHub workflow (' + r.status + '). Check GH_TOKEN and GH_REPO.');
}
const tg = (env, method, body) => fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then(r => r.json());
const say = (env, chat, text, reply_markup) => tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(reply_markup ? { reply_markup } : {}) });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function authed(req, env) {
  const a = req.headers.get('Authorization') || '', b = 'Bearer ' + env.API_SECRET;
  if (!env.API_SECRET || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
function cors(res, env) {
  const h = new Headers(res.headers);
  h.set('Access-Control-Allow-Origin', env.APP_ORIGIN || '*');
  h.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  h.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, headers: h });
}
