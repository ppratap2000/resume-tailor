/* Resume Tailor automation, run by .github/workflows/tailor.yml.
   EVENT=tailor : job link or JD text -> tailored draft (+ ATS score) -> Telegram, with PDF buttons
   EVENT=export : draft id + template + format -> Name_Company.pdf or .docx -> Telegram
   The repo is public and so are Actions logs: never print resume or JD text here. */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const RT = require('../core.js');
const pdfMake = require('pdfmake/build/pdfmake');
const vfs = require('pdfmake/build/vfs_fonts');
pdfMake.vfs = vfs.pdfMake ? vfs.pdfMake.vfs : vfs;
const JSZip = require('jszip');

const env = process.env;
const need = k => { if (!env[k]) throw new Error(`Setup problem: the ${k} secret is missing in GitHub.`); return env[k]; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ---------- services ---------- */
// When Google's model is overloaded (503) or rate-limited (429), alternate with a lighter model and keep waits short.
const MODELS = [...new Set([env.GEMINI_MODEL || 'gemini-flash-latest', env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest'])];
const WAITS = [3000, 8000, 15000, 25000, 40000];
let warned = false, chatId = null;
async function busyNotice() {
  if (warned || !chatId) return;
  warned = true;
  await telegram('sendMessage', { chat_id: chatId, text: 'Google’s AI is busy right now. Still trying, this may take a few more minutes…' }).catch(() => {});
}
async function gemini(prompt, { tools } = {}) {
  const models = [...MODELS];
  for (let attempt = 0; attempt <= WAITS.length; attempt++) {
    const model = models[attempt % models.length];
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': need('GEMINI_API_KEY') },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(tools ? { tools } : {}),
        generationConfig: { temperature: 0.3, ...(tools ? {} : { responseMimeType: 'application/json' }) }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404 && models.length > 1 && model !== models[0]) { console.log(`Model ${model} not available, dropping it`); models.splice(models.indexOf(model), 1); continue; }
    if (res.status === 429 || res.status >= 500) {
      if (attempt === WAITS.length) break;
      console.log(`Gemini ${res.status} on ${model}, retrying in ${WAITS[attempt] / 1000}s`);
      if (attempt >= 1) await busyNotice();
      await sleep(WAITS[attempt]);
      continue;
    }
    if (!res.ok) throw new Error('Gemini error: ' + ((data.error && data.error.message) || res.status));
    return ((data.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
  throw new Error('Gemini is busy or the free-tier limit was reached. Try again in a few minutes.');
}
function parseJSON(raw) {
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('unexpected AI reply');
  return JSON.parse(raw.slice(a, b + 1));
}
async function worker(method, path, body) {
  const res = await fetch(need('WORKER_URL').replace(/\/$/, '') + path, {
    method,
    headers: { Authorization: 'Bearer ' + need('API_SECRET'), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Relay ${path} failed (${res.status}). Check WORKER_URL and API_SECRET.`);
  return res.text();
}
async function telegram(method, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (file) fd.append('document', new Blob([file.data]), file.name);
  const res = await fetch(`https://api.telegram.org/bot${need('TG_TOKEN')}/${method}`, { method: 'POST', body: fd });
  const j = await res.json().catch(() => ({}));
  if (!j.ok) throw new Error('Telegram: ' + (j.description || res.status));
  return j.result;
}
function keyboard(id) {
  const T = ['modern', 'executive', 'minimal', 'compact'], btn = (f, k) => ({ text: (f === 'pdf' ? '📄 PDF ' : '📝 Word ') + k[0].toUpperCase() + k.slice(1), callback_data: `${f}:${k}:${id}` });
  const rows = ['pdf', 'doc'].flatMap(f => [[btn(f, T[0]), btn(f, T[1])], [btn(f, T[2]), btn(f, T[3])]]);
  if (env.APP_URL) rows.push([{ text: '✏️ Edit in app', url: `${env.APP_URL}#draft=${id}&w=${encodeURIComponent(need('WORKER_URL').replace(/\/$/, ''))}` }]);
  return { inline_keyboard: rows };
}

/* ---------- tailor ---------- */
const hasJD = d => d && d.found !== false && typeof d.jd === 'string' && d.jd.trim().length >= 80;
async function getJD(p) {
  if (p.jd && String(p.jd).trim().length >= 80) {
    // Pasted JD text: ask the AI only for the title and company.
    let meta = {};
    try { meta = parseJSON(await gemini('From this job description, return ONLY JSON {"title":"","company":"","location":""} (empty strings if not stated).\n\n"""\n' + String(p.jd).slice(0, 15000) + '\n"""')); } catch (e) { console.log('JD meta skipped: ' + e.message); }
    return { jd: String(p.jd).trim(), title: meta.title || '', company: meta.company || '', location: meta.location || '' };
  }
  if (!p.url) throw new Error('Send me a job link or the job description text.');
  const url = RT.normUrl(p.url);
  let d = null, why = '';
  try {
    const page = await RT.readPage(url);
    d = parseJSON(await gemini('Below is the text of a web page (' + url + ') that should contain a job posting.\n\nPAGE\n"""\n' + page + '\n"""\n\n' + RT.EXTRACT));
  } catch (e) { if (/busy/.test(e.message)) throw e; why = e.message; }
  if (!hasJD(d)) {
    console.log('Page reader did not find a JD, trying Gemini url_context');
    try { d = parseJSON(await gemini('Open and read this job posting: ' + url + '\n\n' + RT.EXTRACT, { tools: [{ url_context: {} }] })); } catch (e) { if (/busy/.test(e.message)) throw e; why = e.message; }
  }
  if (!hasJD(d)) throw new Error(`Couldn’t read the job description from that link${why ? ' (' + why + ')' : ''}. LinkedIn often blocks this: copy the job description text and send it to me instead.`);
  return { jd: d.jd.trim(), title: d.title || '', company: d.company || '', location: d.location || '' };
}

async function tailor(p) {
  const chat = chatId = p.chat || need('TG_CHAT_ID');
  const resume = ((await worker('GET', '/resume')) || '').trim();
  if (resume.length < 80) throw new Error('No base resume saved yet. Send /resume followed by your resume text.');
  const extra = ((await worker('GET', '/details')) || '').trim();
  const job = await getJD(p);
  console.log('JD ready');

  const kws = RT.keywords(job.jd), before = RT.total(resume, kws).score;
  const facts = RT.factsText({ resume, extra, have: [], jd: job.jd });
  let fixes = '(not available)';
  try {
    const a = parseJSON(await gemini(RT.analysePrompt(facts)));
    fixes = (Array.isArray(a.requirements) ? a.requirements : []).filter(q => String(q.status).toLowerCase() !== 'met').map(q => '- ' + q.requirement + ': ' + q.fix).join('\n') || '(none)';
    console.log('Requirement check done');
  } catch (e) { console.log('Requirement check skipped: ' + e.message); }

  const t = parseJSON(await gemini(RT.tailorPrompt(facts, fixes)));
  if (typeof t.resume !== 'string' || !t.resume.trim()) throw new Error('The AI returned an empty resume. Send the link again.');
  const draft = {
    resume: t.resume.trim(), base: resume, extra, jd: job.jd, url: p.url || '',
    title: job.title, company: job.company || (typeof t.company === 'string' ? t.company.trim() : ''), location: job.location,
    before, after: RT.total(t.resume, kws).score,
    changes: Array.isArray(t.changes) ? t.changes.map(String) : [], gaps: Array.isArray(t.gaps) ? t.gaps.map(String) : [], chat
  };
  const { id } = JSON.parse(await worker('POST', '/draft', draft));
  console.log('Draft saved');

  const head = [draft.title, draft.company].filter(Boolean).join(' · ') || 'Your tailored resume';
  await telegram('sendDocument', { chat_id: chat, caption: `Draft for ${head}. Read every line.\nref: ${id}` },
    { data: Buffer.from(draft.resume, 'utf8'), name: RT.fileNameFor(draft.resume, draft.company, 'txt').replace(/\.txt$/, '_draft.txt') });
  const list = (h, a) => a.length ? `\n\n<b>${h}</b>\n` + a.slice(0, 5).map(x => '• ' + esc(x).slice(0, 300)).join('\n') : '';
  let msg = `📄 <b>${esc(head)}</b>${draft.location ? ' (' + esc(draft.location) + ')' : ''}\nATS score: ${before} → <b>${draft.after}</b>`
    + list('What changed', draft.changes) + list('Prepare for these in interviews', draft.gaps)
    + `\n\nRead the draft above. Then pick a PDF or Word template, tap <b>Edit in app</b>, or reply to this message with your corrected full text.`
    + (draft.company ? '' : '\nCompany not found: send <code>/company Name</code> so the file is named correctly.')
    + `\nref: ${id}`;
  if (msg.length > 4000) msg = msg.slice(0, 3900) + `…\nref: ${id}`;
  await telegram('sendMessage', { chat_id: chat, text: msg, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: keyboard(id) });
  console.log('Sent to Telegram');
}

/* ---------- export ---------- */
async function exportPdf(p) {
  const chat = chatId = p.chat || need('TG_CHAT_ID');
  if (!/^[a-f0-9]{32}$/.test(p.id || '')) throw new Error('Unknown draft.');
  const raw = await worker('GET', '/draft/' + p.id);
  if (!raw) throw new Error('That draft has expired. Send the job link again.');
  const d = JSON.parse(raw), theme = RT.THEMES[p.theme] ? p.theme : 'modern';
  const word = p.format === 'doc';
  const data = word
    ? await RT.buildDocx(d.resume, JSZip, theme).generateAsync({ type: 'nodebuffer' })
    : await new Promise((resolve, reject) => {
      try { pdfMake.createPdf(RT.buildPdf(d.resume, theme)).getBuffer(b => resolve(Buffer.from(b))); } catch (e) { reject(e); }
    });
  const name = RT.fileNameFor(d.resume, d.company, word ? 'docx' : 'pdf');
  await telegram('sendDocument', { chat_id: chat, caption: `${RT.THEMES[theme].label} template${word ? ' · Word' : ''} · ATS score ${d.jd ? RT.total(d.resume, RT.keywords(d.jd)).score : '–'}.` }, { data, name });
  console.log(word ? 'Word file sent' : 'PDF sent');
}

/* ---------- main ---------- */
const event = env.EVENT || 'tailor';
let payload = {};
try { payload = JSON.parse(env.PAYLOAD || '{}') || {}; } catch (e) { payload = {}; }
try {
  if (event === 'export') await exportPdf(payload);
  else await tailor(payload);
} catch (e) {
  console.log('Failed: ' + e.message);
  const chat = payload.chat || env.TG_CHAT_ID;
  if (chat && env.TG_TOKEN) await telegram('sendMessage', { chat_id: chat, text: '⚠️ ' + e.message }).catch(() => {});
  process.exitCode = 1;
}
// Free the job so the same link or button can be used again (the Worker ignores repeats while a job runs).
if (/^[a-z]+-[a-f0-9]{32}$/.test(payload.key || '')) await worker('DELETE', '/job/' + payload.key).catch(() => {});
