/* Resume -> pdfmake document definition. Text-based PDF (no images), ligatures off so ATS
   software extracts "workflows", not "workfows". */
import { THEMES } from '../templates/index.js';
import { parseResume } from '../resume/parse.js';
import { linkOf } from '../resume/files.js';

export function buildPdf(text, themeKey){
  const T = THEMES[themeKey] || THEMES.modern, B = parseResume(text), hex = c => '#' + c, MX = T.margin || 40, MY = T.margin || 36, W = 595.28 - 2 * MX, J = T.justify ? 'justify' : undefined, thick = T.rule === 'thick';
  const line = (col, w, m) => ({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: W, y2: 0, lineWidth: w, lineColor: hex(col) }], margin: m });
  const content = []; let ul = null, nm = 'Resume';
  for(const b of B){
    if(b.t !== 'bullet') ul = null;
    if(b.t === 'name'){ nm = b.v; content.push({ text: T.nameCaps ? b.v.toUpperCase() : b.v, fontSize: T.nameSz / 2, bold: true, color: hex(T.accent), alignment: T.nameAlign, characterSpacing: T.nameCaps ? 2 : 0, margin: [0, 0, 0, 3] }); }
    else if(b.t === 'headline') content.push({ text: b.v, fontSize: thick ? 10.5 : 11.5, color: hex(T.headlineColor || T.muted), italics: T.headlineItalic, alignment: T.nameAlign, margin: [0, 0, 0, 3] });
    else if(b.t === 'contact'){
      const parts = []; b.v.forEach((x, i) => { if(i) parts.push({ text: '   |   ', color: '#B8C0CA' }); const u = linkOf(x); parts.push(u ? { text: x, link: u } : { text: x }); });
      content.push({ text: parts, fontSize: 9.5, color: hex(T.muted), alignment: T.nameAlign, margin: [0, 0, 0, T.rule === 'bottom' ? 6 : thick ? 2 : 8] });
      if(T.rule === 'bottom') content.push(line(T.accent, 1.5, [0, 0, 0, 2]));
    }
    else if(b.t === 'head'){
      const top = T.rule === 'none' ? 14 : thick ? 8 : 11;
      if(T.rule === 'both') content.push(line(T.ruleColor, 0.5, [0, top, 0, 3]));
      content.push({ text: b.v, fontSize: T.headSz / 2, bold: T.head !== 'Calibri Light', color: hex(T.accent), characterSpacing: T.headSpacing / 20, alignment: T.rule === 'both' ? 'center' : 'left', margin: [0, T.rule === 'both' ? 0 : top, 0, 3] });
      if(T.rule !== 'none') content.push(line(T.ruleColor, T.rule === 'both' ? 0.5 : thick ? 2.25 : 0.75, [0, thick ? 1 : 0, 0, thick ? 4 : 5]));
    }
    else if(b.t === 'bullet'){ if(!ul){ ul = { ul: [], markerColor: hex(T.accent), margin: [0, 0, 0, 2] }; content.push(ul); } ul.ul.push({ text: b.v, alignment: J, margin: [0, 0, 0, thick ? 1.5 : 2] }); }
    else if(b.t === 'role' && T.roleFirst === 'date') content.push({ text: [b.date, b.title, b.org].filter(Boolean).join('  |  '), bold: true, margin: [0, 6, 0, 2] });
    else if(b.t === 'role') content.push({ columns: [{ width: '*', text: [{ text: b.title, bold: true }].concat(b.org ? [{ text: '  ·  ', color: '#9AA3AE' }, { text: b.org, bold: T.companyAccent, color: hex(T.companyAccent ? T.accent : T.muted) }] : []), fontSize: 11 }, { width: 'auto', text: b.date, fontSize: 9.5, color: hex(T.muted), margin: [0, 1, 0, 0] }], columnGap: 12, margin: [0, 7, 0, 2] });
    else if(b.t === 'skill') content.push({ text: [{ text: b.k + ':  ', bold: true, color: hex(T.accent) }, b.v], margin: [0, 0, 0, 2] });
    else content.push({ text: b.v, alignment: J, margin: [0, 0, 0, 3] });
  }
  return { pageSize: 'A4', pageMargins: [MX, MY, MX, MY], content, defaultStyle: { fontSize: T.bodySz / 2, color: hex(T.ink), lineHeight: T.lineHeight || 1.15, fontFeatures: { liga: false, clig: false } }, info: { title: nm + ' - Resume', author: nm } };
}
