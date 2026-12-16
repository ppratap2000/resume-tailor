/* Resume Tailor core: scoring, prompts, resume parsing and PDF layout.
   Shared by the web app (index.html, as window.RT) and the Telegram automation (automation/run.mjs, via require). */
(function(root, factory){ const api = factory(); if(typeof module === 'object' && module.exports) module.exports = api; else root.RT = api; })(typeof self !== 'undefined' ? self : this, function(){
'use strict';

/* ---------- keyword engine and ATS score ---------- */
const DICT = ['python','typescript','javascript','java','golang','c#','.net','react','next.js','angular','vue','node.js','express','nestjs','fastapi','django','flask','spring boot','graphql','rest apis','microservices','postgresql','mysql','mongodb','redis','kafka','rabbitmq','elasticsearch','aws','azure','gcp','docker','kubernetes','terraform','ci/cd','github actions','jenkins','linux','git','jest','cypress','playwright','unit testing','html','css','tailwind','redux','llm','generative ai','rag','vector database','pgvector','pinecone','faiss','chroma','embeddings','langchain','langgraph','llamaindex','openai api','prompt engineering','fine-tuning','agents','agentic workflows','evals','observability','langfuse','mlops','nlp','machine learning','deep learning','pytorch','tensorflow','hugging face','semantic search','system design','scalability','security','oauth','jwt','agile','scrum','mentoring','stakeholder management','data structures','sql','nosql','serverless','websockets','figma','power bi','tableau','excel','salesforce','sap','jira'];
const SYN = {'javascript':['js'],'typescript':['ts'],'node.js':['node','nodejs'],'react':['react.js','reactjs'],'next.js':['nextjs'],'kubernetes':['k8s'],'ci/cd':['cicd','continuous integration'],'llm':['llms','large language model','large language models'],'generative ai':['genai','gen ai'],'rag':['retrieval augmented generation','retrieval-augmented generation'],'rest apis':['rest api','restful'],'postgresql':['postgres'],'vector database':['vector databases','vector db','vector store'],'agents':['ai agents'],'agentic workflows':['agentic workflow','ai workflows','agentic'],'evals':['llm evaluation','evaluation framework','evaluation frameworks'],'fine-tuning':['fine tuning','finetuning'],'openai api':['openai','gpt-4'],'aws':['amazon web services'],'gcp':['google cloud'],'unit testing':['unit tests'],'machine learning':['ml'],'mentoring':['mentored','mentor']};
const STOP = new Set('the a an and or of to in for with on at by from as is are be will we you your our their this that these those have has had it its using use used work working experience years year strong ability skills skill team teams build building plus nice looking role including such other into across within about must should can able etc good excellent knowledge understanding requirements responsibilities preferred required minimum least new more who what where when how all any both each per like well also join company candidate opportunity engineer engineers developer developers hiring looking'.split(' '));
const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rxC = {};
const rx = t => rxC[t] || (rxC[t] = new RegExp('(^|[^a-z0-9+#])(' + [t].concat(SYN[t] || []).map(escRx).join('|') + ')(?=$|[^a-z0-9+#])', 'i'));
const has = (text, t) => rx(t).test(text);
function keywords(jd){
  const low = jd.toLowerCase(), out = [];
  for(const t of DICT) if(has(low, t)) out.push({t, w:2});
  const words = low.replace(/[^a-z0-9+#./\s-]/g,' ').split(/\s+/).map(w => w.replace(/^[.\-/]+|[.\-/]+$/g,'')).filter(w => w.length > 3 && !STOP.has(w) && !/^\d/.test(w));
  const c = {};
  words.forEach((w,i) => { c[w] = (c[w]||0) + 1; const n = words[i+1]; if(n) c[w+' '+n] = (c[w+' '+n]||0) + 1; });
  Object.entries(c).filter(([w,n]) => n >= 2 && !out.some(k => k.t === w || (SYN[k.t]||[]).includes(w)) && !DICT.some(d => w.includes(d))).sort((a,b) => b[1]-a[1]).slice(0,10).forEach(([t]) => out.push({t, w:1}));
  return out;
}
function kwScore(text, kws){
  let g = 0, tot = 0; const hits = [], miss = [];
  for(const k of kws){ tot += k.w; if(has(text, k.t)){ g += k.w; hits.push(k.t); } else miss.push(k.t); }
  return { pct: tot ? Math.round(g / tot * 100) : 0, hits, miss };
}
function audit(t){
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
function total(resume, kws){
  const k = kwScore(resume, kws), a = audit(resume);
  const fmt = Math.round(((4 - a.missSec.length) / 4) * 100 - (a.odd ? 15 : 0) - (a.fp > 2 ? 10 : 0));
  const imp = a.bullets ? Math.min(100, Math.round(a.nums / a.bullets / 0.6 * 100)) : 0;
  const basics = Math.round(((a.email?1:0) + (a.phone?1:0) + (a.li?1:0) + (a.words >= 300 && a.words <= 1000 ? 1 : 0)) / 4 * 100);
  const parts = [['Keyword match with JD', k.pct, 50], ['Sections and format', Math.max(0, fmt), 20], ['Impact: bullets with numbers', imp, 15], ['Contact and length', basics, 15]];
  const score = Math.round(parts.reduce((s, p) => s + p[1] * p[2] / 100, 0));
  return { score, parts, k, a };
}

/* ---------- prompts ---------- */
const factsText = ({ resume, extra, have, jd }) => `RESUME (what the ATS sees)
"""
${resume}
"""

ADDITIONAL TRUE DETAILS FROM THE CANDIDATE (not on the resume yet)
"""
${String(extra || '').trim() || '(none)'}
"""

SKILLS THE CANDIDATE CONFIRMED THEY HAVE: ${(have || []).join(', ') || '(none)'}

JOB DESCRIPTION
"""
${String(jd || '').trim()}
"""`;
const analysePrompt = facts => `You are a senior technical recruiter in India screening a resume for this job. Be strict and honest.\n\n${facts}\n\nList the job's key requirements (max 10). For each, judge the resume only: "met", "partial" or "missing". Give short evidence from the resume, and a concrete fix (what to add or rephrase if it is true, or what to learn). Return ONLY JSON:\n{"requirements":[{"requirement":"","status":"met|partial|missing","evidence":"","fix":""}],"top_fixes":["the 3 changes that would most improve shortlisting odds"]}`;
const tailorPrompt = (facts, fixes) => `You are an expert resume writer for tech roles in India. Write a tailored, ATS-friendly resume for this job so the candidate gets shortlisted, using ONLY true information.\n\n${facts}\n\nGAP NOTES FROM SCREENING\n${fixes}\n\nSTRICT RULES\n1. Never invent anything. Use only facts from the RESUME, the ADDITIONAL DETAILS and the CONFIRMED SKILLS. Keep every company, title, date, degree and number exactly as written. No made-up metrics.\n2. Where the candidate's real experience matches a JD requirement, describe it with the JD's exact wording.\n3. SUMMARY: rewrite it for THIS role in 2–3 lines. Start with the candidate's current designation and total years of experience exactly as they appear in the resume: never change the designation, never change the number of years, and never use the JD's job title as the candidate's title. Then cover the strengths, domains and achievements most relevant to this JD, using the JD's keywords only where the candidate's experience truly backs them.\n4. SKILLS: grouped lines (e.g. Languages, Frontend, Backend, AI/LLM, Cloud/DevOps, Databases), with JD-relevant skills first.\n5. EXPERIENCE: reverse chronological. Most relevant bullets first in each role. Each bullet starts with "- " and a past-tense action verb, and keeps any numbers. Fold relevant additional details into the right role or PROJECTS.\n6. Format: plain single-column text. Line 1: name. Line 2: the candidate's current designation exactly as written in the resume (never the JD's job title); omit this line if the resume states none. Line 3: contact details separated by \" | \". Each job line exactly as \"Title, Company | Start – End\", projects as \"Project name | Year\", education as \"Degree, Institution | Year\". In SKILLS, each line as \"Group: skill, skill\". Headings in capitals on their own line, only from SUMMARY, SKILLS, EXPERIENCE, PROJECTS, EDUCATION, CERTIFICATIONS (only those with content). No tables, columns, emojis or symbols.\n7. Keep it to 1–2 pages (about 450–850 words).\n\nReturn ONLY JSON: {"resume":"full resume text with \\n line breaks","company":"the hiring company's name from the JD, or empty if not stated","changes":["each meaningful change"],"gaps":["JD requirements still not honestly covered, each with a one-line interview tip"]}`;
const EXTRACT = 'Extract the job posting. Return ONLY JSON: {"found":true,"title":"","company":"the hiring company","location":"","jd":"the full job description: about the role, responsibilities, requirements and nice-to-haves, copied verbatim as plain text with \\n line breaks"}. Leave out navigation, ads, similar jobs and sign-in text. If there is no job posting (for example a login page), return {"found":false}.';

/* ---------- job pages ---------- */
function normUrl(u){
  u = u.trim(); if(!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if(/linkedin\.com/i.test(u)){ const m = u.match(/currentJobId=(\d+)/) || u.match(/\/jobs\/view\/(?:[^\/?#]*-)?(\d{6,})/); if(m) return 'https://www.linkedin.com/jobs/view/' + m[1]; }
  return u;
}
async function readPage(url){
  const r = await fetch('https://r.jina.ai/' + url, { headers: { Accept: 'text/plain' } });
  if(!r.ok) throw new Error('page reader returned ' + r.status);
  const t = (await r.text()).slice(0, 30000), n = t.split(/\s+/).length;
  if(n < 120 || (n < 400 && /authwall|sign in to view|join linkedin|join now to see/i.test(t))) throw new Error('the page is blocked or empty');
  return t;
}

/* ---------- resume parsing, templates and PDF ---------- */
const THEMES = {
  modern: { label: 'Modern', note: 'Navy accent, clean sans-serif. Best all-rounder for tech roles.', head: 'Calibri', body: 'Calibri', accent: '1F3A5F', ink: '1E2229', muted: '5F6B7A', nameSz: 52, nameAlign: 'left', nameCaps: false, headSz: 21, headSpacing: 30, rule: 'bottom', ruleColor: '1F3A5F', bodySz: 21, companyAccent: true, headlineItalic: false },
  executive: { label: 'Executive', note: 'Serif headings, centred name, deep green. Polished and senior.', head: 'Georgia', body: 'Calibri', accent: '1D4D3F', ink: '1E2229', muted: '5F6B7A', nameSz: 50, nameAlign: 'center', nameCaps: false, headSz: 21, headSpacing: 40, rule: 'both', ruleColor: '9AA5A0', bodySz: 21, companyAccent: false, headlineItalic: true },
  minimal: { label: 'Minimal', note: 'Black and grey, generous spacing. Quiet and sharp.', head: 'Calibri Light', body: 'Calibri', accent: '111111', ink: '1E2229', muted: '6B7280', nameSz: 56, nameAlign: 'left', nameCaps: true, headSz: 19, headSpacing: 60, rule: 'none', ruleColor: 'CCCCCC', bodySz: 21, companyAccent: false, headlineItalic: false },
  /* Compact: narrow margins, 9.5 pt justified body, thick black section rules, blue headline, date-first role lines. */
  compact: { label: 'Compact', note: 'Black text, blue headline, bold underlined sections, narrow margins. Fits the most on one page.', head: 'Calibri', body: 'Calibri', accent: '000000', ink: '000000', muted: '333333', headlineColor: '0C84C8', nameSz: 46, nameAlign: 'left', nameCaps: true, headSz: 23, headSpacing: 0, rule: 'thick', ruleColor: '000000', bodySz: 19, companyAccent: false, headlineItalic: false, justify: true, roleFirst: 'date', margin: 28, lineHeight: 1.1 }
};
const HEADS = /^(SUMMARY|PROFILE|PROFESSIONAL SUMMARY|SKILLS|TECHNICAL SKILLS|CORE SKILLS|EXPERIENCE|WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|PROJECTS|KEY PROJECTS|EDUCATION|CERTIFICATIONS|ACHIEVEMENTS|AWARDS|PUBLICATIONS|LANGUAGES)$/;
const isContact = l => /@|\+?\d[\d\s-]{8,}|linkedin|github|\|/i.test(l);
function parseResume(text){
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
const clean = s => String(s || '').normalize('NFKD').replace(/[^A-Za-z0-9 ]/g, '').trim().replace(/\s+/g, '_').slice(0, 40);
function fileNameFor(text, company, ext){
  const nm = (parseResume(text).find(b => b.t === 'name') || {}).v || (String(text).split('\n').find(l => l.trim()) || '');
  return (clean(nm) || 'Resume') + '_' + (clean(company) || 'Company') + '.' + ext;
}
const linkOf = x => /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(x) ? 'mailto:' + x : /^(https?:\/\/)?(www\.)?(linkedin\.com|github\.com|[\w-]+\.(dev|io|me|com|in|net|org|app)\/?)/i.test(x) && !/\s/.test(x) ? (/^https?:\/\//i.test(x) ? x : 'https://' + x) : null;
function buildPdf(text, themeKey){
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

/* Word (.docx) export, shared by the web app and the bot. JSZip is passed in (browser global or Node module). */
function buildDocx(text, JSZip, themeKey){
  const T = THEMES[themeKey] || THEMES.modern, B = parseResume(text);
  const X = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const font = f => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`;
  const run = (t, o = {}) => `<w:r><w:rPr>${o.f ? font(o.f) : ''}${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.caps ? '<w:caps/>' : ''}${o.sp ? `<w:spacing w:val="${o.sp}"/>` : ''}${o.c ? `<w:color w:val="${o.c}"/>` : ''}${o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  const p = (runs, pPr = '') => `<w:p><w:pPr>${pPr}</w:pPr>${runs}</w:p>`;
  const W = 11906, M = T.margin ? T.margin * 20 : 1000, MV = T.margin ? T.margin * 20 : 900, RT = W - 2 * M, jc = `<w:jc w:val="${T.nameAlign}"/>`, thick = T.rule === 'thick', J = T.justify ? '<w:jc w:val="both"/>' : '';
  const rule = (pos, col, sz) => `<w:${pos} w:val="single" w:sz="${sz}" w:space="3" w:color="${col}"/>`;
  const body = [], links = [];
  const linkRun = (x, o) => { const u = linkOf(x); if(!u) return run(x, o); links.push(u); return `<w:hyperlink r:id="rIdL${links.length}" w:history="1">${run(x, o)}</w:hyperlink>`; };
  for(const b of B){
    if(b.t === 'name') body.push(p(run(b.v, {f:T.head, b:1, sz:T.nameSz, c:T.accent, caps:T.nameCaps, sp:T.nameCaps ? 40 : 0}), `<w:pStyle w:val="Title"/>${jc}<w:spacing w:after="40"/>`));
    else if(b.t === 'headline') body.push(p(run(b.v, {sz:thick ? 21 : 23, c:T.headlineColor || T.muted, i:T.headlineItalic}), `${jc}<w:spacing w:after="60"/>`));
    else if(b.t === 'contact') body.push(p(b.v.map((x, i) => (i ? run('   |   ', {sz:19, c:'B8C0CA'}) : '') + linkRun(x, {sz:19, c:T.muted})).join(''), `${jc}<w:spacing w:after="${thick ? 60 : 160}"/>` + (T.rule === 'bottom' ? `<w:pBdr>${rule('bottom', T.accent, 12)}</w:pBdr>` : '')));
    else if(b.t === 'head') body.push(p(run(b.v, {f:T.head, b:T.head !== 'Calibri Light', sz:T.headSz, c:T.accent, sp:T.headSpacing}), `<w:pStyle w:val="Heading1"/>` + (thick ? `<w:pBdr>${rule('bottom', T.ruleColor, 18)}</w:pBdr><w:spacing w:before="160" w:after="80"/>` : T.rule === 'bottom' ? `<w:pBdr>${rule('bottom', T.ruleColor, 6)}</w:pBdr>` : T.rule === 'both' ? `<w:pBdr>${rule('top', T.ruleColor, 4)}${rule('bottom', T.ruleColor, 4)}</w:pBdr><w:jc w:val="center"/>` : '')));
    else if(b.t === 'bullet') body.push(p(run(b.v), '<w:pStyle w:val="ListBullet"/>' + J));
    else if(b.t === 'role' && T.roleFirst === 'date') body.push(p(run([b.date, b.title, b.org].filter(Boolean).join('  |  '), {b:1}), '<w:keepNext/><w:spacing w:before="120" w:after="40"/>'));
    else if(b.t === 'role') body.push(p(run(b.title, {b:1, c:T.ink, sz:22}) + (b.org ? run('  ·  ', {c:'9AA3AE', sz:22}) + run(b.org, {b:T.companyAccent, c:T.companyAccent ? T.accent : T.muted, sz:22}) : '') + '<w:r><w:tab/></w:r>' + run(b.date, {c:T.muted, sz:19}), `<w:tabs><w:tab w:val="right" w:pos="${RT}"/></w:tabs><w:keepNext/><w:spacing w:before="160" w:after="50"/>`));
    else if(b.t === 'skill') body.push(p(run(b.k + ':  ', {b:1, c:T.accent}) + run(b.v), '<w:spacing w:after="50"/>'));
    else body.push(p(run(b.v), J));
  }
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="${W}" w:h="16838"/><w:pgMar w:top="${MV}" w:right="${M}" w:bottom="${MV}" w:left="${M}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>${font(T.body)}<w:sz w:val="${T.bodySz}"/><w:szCs w:val="${T.bodySz}"/><w:color w:val="${T.ink}"/><w:lang w:val="en-IN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="${thick ? 40 : 60}" w:line="${Math.round(240 * (T.lineHeight || 1.1))}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${T.rule === 'none' ? 300 : 240}" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="45"/><w:ind w:left="340" w:hanging="230"/></w:pPr></w:style></w:styles>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="340" w:hanging="230"/></w:pPr><w:rPr>${font('Calibri')}<w:color w:val="${T.accent}"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const drels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${links.map((u, i) => `<Relationship Id="rIdL${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${X(u)}" TargetMode="External"/>`).join('')}</Relationships>`;
  const nm = (B.find(b => b.t === 'name') || {v:'Resume'}).v;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${X(nm)} - Resume</dc:title><dc:creator>${X(nm)}</dc:creator></cp:coreProperties>`;
  const z = new JSZip();
  z.file('[Content_Types].xml', ct); z.file('_rels/.rels', rels); z.file('docProps/core.xml', core);
  z.file('word/document.xml', doc); z.file('word/styles.xml', styles); z.file('word/numbering.xml', numbering); z.file('word/_rels/document.xml.rels', drels);
  return z;
}

return { DICT, SYN, keywords, kwScore, audit, total, has, factsText, analysePrompt, tailorPrompt, EXTRACT, normUrl, readPage, THEMES, parseResume, clean, fileNameFor, linkOf, buildPdf, buildDocx };
});
