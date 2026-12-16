/* Web app controller: the four steps (resume, job, check, tailor and export) and their wiring.
   Domain logic comes from core/, shared with the Telegram bot. */
import { keywords, total, has, factsText, analysePrompt, tailorPrompt, EXTRACT, normUrl, readPage, THEMES, parseResume, fileNameFor, buildPdf, buildDocx } from '../core/index.js';
import { $, LS, loader, sleep } from './dom.js';
import { aiLabel, getSample, ai, parseJSON, geminiUrl } from './ai.js';
import { renderLogs, logsCsv } from './logs.js';
import { previewNode } from './preview.js';
import { readResumeFile, saveFile, initDownloads } from './files.js';

/* ---------- state ---------- */
let analysisP = null, lastKey = null, mode = LS.get('mode', 'up'), have = new Set(JSON.parse(LS.get('have', '[]'))), kws = [], step = 1, analysis = null;
const R = $('resume'), J = $('jd'), X = $('extra'), OUT = $('out');
const FORM = ['fName','fRole','fEmail','fPhone','fLi','fLoc','fSkills','fExp','fProj','fEdu','fCert'];
R.value = LS.get('resume', ''); J.value = LS.get('jd', ''); X.value = LS.get('extra', '');
FORM.forEach(id => { $(id).value = LS.get(id, ''); $(id).addEventListener('input', () => LS.set(id, $(id).value)); });
R.addEventListener('input', () => LS.set('resume', R.value));
J.addEventListener('input', () => LS.set('jd', J.value));
X.addEventListener('input', () => LS.set('extra', X.value));
OUT.addEventListener('input', afterScore);

function formResume(){
  const v = id => $(id).value.trim();
  const contact = [v('fEmail'), v('fPhone'), v('fLi'), v('fLoc')].filter(Boolean).join(' | ');
  let s = v('fName') + '\n' + (v('fRole') ? v('fRole') + '\n' : '') + contact + '\n';
  if(v('fSkills')) s += '\nSKILLS\n' + v('fSkills') + '\n';
  if(v('fExp')) s += '\nEXPERIENCE\n' + v('fExp') + '\n';
  if(v('fProj')) s += '\nPROJECTS\n' + v('fProj') + '\n';
  if(v('fEdu')) s += '\nEDUCATION\n' + v('fEdu') + '\n';
  if(v('fCert')) s += '\nCERTIFICATIONS\n' + v('fCert') + '\n';
  return s.trim();
}
const resumeText = () => mode === 'up' ? R.value.trim() : formResume();

function setMode(m){
  mode = m; LS.set('mode', m);
  $('tabUp').setAttribute('aria-selected', m === 'up'); $('tabForm').setAttribute('aria-selected', m === 'form');
  $('paneUp').hidden = m !== 'up'; $('paneForm').hidden = m !== 'form';
}
$('tabUp').onclick = () => setMode('up'); $('tabForm').onclick = () => setMode('form');
setMode(mode);

/* ---------- steps ---------- */
function show(n){
  if(n >= 2 && resumeText().length < 80){ $('e1').textContent = 'Add your resume or fill in your details first.'; n = 1; }
  else $('e1').textContent = '';
  if(n >= 3 && J.value.trim().length < 80){ $('e2').textContent = 'Paste the full job description first.'; n = 2; }
  else if(n >= 3) $('e2').textContent = '';
  if(n === 3){
    const key = J.value + '\u0000' + resumeText() + '\u0000' + X.value;
    if(key !== lastKey){ lastKey = key; kws = keywords(J.value); analysis = null; analysisP = new Promise(res => setTimeout(() => res(analyse(resumeText(), 'reqBox', 'aiNote', true)), 0)); }
    renderScore(resumeText(), '');
    $('extra2').value = X.value;
  }
  step = n;
  [1,2,3,4].forEach(i => { $('s' + i).classList.toggle('on', i === n); $('m' + i).classList.toggle('on', i === n); });
  $('m1').classList.toggle('done', resumeText().length >= 80);
  $('m2').classList.toggle('done', J.value.trim().length >= 80);
  $('m3').classList.toggle('done', kws.length > 0);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if(b) show(+b.dataset.go); });

