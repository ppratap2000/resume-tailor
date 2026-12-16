/* Local log of AI requests (stored in the browser only): today's totals, a 7-day chart and a table. */
import { $, LS } from './dom.js';

export function getLogs(){ try { const v = JSON.parse(LS.get('logs', '[]')); return Array.isArray(v) ? v : []; } catch(e) { return []; } }
export function addLog(e){ const L = getLogs(); L.unshift(e); LS.set('logs', JSON.stringify(L.slice(0, 500))); renderLogs(); }
const dayKey = t => new Date(t).toLocaleDateString('en-CA');
const nf = n => Number(n || 0).toLocaleString('en-IN');
export function renderLogs(){
  const L = getLogs(), today = dayKey(Date.now()), T = L.filter(e => dayKey(e.t) === today);
  const tok = a => a.reduce((s, e) => s + (e.tt || 0), 0);
  $('logSum').textContent = T.length ? `${T.length} request${T.length > 1 ? 's' : ''} today` : 'no requests today';
  const stats = [['Requests today', nf(T.length)], ['Tokens today', nf(tok(T))], ['Errors today', nf(T.filter(e => !e.ok).length)], ['Requests, all time', nf(L.length)]];
  const S = $('logStats'); S.replaceChildren();
  for(const [k, v] of stats){ const d = document.createElement('div'); d.className = 'stat'; const b = document.createElement('b'); b.textContent = v; const sp = document.createElement('span'); sp.textContent = k; d.append(b, sp); S.append(d); }
  const days = []; for(let i = 6; i >= 0; i--){ const d = new Date(); d.setDate(d.getDate() - i); days.push(d); }
  const rows = days.map(d => { const k = dayKey(d.getTime()), a = L.filter(e => dayKey(e.t) === k); return { lab: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }), n: a.length, tk: tok(a), er: a.filter(e => !e.ok).length }; });
  const mx = Math.max(1, ...rows.map(r => r.n)), D = $('logDays'); D.replaceChildren();
  for(const r of rows){
    const w = document.createElement('div'); w.className = 'dayrow';
    const l = document.createElement('span'); l.textContent = r.lab;
    const m = document.createElement('div'); m.className = 'meter'; const i = document.createElement('i'); i.style.width = (r.n / mx * 100) + '%'; i.style.background = r.er ? 'var(--amber)' : 'var(--blue)'; m.append(i);
    const v = document.createElement('span'); v.className = 'small'; v.textContent = r.n ? `${r.n} req · ${nf(r.tk)} tokens${r.er ? ' · ' + r.er + ' failed' : ''}` : '0';
    w.append(l, m, v); D.append(w);
  }
  const tb = $('logRows'); tb.replaceChildren();
  if(!L.length){ const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 7; td.className = 'small'; td.textContent = 'No AI requests logged yet.'; tr.append(td); tb.append(tr); }
  for(const e of L.slice(0, 50)){
    const tr = document.createElement('tr');
    const cells = [['Time', new Date(e.t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })], ['Action', e.a], ['Model', (e.p || '') + (e.m ? ' · ' + e.m : '')], ['Status', null], ['Time taken', (e.ms / 1000).toFixed(1) + ' s'], ['Tokens in / out', e.p === 'Gemini' ? nf(e.tin) + ' / ' + nf(e.tout) : 'n/a'], ['Error', e.err || '']];
    for(const [lab, val] of cells){
      const td = document.createElement('td'); td.dataset.l = lab;
      if(val === null){ const t = document.createElement('span'); t.className = 'tag ' + (e.ok ? 'ok' : 'bad'); t.textContent = e.ok ? 'OK' + (e.http && e.http !== 200 ? ' ' + e.http : '') : 'FAILED' + (e.http ? ' ' + e.http : ''); td.append(t); }
      else td.textContent = val;
      tr.append(td);
    }
    tb.append(tr);
  }
}
export function logsCsv(){
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = [['time','action','provider','model','ok','http_status','duration_ms','tokens_in','tokens_out','tokens_total','prompt_chars','response_chars','error']].concat(getLogs().map(e => [new Date(e.t).toISOString(), e.a, e.p, e.m, e.ok, e.http, e.ms, e.tin, e.tout, e.tt, e.inC, e.outC, e.err || '']));
  return rows.map(r => r.map(q).join(',')).join('\n');
}
