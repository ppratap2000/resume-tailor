/* Export button taps: "pdf:compact:<draft id>" -> start an export run on GitHub Actions. */
import { parseExportButton, FORMATS, exportKeyboard, editLink } from '../../../core/index.js';
import { getDraft } from '../store.js';
import { startJob, dispatch } from '../jobs.js';
import { answer } from '../telegram.js';

export async function onButton(env, q, chat) {
  const b = parseExportButton(q.data);
  if (!b) return answer(env, q);
  const kind = FORMATS[b.format].noun;
  if (!(await getDraft(env, b.id, chat))) return answer(env, q, 'This draft has expired. Send the job link again.', true);
  const key = await startJob(env, chat, 'export', `${b.format}:${b.template}:${b.id}`);
  if (!key) return answer(env, q, `Already making this ${kind}. It will arrive here shortly.`);
  await dispatch(env, 'export', { id: b.id, theme: b.template, format: b.format, chat, key });
  return answer(env, q, `Making your ${kind}… about a minute.`);
}

/* Buttons sent with a draft by the Worker itself (after an edit or /company). */
export const draftKeyboard = (env, id, origin) => exportKeyboard(id, editLink(env.APP_URL, id, origin));
