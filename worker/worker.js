/* Resume Tailor bot relay (Cloudflare Worker, free tier).
   - Receives Telegram messages (webhook) from the one allowed chat.
   - Starts the GitHub Action with repository_dispatch.
   - Keeps the base resume, extra details and drafts in KV, so nothing private is committed to the public repo.

   Secrets (wrangler secret put): TG_TOKEN, TG_SECRET, ALLOWED_CHAT_ID, GH_TOKEN, API_SECRET
   Vars (wrangler.toml): GH_REPO, APP_URL, APP_ORIGIN.  KV binding: RT */

const DAY = 86400, DRAFT_TTL = 14 * DAY;
let ORIGIN = ''; // this Worker's own URL, used in the "Edit in app" link
const HELP = [
  '<b>Resume Tailor bot</b>',
  '',
  '1. Save your base resume once: send <code>/resume</code> followed by your full resume text, or send a .txt file with the caption <code>/resume</code>.',
  '2. Optional: <code>/details</code> followed by true facts that are not on your resume yet (skills, projects, certifications).',
  '3. Send a job link (LinkedIn or any job page). If the page can’t be read, paste the job description text instead.',
  '',
  'You get a draft with its ATS score. Then tap a PDF template, tap <b>Edit in app</b>, or reply to the draft with your corrected text.',
  '',
  'Other commands: <code>/company Name</code> sets the company for the latest draft (used in the file name). <code>/myresume</code> shows your saved resume.'
].join('\n');

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    ORIGIN = url.origin;
    try {
      if (req.method === 'OPTIONS') return cors(new Response(null, { status: 204 }), env);
      if (p === '/telegram' && req.method === 'POST') return await telegram(req, env);
      if (p.startsWith('/draft/') && req.method === 'GET') {
        const id = p.slice(7);
        const v = /^[a-f0-9]{32}$/.test(id) ? await env.RT.get('draft:' + id) : null;
        return cors(v ? new Response(v, { headers: { 'Content-Type': 'application/json' } }) : new Response('not found', { status: 404 }), env);
      }
      if (p === '/') return new Response('Resume Tailor relay is running.');
      if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
      if (p === '/resume' && req.method === 'GET') return new Response((await env.RT.get('resume')) || '');
      if (p === '/details' && req.method === 'GET') return new Response((await env.RT.get('details')) || '');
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
async function telegram(req, env) {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TG_SECRET) return new Response('forbidden', { status: 403 });
  const u = await req.json();
  const chat = u.callback_query ? u.callback_query.message?.chat?.id : u.message?.chat?.id;
  // Only the owner's chat is served; everyone else is ignored silently.
  if (!chat || String(chat) !== String(env.ALLOWED_CHAT_ID)) return new Response('ok');
  try {
    if (u.callback_query) await onButton(env, u.callback_query, chat);
    else if (u.message) await onMessage(env, u.message, chat);
  } catch (e) {
    await say(env, chat, '⚠️ ' + esc(e.message));
  }
  return new Response('ok'); // always 200, or Telegram keeps retrying
}

async function onButton(env, q, chat) {
  const m = /^pdf:(modern|executive|minimal):([a-f0-9]{32})$/.exec(q.data || '');
  if (!m) return tg(env, 'answerCallbackQuery', { callback_query_id: q.id });
  if (!(await env.RT.get('draft:' + m[2]))) {
    await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: 'This draft has expired. Send the job link again.', show_alert: true });
    return;
  }
  await dispatch(env, 'export', { id: m[2], theme: m[1], chat });
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: 'Making your PDF… about a minute.' });
}

async function onMessage(env, msg, chat) {
  let text = (msg.text || msg.caption || '').trim();
  if (msg.document) {
    const doc = msg.document;
    if (!/\.txt$/i.test(doc.file_name || '') && doc.mime_type !== 'text/plain') return say(env, chat, 'I can read .txt files only. Paste the text, or send it as a .txt file.');
    if (doc.file_size > 200000) return say(env, chat, 'That file is too big. Send a .txt under 200 KB.');
    const f = await tg(env, 'getFile', { file_id: doc.file_id });
    const body = await (await fetch(`https://api.telegram.org/file/bot${env.TG_TOKEN}/${f.result.file_path}`)).text();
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
    return say(env, chat, `Got your edited version. Pick a template for the PDF.\nref: ${id}`, keyboard(id, env));
  }
  if (link) {
    await dispatch(env, 'tailor', { url: link[0], chat });
    return say(env, chat, 'Got it. Reading the job page and tailoring your resume: about 1–2 minutes.');
  }
  if (text.length > 300) {
    await dispatch(env, 'tailor', { jd: text.slice(0, 20000), chat });
    return say(env, chat, 'Got the job description. Tailoring your resume: about 1–2 minutes.');
  }
  return say(env, chat, HELP);
}

async function command(env, chat, name, arg) {
  if (name === 'resume') {
    if (arg.length < 200) return say(env, chat, 'Send <code>/resume</code> followed by your full resume text (or a .txt file with the caption <code>/resume</code>).');
    await env.RT.put('resume', arg);
    return say(env, chat, `Saved your base resume (${arg.split(/\s+/).length} words). Now send me a job link.`);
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
    return say(env, chat, `Company set to <b>${esc(d.company)}</b> for the latest draft. Pick a template for the PDF.\nref: ${id}`, keyboard(id, env));
  }
  return say(env, chat, HELP);
}

/* ---------- helpers ---------- */
async function saveDraft(env, d) {
  const b = crypto.getRandomValues(new Uint8Array(16)), id = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.RT.put('draft:' + id, JSON.stringify(d), { expirationTtl: DRAFT_TTL });
  if (d.chat) await env.RT.put('last:' + d.chat, id, { expirationTtl: DRAFT_TTL });
  return id;
}
function keyboard(id, env) {
  const rows = [[
    { text: '📄 PDF · Modern', callback_data: `pdf:modern:${id}` },
    { text: 'Executive', callback_data: `pdf:executive:${id}` },
    { text: 'Minimal', callback_data: `pdf:minimal:${id}` }
  ]];
  if (env.APP_URL) rows.push([{ text: '✏️ Edit in app', url: `${env.APP_URL}#draft=${id}&w=${encodeURIComponent(ORIGIN)}` }]);
  return { inline_keyboard: rows };
}
async function dispatch(env, type, payload) {
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'resume-tailor-relay', 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_type: type, client_payload: payload })
  });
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