/* ---------- upload ---------- */
$('file').addEventListener('change', async e => {
  const f = e.target.files[0]; if(!f) return;
  const n = $('fileNote'); loader(n, 'Reading ' + f.name + '…');
  try {
    R.value = await readResumeFile(f); LS.set('resume', R.value);
    n.replaceChildren(); n.textContent = 'Loaded ' + f.name + '. This is what an ATS reads. If it looks jumbled, switch to a single-column layout.';
  } catch(err) { n.replaceChildren(); n.textContent = 'Could not read that file (' + err.message + '). Paste the text instead.'; }
  e.target.value = '';
});
$('trySample').onclick = () => {
  setMode('up');
  R.value = 'Rahul Sharma\nrahul.sharma@email.com | +91 98765 43210 | linkedin.com/in/rahulsharma | Bengaluru\n\nSUMMARY\nFull-stack developer with 5 years of experience building web applications for a government client.\n\nSKILLS\nJavaScript, TypeScript, React, Node.js, Express, MongoDB, PostgreSQL, REST APIs, Git, Docker, LangChain, OpenAI API\n\nEXPERIENCE\nSenior Associate, Publicis Sapient | Jan 2021 – Present\n- Built AI workflows that classify citizen applications and route them to the right department\n- Developed React dashboards used by 2,000+ officers across 12 districts\n- Reduced API response time by 40% by adding Redis caching\n- Mentored 3 junior developers\n\nAssociate, Infosys | Jul 2019 – Dec 2020\n- Built REST APIs in Node.js for an insurance portal\n- Wrote unit tests with Jest, raising coverage from 45% to 80%\n\nEDUCATION\nB.Tech, Computer Science, VTU | 2019';
  X.value = 'Built a RAG chatbot with pgvector and LangGraph in a 2024 hackathon. Comfortable with Python and FastAPI.';
  J.value = 'AI Engineer (Full Stack) – Bengaluru\nWe are looking for an engineer with 4+ years of experience to build LLM-powered products.\nRequirements:\n- Strong experience with Python and TypeScript\n- Build RAG pipelines with vector databases (pgvector, Pinecone)\n- Experience with LangChain or LangGraph and agentic workflows\n- Design evaluation frameworks for LLM outputs\n- Frontend experience with React and Next.js\n- Deploy on AWS using Docker and CI/CD\n- Experience with prompt engineering and observability\nNice to have: Kubernetes, fine-tuning, FastAPI';
  ['resume','extra','jd'].forEach(k => LS.set(k, ({resume:R, extra:X, jd:J})[k].value));
  $('fileNote').textContent = 'Sample data loaded: a made-up profile and JD.';
};

/* ---------- AI settings ---------- */
$('key').value = LS.get('key', ''); $('model').value = LS.get('model', 'gemini-flash-latest');
$('saveKey').onclick = () => { LS.set('key', $('key').value.trim()); LS.set('model', $('model').value.trim() || 'gemini-flash-latest'); aiLabel(); };
$('forget').onclick = () => { $('key').value = ''; LS.set('key', ''); aiLabel(); };

const facts = text => factsText({ resume: text, extra: X.value, have: [...have], jd: J.value });

