import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { THEMES, TEMPLATE_IDS, getTemplate, buildPdf, buildDocx, exportKeyboard, parseExportButton, editLink, FORMATS } from '../core/index.js';
import { xmlToText, docxText } from '../worker/src/docx-text.js';
import { RESUME } from './helpers/fixtures.js';

const REQUIRED = ['label', 'note', 'head', 'body', 'accent', 'ink', 'muted', 'nameSz', 'nameAlign', 'headSz', 'rule', 'ruleColor', 'bodySz'];

test('registry: every template has the required fields and valid colours', () => {
  assert.deepEqual(TEMPLATE_IDS, ['modern', 'executive', 'minimal', 'compact']);
  for (const [id, T] of Object.entries(THEMES)) {
    for (const f of REQUIRED) assert.ok(T[f] !== undefined, `${id}.${f}`);
    for (const c of ['accent', 'ink', 'muted', 'ruleColor', 'headlineColor']) if (T[c]) assert.match(T[c], /^[0-9A-F]{6}$/i, `${id}.${c}`);
    assert.ok(['bottom', 'both', 'none', 'thick'].includes(T.rule), id);
  }
  assert.equal(getTemplate('nope'), THEMES.modern);
});

for (const id of TEMPLATE_IDS) {
  test(`${id}: PDF definition is text-based, A4, with ligatures off and all the content`, () => {
    const d = buildPdf(RESUME, id), text = JSON.stringify(d.content);
    assert.equal(d.pageSize, 'A4');
    assert.deepEqual(d.defaultStyle.fontFeatures, { liga: false, clig: false }, 'ligatures break ATS text extraction');
    assert.equal(d.info.title, 'Asha Verma - Resume');
    for (const s of ['Finlytics', 'Paycraft', 'Budget Bot', 'cutting report time by 40%', 'Pune University']) assert.ok(text.includes(s), s);
    assert.ok(!/"image"/.test(text), 'no images');
  });

  test(`${id}: Word file is a valid package that reads back to the same resume`, async () => {
    const zip = buildDocx(RESUME, JSZip, id);
    const parts = Object.keys(zip.files).filter(n => !zip.files[n].dir).sort();
    assert.deepEqual(parts, ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/numbering.xml', 'word/styles.xml']);
    const xml = await zip.file('word/document.xml').async('string');
    assert.match(xml, /^<\?xml[\s\S]*<\/w:document>$/);
    // Round trip through the Worker's own .docx reader: what we export, the bot can read back.
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const back = await docxText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    for (const line of ['Asha Verma', 'EXPERIENCE', '- Built a React dashboard used by 12,000 advisors, cutting report time by 40%.', '- Developed REST APIs in Node.js serving 2M requests a day.']) assert.ok(back.includes(line), line);
    assert.equal(xmlToText(xml), back);
  });
}

test('compact: narrow margins, justified text, date-first role lines, blue headline', () => {
  const d = buildPdf(RESUME, 'compact');
  assert.deepEqual(d.pageMargins, [28, 28, 28, 28]);
  const role = d.content.find(c => typeof c.text === 'string' && c.text.startsWith('Jan 2022'));
  assert.equal(role.text, 'Jan 2022 – Present  |  Senior Software Engineer  |  Finlytics');
  assert.ok(d.content.some(c => c.alignment === 'justify'));
  assert.ok(d.content.some(c => c.color === '#0C84C8' && c.text === 'Senior Software Engineer'));
});

test('buttons: one PDF and one Word button per template, and taps parse back', () => {
  const id = 'a'.repeat(32), kb = exportKeyboard(id, editLink('https://app/', id, 'https://relay.dev/'));
  const btns = kb.inline_keyboard.flat().filter(b => b.callback_data);
  assert.equal(btns.length, TEMPLATE_IDS.length * Object.keys(FORMATS).length);
  for (const b of btns) {
    assert.ok(Buffer.byteLength(b.callback_data) <= 64, 'Telegram limit');
    const p = parseExportButton(b.callback_data);
    assert.ok(p && p.id === id && THEMES[p.template] && FORMATS[p.format]);
  }
  assert.deepEqual(kb.inline_keyboard.at(-1), [{ text: '✏️ Edit in app', url: `https://app/#draft=${id}&w=https%3A%2F%2Frelay.dev` }]);
  assert.equal(parseExportButton('pdf:fancy:' + id), null, 'unknown template');
  assert.equal(parseExportButton('pdf:modern:xyz'), null, 'bad id');
  assert.equal(exportKeyboard(id, '').inline_keyboard.flat().some(b => b.url), false);
});
