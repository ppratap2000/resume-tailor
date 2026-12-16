/* Telegram export buttons, shared by the Worker (which receives the taps) and the
   GitHub Actions runner (which sends drafts). Built from the template registry, so a new
   template gets its PDF and Word buttons without touching the bot. */
import { TEMPLATE_IDS, THEMES } from '../templates/index.js';

export const FORMATS = {
  pdf: { button: '📄 PDF', noun: 'PDF', ext: 'pdf' },
  doc: { button: '📝 Word', noun: 'Word file', ext: 'docx' }
};
const ID = /^[a-f0-9]{32}$/;
const BUTTON = new RegExp(`^(${Object.keys(FORMATS).join('|')}):(${TEMPLATE_IDS.join('|')}):([a-f0-9]{32})$`);

/* Inline keyboard for a draft: every format x every template, two per row, plus an optional edit link. */
export function exportKeyboard(id, editUrl) {
  if (!ID.test(id)) throw new Error('bad draft id');
  const rows = [];
  for (const [f, F] of Object.entries(FORMATS)) {
    const btns = TEMPLATE_IDS.map(t => ({ text: `${F.button} ${THEMES[t].label}`, callback_data: `${f}:${t}:${id}` }));
    for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  }
  if (editUrl) rows.push([{ text: '✏️ Edit in app', url: editUrl }]);
  return { inline_keyboard: rows };
}

/* "doc:compact:<id>" -> { format: 'doc', template: 'compact', id }, or null for anything else. */
export function parseExportButton(data) {
  const m = BUTTON.exec(data || '');
  return m ? { format: m[1], template: m[2], id: m[3] } : null;
}

/* Link that opens a Telegram draft in the web app. */
export const editLink = (appUrl, id, relayUrl) => appUrl ? `${appUrl}#draft=${id}&w=${encodeURIComponent(String(relayUrl).replace(/\/$/, ''))}` : '';
