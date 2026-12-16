/* ATS-style score (0-100): keyword match, sections and format, impact, contact and length.
   A transparent heuristic, not a vendor's ATS. */
import { has } from './keywords.js';

export function kwScore(text, kws){
  let g = 0, tot = 0; const hits = [], miss = [];
  for(const k of kws){ tot += k.w; if(has(text, k.t)){ g += k.w; hits.push(k.t); } else miss.push(k.t); }
  return { pct: tot ? Math.round(g / tot * 100) : 0, hits, miss };
}
export function audit(t){
  const lines = t.split('\n').map(l => l.trim()).filter(Boolean);
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.test(t), phone = /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(t), li = /linkedin\.com\//i.test(t);
  const secs = [['SUMMARY|PROFILE|OBJECTIVE','Summary'],['EXPERIENCE|EMPLOYMENT|WORK HISTORY','Experience'],['SKILLS','Skills'],['EDUCATION','Education']];
  const missSec = secs.filter(([p]) => !new RegExp('(^|\\n)\\s*(' + p + ')', 'i').test(t)).map(s => s[1]);
  const words = t.split(/\s+/).filter(Boolean).length;
  const bullets = lines.filter(l => /^[-•*▪◦●]/.test(l)), nums = bullets.filter(l => /\d/.test(l)).length;
  const odd = t.match(/[★☆➤►✓✔❖♦■◆→]|\t{2,}|[\u{1F300}-\u{1FAFF}]/gu);
  const fp = (t.match(/(^|[\s(])(I|my|me)\b/g) || []).length;
  return { email, phone, li, missSec, words, bullets: bullets.length, nums, odd, fp };
}
export function total(resume, kws){
  const k = kwScore(resume, kws), a = audit(resume);
  const fmt = Math.round(((4 - a.missSec.length) / 4) * 100 - (a.odd ? 15 : 0) - (a.fp > 2 ? 10 : 0));
  const imp = a.bullets ? Math.min(100, Math.round(a.nums / a.bullets / 0.6 * 100)) : 0;
  const basics = Math.round(((a.email?1:0) + (a.phone?1:0) + (a.li?1:0) + (a.words >= 300 && a.words <= 1000 ? 1 : 0)) / 4 * 100);
  const parts = [['Keyword match with JD', k.pct, 50], ['Sections and format', Math.max(0, fmt), 20], ['Impact: bullets with numbers', imp, 15], ['Contact and length', basics, 15]];
  const score = Math.round(parts.reduce((s, p) => s + p[1] * p[2] / 100, 0));
  return { score, parts, k, a };
}
