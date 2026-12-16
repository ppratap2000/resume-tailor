/* Live HTML preview of the resume in the chosen template (mirrors the PDF and Word layout). */
import { THEMES, parseResume } from '../core/index.js';

export function previewNode(text, themeKey){
  const T = THEMES[themeKey] || THEMES.modern, B = parseResume(text), hex = c => '#' + c;
  const ff = f => f === 'Georgia' ? 'Georgia, "Times New Roman", serif' : f === 'Calibri Light' ? '"Calibri Light", Calibri, Carlito, "Segoe UI", sans-serif' : 'Calibri, Carlito, "Segoe UI", Arial, sans-serif';
  const pg = document.createElement('div');
  pg.style.cssText = `background:#fff;color:${hex(T.ink)};font-family:${ff(T.body)};font-size:${T.bodySz / 2}pt;line-height:${T.lineHeight ? T.lineHeight + 0.17 : 1.32};padding:${T.margin ? '30px 32px' : '44px 48px'};border-radius:6px;box-shadow:0 2px 18px rgba(0,0,0,.18);max-width:794px;margin:0 auto;text-align:left`;
  const el = (tag, css, txt) => { const e = document.createElement(tag); e.style.cssText = css; if(txt != null) e.textContent = txt; return e; };
  let list = null;
  for(const b of B){
    if(b.t !== 'bullet') list = null;
    if(b.t === 'name') pg.append(el('div', `font-family:${ff(T.head)};font-weight:700;font-size:${T.nameSz / 2}pt;color:${hex(T.accent)};text-align:${T.nameAlign};line-height:1.1;${T.nameCaps ? 'text-transform:uppercase;letter-spacing:2px;' : ''}margin-bottom:3px`, b.v));
    else if(b.t === 'headline') pg.append(el('div', `font-size:${T.rule === 'thick' ? 10.5 : 11.5}pt;color:${hex(T.headlineColor || T.muted)};text-align:${T.nameAlign};${T.headlineItalic ? 'font-style:italic;' : ''}margin-bottom:4px`, b.v));
    else if(b.t === 'contact'){ const d = el('div', `font-size:9.5pt;color:${hex(T.muted)};text-align:${T.nameAlign};padding-bottom:9px;margin-bottom:6px;${T.rule === 'bottom' ? 'border-bottom:1.5px solid ' + hex(T.accent) : ''}`); b.v.forEach((x, i) => { if(i) d.append(el('span', 'color:#B8C0CA;padding:0 8px', '|')); const u = /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(x) ? 'mailto:' + x : /^(https?:\/\/)?(www\.)?(linkedin\.com|github\.com|[\w-]+\.(dev|io|me|com|in|net|org|app)\/?)/i.test(x) && !/\s/.test(x) ? (/^https?:\/\//i.test(x) ? x : 'https://' + x) : null; if(u && /^(https:|mailto:)/.test(u)){ const a = el('a', 'color:inherit;text-decoration:none', x); a.href = u; a.target = '_blank'; a.rel = 'noopener'; d.append(a); } else d.append(el('span', '', x)); }); pg.append(d); }
    else if(b.t === 'head') pg.append(el('div', `font-family:${ff(T.head)};font-weight:${T.head === 'Calibri Light' ? 400 : 700};font-size:${T.headSz / 2}pt;color:${hex(T.accent)};letter-spacing:${T.headSpacing / 20}pt;margin:${T.rule === 'none' ? 18 : T.rule === 'thick' ? 11 : 14}px 0 6px;padding:${T.rule === 'both' ? '3px 0' : '0 0 3px'};${T.rule === 'thick' ? 'border-bottom:3px solid ' + hex(T.ruleColor) + ';' : T.rule === 'bottom' ? 'border-bottom:.75px solid ' + hex(T.ruleColor) + ';' : T.rule === 'both' ? 'border-top:.5px solid ' + hex(T.ruleColor) + ';border-bottom:.5px solid ' + hex(T.ruleColor) + ';text-align:center;' : ''}`, b.v));
    else if(b.t === 'bullet'){ if(!list){ list = el('ul', `margin:0 0 2px;padding-left:17px;color:${hex(T.accent)}`); pg.append(list); } const li = el('li', 'margin-bottom:2px'); li.append(el('span', `color:${hex(T.ink)}`, b.v)); if(T.justify) li.style.textAlign = 'justify'; list.append(li); }
    else if(b.t === 'role' && T.roleFirst === 'date') pg.append(el('div', 'font-weight:700;margin:8px 0 3px', [b.date, b.title, b.org].filter(Boolean).join('  |  ')));
    else if(b.t === 'role'){ const d = el('div', 'display:flex;justify-content:space-between;gap:12px;margin:9px 0 3px;align-items:baseline'); const l = el('div', 'font-size:11pt'); l.append(el('b', `color:${hex(T.ink)}`, b.title)); if(b.org){ l.append(el('span', 'color:#9AA3AE', '  ·  ')); l.append(el('span', `color:${hex(T.companyAccent ? T.accent : T.muted)};font-weight:${T.companyAccent ? 700 : 400}`, b.org)); } d.append(l, el('div', `font-size:9.5pt;color:${hex(T.muted)};white-space:nowrap`, b.date)); pg.append(d); }
    else if(b.t === 'skill'){ const d = el('div', 'margin-bottom:2px'); d.append(el('b', `color:${hex(T.accent)}`, b.k + ':  '), b.v); pg.append(d); }
    else pg.append(el('div', 'margin-bottom:3px' + (T.justify ? ';text-align:justify' : ''), b.v));
  }
  return pg;
}
