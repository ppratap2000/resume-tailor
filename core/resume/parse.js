/* Plain-text resume -> typed blocks (name, headline, contact, head, role, skill, bullet, text).
   Every renderer (PDF, Word, web preview) draws from these blocks, so they all agree. */

export const HEADS = /^(SUMMARY|PROFILE|PROFESSIONAL SUMMARY|SKILLS|TECHNICAL SKILLS|CORE SKILLS|EXPERIENCE|WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|PROJECTS|KEY PROJECTS|EDUCATION|CERTIFICATIONS|ACHIEVEMENTS|AWARDS|PUBLICATIONS|LANGUAGES)$/;
const isContact = l => /@|\+?\d[\d\s-]{8,}|linkedin|github|\|/i.test(l);
export function parseResume(text){
  const lines = text.replace(/\r/g, '').split('\n').map(l => l.trim());
  const out = []; let sec = '', n = 0;
  for(const l of lines){
    if(!l) continue;
    const up = l.replace(/:$/, '').toUpperCase();
    const isHead = HEADS.test(up) && l.length < 40 && l === l.toUpperCase();
    if(n === 0 && !isHead){ out.push({t:'name', v:l}); n++; continue; }
    if(n <= 2 && !sec && !isHead){
      if(isContact(l)) out.push({t:'contact', v:l.split(/\s*\|\s*|\s+•\s+/).filter(Boolean)});
      else out.push({t:'headline', v:l});
      n++; continue;
    }
    n++;
    if(isHead){ sec = up; out.push({t:'head', v:up}); continue; }
    if(/^[-•*▪●]\s*/.test(l)){ out.push({t:'bullet', v:l.replace(/^[-•*▪●]\s*/, '')}); continue; }
    const k = l.lastIndexOf(' | ');
    if(/EXPERIENCE|PROJECTS|EDUCATION|CERTIFICATIONS/.test(sec) && k > 0 && /(19|20)\d\d|present|current/i.test(l.slice(k + 3))){
      const left = l.slice(0, k), c = left.indexOf(', ');
      out.push({t:'role', title: c > 0 && /EXPERIENCE/.test(sec) ? left.slice(0, c) : left, org: c > 0 && /EXPERIENCE/.test(sec) ? left.slice(c + 2) : '', date: l.slice(k + 3)});
      continue;
    }
    const c = l.indexOf(':');
    if(/SKILLS/.test(sec) && c > 0 && c < 32){ out.push({t:'skill', k:l.slice(0, c), v:l.slice(c + 1).trim()}); continue; }
    out.push({t:'text', v:l});
  }
  return out;
}
