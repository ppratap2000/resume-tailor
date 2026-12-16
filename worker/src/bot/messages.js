/* Incoming messages: files, commands, job links, pasted job descriptions and edited drafts. */
import { jobKey } from '../../../core/index.js';
import { MAX_UPLOAD, PASTE_WAIT } from '../config.js';
import { saveDraft, getDraft, lastDraftId } from '../store.js';
import { startJob, dispatch } from '../jobs.js';
import { collect, take, pasteOpen } from '../locks.js';
import { docxText } from '../docx-text.js';
import { say, esc, downloadFile } from '../telegram.js';
import { command, HELP } from './commands.js';
import { draftKeyboard } from './buttons.js';

const BUSY = 'I’m already working on that job. The draft will arrive here in a minute or two.';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function onMessage(env, msg, chat, ctx) {
  let text = (msg.text || msg.caption || '').trim();
  if (msg.document) {
    const file = await readUpload(env, msg.document);
    if (file.error) return say(env, chat, file.error);
    // A Word file sent on its own (no caption, not a reply) is your base resume.
    if (file.isDocx && !text && !msg.reply_to_message) text = '/resume';
    text = (text ? text + '\n' : '') + file.text.trim();
  }
  const cmd = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(text);
  if (cmd) return command(env, chat, cmd[1].toLowerCase(), cmd[2].trim(), ctx);

  const link = /https?:\/\/[^\s<>"]+/.exec(text);
  // A long reply to one of the bot's drafts = the user's edited version of that draft.
  if (msg.reply_to_message && !link && text.length > 300) return saveEdit(env, chat, msg.reply_to_message, text, ctx);
  if (link && !(await pasteOpen(env, chat))) return startTailor(env, chat, { url: link[0] }, jobKey(link[0]), 'Got it. Reading the job page and tailoring your resume: about 1–2 minutes.');

  // Telegram splits a long paste into several messages (4096 characters each): join them into one JD.
  const seq = await collect(env, chat, msg.message_id, text, !link && text.length > 300);
  if (seq) {
    await new Promise(r => setTimeout(r, ctx.pasteWait ?? PASTE_WAIT));
    const whole = await take(env, chat, seq);
    if (whole === null) return; // a later piece arrived; that one finishes the job
    const jd = whole.slice(0, 20000);
    return startTailor(env, chat, { jd }, 'jd:' + jd.replace(/\s+/g, ' '), 'Got the job description. Tailoring your resume: about 1–2 minutes.');
  }
  return say(env, chat, HELP);
}

async function startTailor(env, chat, input, what, ack) {
  const key = await startJob(env, chat, 'tailor', what);
  if (!key) return say(env, chat, BUSY);
  await dispatch(env, 'tailor', { ...input, chat, key });
  return say(env, chat, ack);
}

async function saveEdit(env, chat, replied, text, ctx) {
  const ref = /ref: ([a-f0-9]{32})/.exec((replied.text || '') + ' ' + (replied.caption || ''));
  const baseId = ref ? ref[1] : await lastDraftId(env, chat);
  const base = baseId && await getDraft(env, baseId, chat);
  if (!base) return say(env, chat, 'That draft has expired. Send the job link again.');
  const id = await saveDraft(env, { ...base, resume: text, edited: true });
  return say(env, chat, `Got your edited version. Pick a PDF or Word template.\nref: ${id}`, draftKeyboard(env, id, ctx.origin));
}

/* Word or text upload -> { text, isDocx } or { error } with a message for the user. */
async function readUpload(env, doc) {
  const name = doc.file_name || '';
  const isDocx = /\.docx$/i.test(name) || doc.mime_type === DOCX_MIME;
  const isTxt = /\.txt$/i.test(name) || doc.mime_type === 'text/plain';
  if (!isDocx && !isTxt) return { error: 'I can read Word (.docx) and .txt files. For a PDF, open it in Word and save it as .docx, or paste the text.' };
  if (doc.file_size > MAX_UPLOAD) return { error: 'That file is too big. Send one under 3 MB.' };
  const res = await downloadFile(env, doc.file_id);
  try { return { isDocx, text: isDocx ? await docxText(await res.arrayBuffer()) : await res.text() }; }
  catch (e) { return { error: 'I couldn’t read that Word file (' + esc(e.message) + '). Save it again as .docx, or paste the text.' }; }
}
