/* Slash commands: /resume, /details, /myresume, /company, /help. */
import { getProfileField, setProfileField, getDraft, putDraft, lastDraftId } from '../store.js';
import { say, esc } from '../telegram.js';
import { draftKeyboard } from './buttons.js';

export const HELP = [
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

const COMMANDS = {
  async resume(env, chat, arg) {
    if (arg.length < 200) return say(env, chat, 'Send me your resume as a Word (.docx) file, or <code>/resume</code> followed by your full resume text.');
    await setProfileField(env, chat, 'resume', arg);
    const first = arg.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2).join(' · ');
    return say(env, chat, `Saved your base resume (${arg.split(/\s+/).length} words), starting with: <b>${esc(first.slice(0, 120))}</b>\n\nSend /myresume to check how I read it. Now send me a job link.`);
  },
  async details(env, chat, arg) {
    await setProfileField(env, chat, 'details', arg);
    return say(env, chat, arg ? 'Saved your additional details.' : 'Cleared your additional details.');
  },
  async myresume(env, chat) {
    const r = await getProfileField(env, chat, 'resume');
    return say(env, chat, r ? '<pre>' + esc(r.slice(0, 3800)) + '</pre>' : 'No resume saved yet. Send <code>/resume</code> followed by your resume text.');
  },
  async company(env, chat, arg, ctx) {
    const id = await lastDraftId(env, chat), d = id && await getDraft(env, id, chat);
    if (!d) return say(env, chat, 'No recent draft. Send a job link first.');
    if (!arg) return say(env, chat, 'Send <code>/company Name</code>, for example <code>/company Google</code>.');
    d.company = arg.slice(0, 80);
    await putDraft(env, id, d);
    return say(env, chat, `Company set to <b>${esc(d.company)}</b> for the latest draft. Pick a PDF or Word template.\nref: ${id}`, draftKeyboard(env, id, ctx.origin));
  }
};

export function command(env, chat, name, arg, ctx) {
  const fn = COMMANDS[name];
  return fn ? fn(env, chat, arg, ctx) : say(env, chat, HELP);
}
