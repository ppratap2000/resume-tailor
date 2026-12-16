/* AI provider for the web app: Claude when the app runs inside Claude (no key needed),
   otherwise Gemini with the user's own key. Every call is logged locally (see logs.js). */
import { EXTRACT } from '../core/index.js';
import { $, LS, sleep } from './dom.js';
import { addLog } from './logs.js';

let sample = null;
export let inClaude = false;
let samplePromise = null;
export function aiLabel(){
  const st = $('aiState'), key = LS.get('key', '');
  if(sample){ st.textContent = 'AI: Claude (built in)'; $('keyArea').hidden = true; }
  else if(inClaude && !key){ $('keyArea').hidden = false; st.textContent = samplePromise ? 'AI: connecting to Claude…' : 'AI: not available in this view'; $('keyHelp').textContent = samplePromise ? 'Connecting to Claude…' : 'Claude AI only works when this app is opened inside Claude: in the chat’s side panel or from your Artifacts list. A separate browser tab or downloaded copy can’t use it. Open it there, or add a free Gemini key below.'; }
  else {
    $('keyArea').hidden = false; st.textContent = key ? 'AI: Gemini (your key)' : (samplePromise ? 'AI: connecting…' : 'AI: add a free Gemini key');
    const kh = $('keyHelp'); kh.replaceChildren();
    if(!key && !samplePromise){ kh.append('This is the standalone copy, so Claude AI isn’t available here. For AI with no key, open the app in Claude: '); const a = document.createElement('a'); a.href = 'https://claude.ai/artifact/XwCEcED4N3APmqYpmSq69h'; a.textContent = 'open Resume Tailor in Claude'; kh.append(a, '.'); }
  }
}
export function getSample(){
  if(sample) return Promise.resolve(sample);
  if(!samplePromise) samplePromise = (async () => {
    for(let i = 0; i < 40 && !(window.claude && claude.use); i++) await sleep(250);
    if(!(window.claude && claude.use)) return null;
    inClaude = true;
    try { sample = await claude.use('sample'); } catch(e) { sample = null; }
    aiLabel();
    return sample;
  })().finally(() => { if(!sample) samplePromise = null; });
  return samplePromise;
}
async function aiRaw(prompt, onWords, onState, meta){
  if(!sample && !LS.get('key', '')){ onState && onState('Connecting to Claude…'); await getSample(); }
  if(sample){
    meta.p = 'Claude'; meta.m = 'Claude (default tier)'; meta.sent = true;
    try {
      const r = await sample(prompt, { modelTier: 'default', onText: ({text}) => onWords && onWords((text.match(/\S+/g) || []).length) });
      return r.text || '';
    } catch(e) {
      const c = e && e.code;
      throw new Error(c === 'not_granted' ? 'you declined Claude access for this app. Reload and choose Allow' : c === 'rate_limited' ? 'Claude usage limit reached, try again later' : c === 'session_expired' ? 'sign in to Claude again' : c === 'sampling_disabled' ? 'Claude AI is turned off for your account' : (e && e.message) || 'Claude request failed');
    }
  }
  if(inClaude && !LS.get('key', '')) throw new Error('Claude AI isn’t available in this view. Open the app inside Claude (the chat’s side panel or your Artifacts list), not in a separate tab, or add a free Gemini key at the top');
  const key = LS.get('key', ''), model = LS.get('model', 'gemini-flash-latest');
  if(!key){ $('setBox').open = true; throw new Error('this copy is running outside Claude, so it needs a free Gemini key (box at the top). To use Claude with no key, open the app from claude.ai instead'); }
  onWords && onWords(0);
  meta.p = 'Gemini'; meta.m = model; meta.sent = true;
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, responseMimeType: 'application/json' } })
  });
  const data = await res.json().catch(() => ({}));
  meta.http = res.status;
  const u = data.usageMetadata || {};
  meta.tin = u.promptTokenCount || 0; meta.tout = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0); meta.tt = u.totalTokenCount || (meta.tin + meta.tout);
  if(data.modelVersion) meta.m = data.modelVersion;
  if(!res.ok) throw new Error(res.status === 429 ? 'free-tier limit reached, wait a minute' : (data.error && data.error.message) || ('error ' + res.status));
  return ((data.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
}
export async function ai(prompt, onWords, onState, label){
  const meta = {}, t0 = Date.now();
  try {
    const out = await aiRaw(prompt, onWords, onState, meta);
    if(meta.sent) addLog({ t: t0, p: meta.p, m: meta.m, a: label || 'AI call', ok: true, ms: Date.now() - t0, tin: meta.tin || 0, tout: meta.tout || 0, tt: meta.tt || 0, http: meta.http || 200, inC: prompt.length, outC: out.length });
    return out;
  } catch(e) {
    if(meta.sent) addLog({ t: t0, p: meta.p, m: meta.m, a: label || 'AI call', ok: false, ms: Date.now() - t0, tin: meta.tin || 0, tout: meta.tout || 0, tt: meta.tt || 0, http: meta.http || 0, inC: prompt.length, outC: 0, err: String(e.message || e).slice(0, 200) });
    throw e;
  }
}
export function parseJSON(raw){ const a = raw.indexOf('{'), b = raw.lastIndexOf('}'); if(a < 0 || b <= a) throw new Error('unexpected AI reply'); return JSON.parse(raw.slice(a, b + 1)); }
export async function geminiUrl(url){
  const key = LS.get('key', ''), model = LS.get('model', 'gemini-flash-latest'), t0 = Date.now(), log = { t: t0, p: 'Gemini', m: model, a: 'Fetch JD (URL)' };
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Open and read this job posting: ' + url + '\n\n' + EXTRACT }] }], tools: [{ url_context: {} }], generationConfig: { temperature: 0 } })
    });
    const data = await res.json().catch(() => ({})), u = data.usageMetadata || {};
    Object.assign(log, { http: res.status, tin: u.promptTokenCount || 0, tout: u.candidatesTokenCount || 0, tt: u.totalTokenCount || 0 });
    if(!res.ok) throw new Error(res.status === 429 ? 'free-tier limit reached, wait a minute' : (data.error && data.error.message) || ('error ' + res.status));
    const out = ((data.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
    addLog(Object.assign(log, { ok: true, ms: Date.now() - t0, inC: url.length, outC: out.length }));
    return parseJSON(out);
  } catch(e) { if(!log.ok) addLog(Object.assign(log, { ok: false, ms: Date.now() - t0, inC: url.length, outC: 0, err: String(e.message).slice(0, 200) })); throw e; }
}