/* ---------- check ---------- */
function bar(p){ return p >= 75 ? 'var(--green)' : p >= 50 ? 'var(--amber)' : 'var(--red)'; }
function renderScore(r, p){
  const T = total(r, kws), x = X.value, tl = p === 't';
  $(p + 'arc').setAttribute('stroke-dasharray', (T.score / 100 * 515.2).toFixed(1) + ' 516');
  $(p + 'arc').setAttribute('stroke', bar(T.score));
  $(p + 'scoreTxt').textContent = T.score;
  if(!tl){ const pot = x.trim() ? total(r + '\n' + x, kws).score : T.score; $('potential').textContent = pot > T.score ? 'With your additional details added to the resume: about ' + pot + '. Tailoring does this.' : ''; }
  $(p + 'verdict').textContent = T.score >= 75 ? 'Likely to pass ATS filters' : T.score >= 55 ? 'Borderline: tailor before applying' : 'Likely filtered out as it stands';
  $(p + 'verdictNote').textContent = tl ? 'Out of 100. Your original resume scored ' + total(resumeText(), kws).score + '.' : 'Out of 100. Aim for 75+, using only true claims.';
  const rows = $(p + 'rows'); rows.replaceChildren();
  for(const [name, val, w] of T.parts){
    const d = document.createElement('div'); d.className = 'row';
    const l = document.createElement('div'); l.className = 'lab';
    const n = document.createElement('span'); n.textContent = name + ' (' + w + '%)';
    const b = document.createElement('b'); b.textContent = val + '/100';
    l.append(n, b);
    const m = document.createElement('div'); m.className = 'meter'; const i = document.createElement('i'); i.style.width = val + '%'; i.style.background = bar(val); m.append(i);
    d.append(l, m); rows.append(d);
  }
  const L = [], a = T.a;
  const inExtra = T.k.miss.filter(t => has(x, t)), realMiss = T.k.miss.filter(t => !has(x, t));
  if(inExtra.length) L.push(['warn', (tl ? 'In your details but still not on the tailored resume: ' : 'Skills you have but your resume doesn’t show: ') + inExtra.join(', ') + (tl ? '. Add them by editing the text above.' : '. Tailoring will add them.')]);
  if(realMiss.length) L.push([T.k.pct < 50 ? 'bad' : 'warn', 'JD terms missing from your ' + (tl ? 'tailored resume' : 'resume and details') + ': ' + realMiss.slice(0, 12).join(', ') + (tl ? '. These are real gaps: learn them or prepare to explain.' : '. Tick any you genuinely have below, or add them to your details. The rest are skill gaps to learn or explain.')]);
  if(a.missSec.length) L.push(['bad', 'Missing standard headings: ' + a.missSec.join(', ') + '. ATS parsers look for these exact words.']);
  if(!a.bullets) L.push(['bad', 'No bullet points detected. Write achievements as lines starting with "-".']);
  else if(a.nums / a.bullets < 0.5) L.push(['warn', 'Only ' + a.nums + ' of ' + a.bullets + ' bullets have a number. Add users, %, time saved or scale to at least half.']);
  if(!a.email) L.push(['bad', 'No email found. Put it at the top.']);
  if(!a.phone) L.push(['warn', 'No phone number detected. Use the +91 98765 43210 format.']);
  if(!a.li) L.push(['warn', 'No LinkedIn URL. Recruiters check it.']);
  if(a.words < 300) L.push(['warn', 'Only ' + a.words + ' words. That’s thin for your experience.']);
  if(a.words > 1000) L.push(['warn', a.words + ' words. Trim to 1–2 pages.']);
  if(a.odd) L.push(['warn', 'Symbols, tabs or emoji found. These often mean tables or columns, which many parsers scramble.']);
  if(a.fp > 2) L.push(['warn', 'First-person words (I/my) used ' + a.fp + ' times. Start bullets with action verbs instead.']);
  if(!L.length) L.push(['ok', 'No format problems found. Focus on the requirement checks below.']);
  const U = $(p + 'lag'); U.replaceChildren();
  for(const [lv, msg] of L){ const li = document.createElement('li'); const tg = document.createElement('span'); tg.className = 'tag ' + lv; tg.textContent = lv === 'bad' ? 'FIX' : lv === 'warn' ? 'IMPROVE' : 'OK'; const p = document.createElement('span'); p.textContent = msg; li.append(tg, p); U.append(li); }
  const C = $(p + 'chips'); C.replaceChildren();
  T.k.hits.forEach(t => { const s = document.createElement('span'); s.className = 'chip hit'; s.textContent = t; C.append(s); });
  if(tl) T.k.miss.forEach(t => { const s = document.createElement('span'); s.className = 'chip miss'; s.style.cursor = 'default'; s.textContent = t; C.append(s); });
  else T.k.miss.forEach(t => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip miss' + (have.has(t) ? ' have' : ''); b.textContent = t; b.setAttribute('aria-pressed', have.has(t)); b.onclick = () => { have.has(t) ? have.delete(t) : have.add(t); LS.set('have', JSON.stringify([...have])); renderScore(r, p); }; C.append(b); });
  if(!kws.length){ const s = document.createElement('span'); s.className = 'small'; s.textContent = 'No clear keywords found in this JD.'; C.append(s); }
}
$('check').onclick = () => { lastKey = null; show(3); };

async function analyse(text, boxId, noteId, main){
  const box = $(boxId), note = $(noteId); box.replaceChildren(); note.className = 'note';
  const lt = loader(note, 'Checking each requirement against ' + (main ? 'your resume' : 'the tailored resume') + '…');
  for(let i = 0; i < 4; i++){ const k = document.createElement('div'); k.className = 'skel'; k.style.width = (90 - i * 12) + '%'; box.append(k); }
  const p = analysePrompt(facts(text));
  try {
    const d = parseJSON(await ai(p, n => { lt.textContent = n ? 'Analysing… ' + n + ' words written' : 'Analysing…'; }, m => { lt.textContent = m; }, main ? 'Requirement check' : 'Tailored resume check'));
    box.replaceChildren();
    if(main) analysis = d;
    const reqs = Array.isArray(d.requirements) ? d.requirements : [];
    const t = document.createElement('table'); t.className = 'stack';
    t.innerHTML = '<thead><tr><th>Requirement</th><th>Status</th><th>Evidence</th><th>How to fix</th></tr></thead>';
    const tb = document.createElement('tbody');
    for(const q of reqs){
      const tr = document.createElement('tr');
      const st = String(q.status || '').toLowerCase();
      const cells = [q.requirement, null, q.evidence, q.fix];
      ['Requirement','Status','Evidence','How to fix'].forEach((lab, i) => {
        const td = document.createElement('td'); td.dataset.l = lab;
        if(i === 1){ const s = document.createElement('span'); s.className = 'tag ' + (st === 'met' ? 'ok' : st === 'partial' ? 'warn' : 'bad'); s.textContent = st === 'met' ? 'MET' : st === 'partial' ? 'PARTIAL' : 'MISSING'; td.append(s); }
        else td.textContent = String(cells[i] || '');
        tr.append(td);
      });
      tb.append(tr);
    }
    t.append(tb); box.append(t);
    if(Array.isArray(d.top_fixes) && d.top_fixes.length){
      const h = document.createElement('h3'); h.textContent = 'Top 3 fixes for shortlisting';
      const ol = document.createElement('ol'); d.top_fixes.slice(0,3).forEach(f => { const li = document.createElement('li'); li.textContent = String(f); ol.append(li); });
      box.append(h, ol);
    }
    const met = reqs.filter(q => String(q.status).toLowerCase() === 'met').length;
    note.textContent = reqs.length ? `${met} of ${reqs.length} requirements fully met.` : 'No requirements returned.';
  } catch(err) {
    box.replaceChildren();
    note.className = 'note err';
    note.textContent = 'Requirement check unavailable: ' + err.message + '. Your score above still works without AI. ';
    const rb = document.createElement('button'); rb.type = 'button'; rb.textContent = 'Try again'; rb.style.marginTop = '8px'; rb.onclick = () => analyse(text, boxId, noteId, main); note.append(rb);
  }
}

/* ---------- tailor ---------- */
function afterScore(){
  const a = $('after');
  if(!OUT.value.trim() || !kws.length){ a.textContent = ''; return; }
  a.textContent = `ATS score: ${total(OUT.value, kws).score} tailored (was ${total(resumeText(), kws).score}).`;
}
function list(id, items){ const u = $(id); u.replaceChildren(); (items.length ? items : ['None.']).forEach(x => { const li = document.createElement('li'); li.textContent = String(x); u.append(li); }); }
let busy = false;
async function tailor(){
  if(busy) return;
  if(!kws.length) kws = keywords(J.value);
  const st = $('status'); st.className = 'small'; busy = true; $('go').disabled = true; $('go').textContent = 'Tailoring…';
  const lt = loader(st, 'Tailoring your resume to this JD…'); OUT.value = ''; OUT.placeholder = 'Writing your tailored resume…'; $('tRes').hidden = true;
  const fixes = analysis && Array.isArray(analysis.requirements) ? analysis.requirements.filter(q => String(q.status).toLowerCase() !== 'met').map(q => '- ' + q.requirement + ': ' + q.fix).join('\n') : '(not available)';
  const p = tailorPrompt(facts(resumeText()), fixes);
  try {
    const d = parseJSON(await ai(p, n => { lt.textContent = n ? 'Writing… ' + n + ' words so far' : 'Thinking…'; }, m => { lt.textContent = m; }, 'Tailor resume'));
    if(typeof d.resume !== 'string' || !d.resume.trim()) throw new Error('empty resume');
    OUT.value = d.resume.trim();
    setTimeout(() => renderPreview(), 0);
    list('changes', Array.isArray(d.changes) ? d.changes : []);
    list('gaps', Array.isArray(d.gaps) ? d.gaps : []);
    ['copy','dlDoc','dlTxt','tCheck','reviewed'].forEach(id => $(id).disabled = false);
    $('reviewed').checked = false; pdfState();
    if(!$('company').value.trim() && typeof d.company === 'string' && d.company.trim()){ $('company').value = d.company.trim(); LS.set('company', $('company').value); pdfState(); }
    $('m4').classList.add('done');
    st.replaceChildren(); st.textContent = 'Done. Read every line before you use it, then check its ATS score below.';
    afterScore();
  } catch(err) { st.replaceChildren(); st.className = 'small err'; st.textContent = 'Couldn’t tailor: ' + err.message + '.'; }
  finally { busy = false; $('go').disabled = false; $('go').textContent = OUT.value.trim() ? 'Tailor again' : 'Tailor my resume'; OUT.placeholder = 'Your tailored resume appears here. You can edit it.'; }
}
$('go').onclick = tailor;

$('extra2').addEventListener('input', () => { X.value = $('extra2').value; LS.set('extra', X.value); });
$('recheck').onclick = () => { X.value = $('extra2').value; LS.set('extra', X.value); lastKey = null; show(3); $('recheckNote').textContent = 'Score updated. The requirement check is running again.'; };
OUT.addEventListener('input', () => { $('tCheck').disabled = !OUT.value.trim(); });
$('tCheck').onclick = () => {
  if(!OUT.value.trim()) return;
  if(!kws.length) kws = keywords(J.value);
  $('tRes').hidden = false;
  renderScore(OUT.value, 't');
  analyse(OUT.value, 'tReqBox', 'tAiNote', false);
  $('tRes').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

/* ---------- export ---------- */
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(OUT.value); $('dlNote').textContent = 'Copied.'; } catch(e) { OUT.select(); $('dlNote').textContent = 'Copy blocked. The text is selected, so press Ctrl+C.'; } };
let theme = LS.get('theme', 'modern'); if(!THEMES[theme]) theme = 'modern';
function renderTpl(){
  const box = $('tpl'); box.replaceChildren();
  for(const [k, t] of Object.entries(THEMES)){ const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', k === theme); b.textContent = t.label; b.onclick = () => { theme = k; LS.set('theme', k); renderTpl(); renderPreview(); }; box.append(b); }
  $('tplNote').textContent = THEMES[theme].note + ' All templates are single-column and ATS-safe.';
}
function renderPreview(){
  const pv = $('pv');
  if(!OUT.value.trim()) return;
  try { pv.replaceChildren(previewNode(OUT.value, theme)); } catch(e) { pv.textContent = 'Preview unavailable.'; }
}
let pvT; OUT.addEventListener('input', () => { clearTimeout(pvT); pvT = setTimeout(renderPreview, 250); });
renderTpl();
$('dlDoc').onclick = async () => {
  const note = $('dlNote');
  if(!window.JSZip){ note.textContent = 'The Word builder didn’t load. Check your connection and reload.'; return; }
  loader(note, 'Building your .docx…');
  try {
    const blob = await buildDocx(OUT.value, JSZip, theme).generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    note.replaceChildren();
    await saveFile(fileName('docx'), blob, blob.type);
  } catch(e) { note.replaceChildren(); note.textContent = 'Couldn’t build the .docx (' + e.message + '). Use Copy text instead.'; }
};
$('dlTxt').onclick = () => saveFile(fileName('txt'), OUT.value, 'text/plain');

/* ---------- job link → JD ---------- */
const CO = $('company'), URLIN = $('jdUrl'), AUTO = $('autoTailor');
CO.value = LS.get('company', ''); URLIN.value = LS.get('jdUrl', ''); AUTO.checked = LS.get('auto', '1') === '1';
CO.addEventListener('input', () => { LS.set('company', CO.value); pdfState(); });
URLIN.addEventListener('input', () => LS.set('jdUrl', URLIN.value));
AUTO.addEventListener('change', () => LS.set('auto', AUTO.checked ? '1' : '0'));
let fetching = false;
$('fetchJd').onclick = async () => {
  const raw = URLIN.value.trim(), note = $('fetchNote');
  note.className = 'note';
  if(!raw){ note.textContent = 'Paste a job link first.'; return; }
  if(fetching) return;
  fetching = true; $('fetchJd').disabled = true;
  const url = normUrl(raw), lt = loader(note, 'Reading the job page…');
  let d = null, page = null, why = '', aiDown = false;
  try {
    try { page = await readPage(url); } catch(e) { why = e.message; }
    if(page){
      lt.textContent = 'Picking out the JD…';
      try { d = parseJSON(await ai('Below is the text of a web page (' + url + ') that should contain a job posting.\n\nPAGE\n"""\n' + page + '\n"""\n\n' + EXTRACT, null, m => { lt.textContent = m; }, 'Extract JD')); }
      catch(e) { why = e.message; aiDown = true; }
    }
    const ok = x => x && x.found !== false && typeof x.jd === 'string' && x.jd.trim().length >= 80;
    if(!ok(d) && LS.get('key', '')){ lt.textContent = 'Asking Gemini to open the page…'; try { d = await geminiUrl(url); } catch(e) { why = e.message; } }
    note.replaceChildren();
    if(ok(d)){
      J.value = d.jd.trim(); LS.set('jd', J.value);
      CO.value = String(d.company || '').trim(); LS.set('company', CO.value); pdfState();
      note.textContent = 'Fetched: ' + [d.title, d.company, d.location].filter(Boolean).join(' · ') + '. Check the JD below' + (CO.value ? '.' : ' and add the company name.');
      if(AUTO.checked) runAll();
    } else if(page && aiDown){
      J.value = page; LS.set('jd', J.value);
      note.textContent = 'Got the page, but AI couldn’t pick out the JD (' + why + '). The full page text is below: delete anything that isn’t the job description, and add the company name.';
    } else {
      note.className = 'note err';
      note.textContent = 'Couldn’t get the JD from that page' + (why ? ' (' + why + ')' : '') + '. LinkedIn often blocks this: use the bookmarklet below, or paste the JD text.' + (LS.get('key', '') ? '' : ' Adding a free Gemini key also gives a second way to read pages.');
    }
  } finally { fetching = false; $('fetchJd').disabled = false; }
};

/* bookmarklet: grabs the JD from the job page you have open and opens this app with it */
const APP = /github\.io$/i.test(location.hostname) ? location.origin + location.pathname : 'https://ppratap2000.github.io/resume-tailor/';
$('bmk').href = "javascript:(()=>{const q=s=>document.querySelector(s);const d=q('.jobs-description__content')||q('.jobs-description')||q('.show-more-less-html__markup')||q('#job-details')||q('[class*=\"job-description\"]')||q('[class*=\"jobDescription\"]')||document.body;const c=((q('.job-details-jobs-unified-top-card__company-name')||q('.topcard__org-name-link')||q('[class*=\"company-name\"]')||{}).innerText||(location.hostname.includes('linkedin')?'':(q('meta[property=\"og:site_name\"]')||{}).content)||'').trim();window.open(" + JSON.stringify(APP) + "+'#jd='+encodeURIComponent(JSON.stringify({t:d.innerText.slice(0,15000),c:c,u:location.href})))})()";
$('bmk').addEventListener('click', e => { e.preventDefault(); $('fetchNote').className = 'note'; $('fetchNote').textContent = 'Drag that link to your bookmarks bar instead of clicking it here.'; });
function fromHash(){
  const m = location.hash.match(/^#jd=(.+)$/s); if(!m) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch(e) {}
  try {
    const o = JSON.parse(decodeURIComponent(m[1]));
    if(!o || typeof o.t !== 'string' || o.t.trim().length < 80) return false;
    J.value = o.t.replace(/\n{3,}/g, '\n\n').trim(); LS.set('jd', J.value);
    CO.value = String(o.c || '').trim(); LS.set('company', CO.value);
    if(o.u){ URLIN.value = String(o.u); LS.set('jdUrl', URLIN.value); }
    return true;
  } catch(e) { return false; }
}

/* one-click: score → requirement check → tailor */
async function runAll(){
  show(3); if(step !== 3) return;
  if(analysisP) await analysisP;
  show(4); await tailor();
}

/* ---------- PDF export ---------- */
function fileName(ext){ return fileNameFor(OUT.value.trim() ? OUT.value : resumeText(), CO.value, ext); }
function pdfState(){
  const ready = !!OUT.value.trim();
  $('dlPdf').disabled = !(ready && $('reviewed').checked);
  $('pdfName').textContent = ready ? 'Saves as ' + fileName('pdf') + (CO.value.trim() ? '' : ' (add the company name in step 2)') : '';
}
$('reviewed').addEventListener('change', pdfState);
OUT.addEventListener('input', () => { $('reviewed').disabled = !OUT.value.trim(); pdfState(); });
$('dlPdf').onclick = () => {
  const note = $('dlNote');
  if(!OUT.value.trim() || !$('reviewed').checked) return;
  if(!window.pdfMake){ note.textContent = 'The PDF builder didn’t load. Check your connection and reload.'; return; }
  loader(note, 'Building your PDF…');
  try { pdfMake.createPdf(buildPdf(OUT.value, theme)).getBlob(async b => { note.replaceChildren(); await saveFile(fileName('pdf'), b, 'application/pdf'); }); }
  catch(e) { note.replaceChildren(); note.textContent = 'Couldn’t build the PDF (' + e.message + '). Use the Word download instead.'; }
};

let clearArmed = false;
$('logClear').onclick = () => {
  if(!clearArmed){ clearArmed = true; $('logClear').textContent = 'Click again to clear all logs'; setTimeout(() => { clearArmed = false; $('logClear').textContent = 'Clear logs'; }, 4000); return; }
  clearArmed = false; $('logClear').textContent = 'Clear logs'; LS.set('logs', '[]'); renderLogs();
};
$('logCsv').onclick = () => saveFile('Resume Tailor - API logs.csv', logsCsv(), 'text/csv');
renderLogs();
/* ---------- start ---------- */
getSample();
aiLabel();
initDownloads();
/* "Edit in app" from the Telegram bot: #draft=<id>&w=<relay url> */
async function fromDraft(){
  const m = location.hash.match(/^#draft=([a-f0-9]{32})&w=([^&]+)$/);
  try { history.replaceState(null, '', location.pathname + location.search); } catch(e) {}
  const w = m ? decodeURIComponent(m[2]).replace(/\/$/, '') : '';
  if(!m || !/^https:\/\/[^\s/]+$/.test(w)){ show(1); return; }
  show(4);
  const st = $('status'); loader(st, 'Loading your draft from Telegram…');
  try {
    const r = await fetch(w + '/draft/' + m[1]);
    if(!r.ok) throw new Error(r.status === 404 ? 'this draft has expired, send the job link to the bot again' : 'error ' + r.status);
    const d = await r.json();
    if(typeof d.resume !== 'string' || !d.resume.trim()) throw new Error('the draft is empty');
    if(resumeText().length < 80 && d.base){ setMode('up'); R.value = d.base; LS.set('resume', R.value); }
    if(d.extra && !X.value.trim()){ X.value = d.extra; LS.set('extra', X.value); }
    J.value = d.jd || ''; LS.set('jd', J.value);
    CO.value = d.company || ''; LS.set('company', CO.value);
    if(d.url){ URLIN.value = d.url; LS.set('jdUrl', d.url); }
    kws = keywords(J.value); lastKey = null; analysis = null;
    OUT.value = d.resume.trim();
    list('changes', Array.isArray(d.changes) ? d.changes : []);
    list('gaps', Array.isArray(d.gaps) ? d.gaps : []);
    ['copy','dlDoc','dlTxt','tCheck','reviewed'].forEach(id => $(id).disabled = false);
    $('reviewed').checked = false;
    show(4); renderPreview(); afterScore(); pdfState();
    st.replaceChildren(); st.textContent = 'Draft loaded from Telegram. Edit it below, tick the review box, then export.';
  } catch(err) { st.replaceChildren(); st.className = 'small err'; st.textContent = 'Couldn’t load the draft: ' + err.message + '.'; }
}
if(/^#draft=/.test(location.hash)) fromDraft();
else if(fromHash()){
  show(2);
  $('fetchNote').className = 'note'; $('fetchNote').textContent = 'JD received from the bookmarklet. Check it below' + (CO.value ? '.' : ' and add the company name.');
  if(AUTO.checked && resumeText().length >= 80) runAll();
} else show(1);
