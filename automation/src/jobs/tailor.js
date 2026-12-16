/* Tailor job: job link or pasted JD -> tailored draft with ATS scores -> Telegram, with export buttons.
   Logs name steps only: the repo is public and so are Actions logs, so resume and JD text never get printed. */
import { keywords, total, factsText, analysePrompt, tailorPrompt, EXTRACT, normUrl, readPage, fileNameFor, exportKeyboard, editLink } from '../../../core/index.js';
import { BusyError } from '../clients/gemini.js';
import { esc } from '../clients/telegram.js';

const MIN_JD = 80;
const hasJD = d => d && d.found !== false && typeof d.jd === 'string' && d.jd.trim().length >= MIN_JD;

/* Gets the job description: pasted text as is, or a link read in layers (reader service, then Gemini's URL tool). */
export async function getJobDescription(p, { gemini, fetchFn = fetch, log = console.log }) {
  if (p.jd && String(p.jd).trim().length >= MIN_JD) {
    // Pasted JD text: ask the AI only for the title and company.
    let meta = {};
    try { meta = await gemini.json('From this job description, return ONLY JSON {"title":"","company":"","location":""} (empty strings if not stated).\n\n"""\n' + String(p.jd).slice(0, 15000) + '\n"""'); }
    catch (e) { if (e instanceof BusyError) throw e; log('JD meta skipped: ' + e.message); }
    return { jd: String(p.jd).trim(), title: meta.title || '', company: meta.company || '', location: meta.location || '' };
  }
  if (!p.url) throw new Error('Send me a job link or the job description text.');
  const url = normUrl(p.url);
  let d = null, why = '';
  try {
    const page = await readPage(url, fetchFn);
    d = await gemini.json('Below is the text of a web page (' + url + ') that should contain a job posting.\n\nPAGE\n"""\n' + page + '\n"""\n\n' + EXTRACT);
  } catch (e) { if (e instanceof BusyError) throw e; why = e.message; }
  if (!hasJD(d)) {
    log('Page reader did not find a JD, trying Gemini url_context');
    try { d = await gemini.json('Open and read this job posting: ' + url + '\n\n' + EXTRACT, { tools: [{ url_context: {} }] }); }
    catch (e) { if (e instanceof BusyError) throw e; why = e.message; }
  }
  if (!hasJD(d)) throw new Error(`Couldn’t read the job description from that link${why ? ' (' + why + ')' : ''}. LinkedIn often blocks this: copy the job description text and send it to me instead.`);
  return { jd: d.jd.trim(), title: d.title || '', company: d.company || '', location: d.location || '' };
}

export async function runTailor(p, { chat, gemini, telegram, relay, appUrl, fetchFn = fetch, log = console.log }) {
  const resume = await relay.getResume(chat);
  if (resume.length < MIN_JD) throw new Error('No base resume saved yet. Send /resume followed by your resume text.');
  const extra = await relay.getDetails(chat);
  const job = await getJobDescription(p, { gemini, fetchFn, log });
  log('JD ready');

  const kws = keywords(job.jd), before = total(resume, kws).score;
  const facts = factsText({ resume, extra, have: [], jd: job.jd });
  let fixes = '(not available)';
  try {
    const a = await gemini.json(analysePrompt(facts));
    fixes = (Array.isArray(a.requirements) ? a.requirements : []).filter(q => String(q.status).toLowerCase() !== 'met').map(q => '- ' + q.requirement + ': ' + q.fix).join('\n') || '(none)';
    log('Requirement check done');
  } catch (e) { if (e instanceof BusyError) throw e; log('Requirement check skipped: ' + e.message); }

  const t = await gemini.json(tailorPrompt(facts, fixes));
  if (typeof t.resume !== 'string' || !t.resume.trim()) throw new Error('The AI returned an empty resume. Send the link again.');
  const draft = {
    resume: t.resume.trim(), base: resume, extra, jd: job.jd, url: p.url || '',
    title: job.title, company: job.company || (typeof t.company === 'string' ? t.company.trim() : ''), location: job.location,
    before, after: total(t.resume, kws).score,
    changes: Array.isArray(t.changes) ? t.changes.map(String) : [], gaps: Array.isArray(t.gaps) ? t.gaps.map(String) : [], chat
  };
  const id = await relay.saveDraft(draft);
  log('Draft saved');

  const head = [draft.title, draft.company].filter(Boolean).join(' · ') || 'Your tailored resume';
  await telegram.sendDocument(chat, { data: Buffer.from(draft.resume, 'utf8'), name: fileNameFor(draft.resume, draft.company, 'txt').replace(/\.txt$/, '_draft.txt') },
    `Draft for ${head}. Read every line.\nref: ${id}`);
  await telegram.sendHtml(chat, draftMessage(draft, head, id), { reply_markup: exportKeyboard(id, editLink(appUrl, id, relay.url())) });
  log('Sent to Telegram');
  return { id, draft };
}

export function draftMessage(draft, head, id) {
  const list = (h, a) => a.length ? `\n\n<b>${h}</b>\n` + a.slice(0, 5).map(x => '• ' + esc(x).slice(0, 300)).join('\n') : '';
  let msg = `📄 <b>${esc(head)}</b>${draft.location ? ' (' + esc(draft.location) + ')' : ''}\nATS score: ${draft.before} → <b>${draft.after}</b>`
    + list('What changed', draft.changes) + list('Prepare for these in interviews', draft.gaps)
    + `\n\nRead the draft above. Then pick a PDF or Word template, tap <b>Edit in app</b>, or reply to this message with your corrected full text.`
    + (draft.company ? '' : '\nCompany not found: send <code>/company Name</code> so the file is named correctly.')
    + `\nref: ${id}`;
  if (msg.length > 4000) msg = msg.slice(0, 3900) + `…\nref: ${id}`;
  return msg;
}
