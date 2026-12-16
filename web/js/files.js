/* Reading uploaded resumes and saving files (inside Claude through its downloads API). */
import { $, sleep } from './dom.js';
import { inClaude } from './ai.js';

let downloads = null;
export async function initDownloads(){ for(let i = 0; i < 40 && !(window.claude && claude.use); i++) await sleep(250); if(window.claude && claude.use){ try { downloads = await claude.use('downloads'); } catch(e) {} } }

/* .txt, .docx (mammoth) or .pdf (pdf.js) -> plain text */
export async function readResumeFile(f){
  let t = '';
  if(/\.txt$/i.test(f.name)) t = await f.text();
  else if(/\.docx$/i.test(f.name)){ if(!window.mammoth) throw new Error('Word reader did not load'); t = (await mammoth.extractRawText({arrayBuffer: await f.arrayBuffer()})).value; }
  else if(/\.pdf$/i.test(f.name)){
    if(!window.pdfjsLib) throw new Error('PDF reader did not load');
    const pdf = await pdfjsLib.getDocument({data: new Uint8Array(await f.arrayBuffer()), verbosity: 0}).promise;
    for(let i = 1; i <= pdf.numPages; i++){ const c = await (await pdf.getPage(i)).getTextContent(); t += c.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n'; }
  } else throw new Error('use a .pdf, .docx or .txt file');
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function saveFile(name, data, type){
  const blob = data instanceof Blob ? data : new Blob([data], { type }), note = $('dlNote');
  if(downloads){ try { await downloads.save({ filename: name, data: blob }); note.textContent = 'Saved ' + name + '.'; } catch(e) { note.textContent = 'Download cancelled or blocked. Use Copy text.'; } return; }
  if(inClaude){ note.textContent = 'Downloads aren’t available here. Use Copy text.'; return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  note.textContent = 'Saved ' + name + '.';
}
