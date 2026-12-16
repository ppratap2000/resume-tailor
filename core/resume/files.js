/* File names (Name_Company.pdf) and which contact items become links. */
import { parseResume } from './parse.js';

export const clean = s => String(s || '').normalize('NFKD').replace(/[^A-Za-z0-9 ]/g, '').trim().replace(/\s+/g, '_').slice(0, 40);
export function fileNameFor(text, company, ext){
  const nm = (parseResume(text).find(b => b.t === 'name') || {}).v || (String(text).split('\n').find(l => l.trim()) || '');
  return (clean(nm) || 'Resume') + '_' + (clean(company) || 'Company') + '.' + ext;
}
export const linkOf = x => /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(x) ? 'mailto:' + x : /^(https?:\/\/)?(www\.)?(linkedin\.com|github\.com|[\w-]+\.(dev|io|me|com|in|net|org|app)\/?)/i.test(x) && !/\s/.test(x) ? (/^https?:\/\//i.test(x) ? x : 'https://' + x) : null;
