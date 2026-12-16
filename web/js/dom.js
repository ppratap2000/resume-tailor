/* DOM and storage helpers. */
export const $ = id => document.getElementById(id);
export const LS = { get(k, d){ try { const v = localStorage.getItem('rt2_' + k); return v === null ? d : v; } catch(e) { return d; } }, set(k, v){ try { localStorage.setItem('rt2_' + k, v); } catch(e) {} } };
export function loader(el, msg){ el.replaceChildren(); const w = document.createElement('span'); w.className = 'load'; const sp = document.createElement('span'); sp.className = 'spin'; const t = document.createElement('span'); t.textContent = msg; w.append(sp, t); el.append(w); return t; }
export const sleep = ms => new Promise(r => setTimeout(r, ms));
