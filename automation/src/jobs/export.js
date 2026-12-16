/* Export job: draft id + template + format -> Name_Company.pdf or .docx -> Telegram. */
import { THEMES, DEFAULT_TEMPLATE, FORMATS, total, keywords } from '../../../core/index.js';
import { renderResume, exportFileName } from '../render.js';

export async function runExport(p, { chat, telegram, relay, log = console.log }) {
  if (!/^[a-f0-9]{32}$/.test(p.id || '')) throw new Error('Unknown draft.');
  const d = await relay.getDraft(p.id);
  if (!d) throw new Error('That draft has expired. Send the job link again.');
  const template = THEMES[p.theme] ? p.theme : DEFAULT_TEMPLATE;
  const format = FORMATS[p.format] ? p.format : 'pdf';
  const data = await renderResume(d.resume, template, format);
  const name = exportFileName(d.resume, d.company, format);
  const score = d.jd ? total(d.resume, keywords(d.jd)).score : '–';
  await telegram.sendDocument(chat, { data, name }, `${THEMES[template].label} template${format === 'doc' ? ' · Word' : ''} · ATS score ${score}.`);
  log(format === 'doc' ? 'Word file sent' : 'PDF sent');
  return { name, bytes: data.length };
}
