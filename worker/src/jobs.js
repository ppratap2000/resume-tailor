/* One run per job, and starting runs on GitHub Actions.
   The same link, JD or export button sent again while it is still running is ignored.
   The Action removes the lock when it finishes (even on failure), so a failed job can be retried at once. */
import { JOB_TTL } from './config.js';
import { lock, unlock } from './locks.js';

export const JOB_KEY = /^[a-z]+-[a-f0-9]{32}$/;

/* Returns the job key if this call claimed the job, or null if the same job is already running for this chat. */
export async function startJob(env, chat, type, what) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(type + '|' + chat + '|' + what)));
  const key = type + '-' + [...h.slice(0, 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  return (await lock(env, chat, 'job:' + key, JOB_TTL)) ? key : null;
}
export const finishJob = (env, chat, key) => JOB_KEY.test(key) ? unlock(env, chat, 'job:' + key) : Promise.resolve();

/* Starts the workflow with repository_dispatch. If GitHub refuses, the lock is released so the user can retry. */
export async function dispatch(env, type, payload, fetchFn = fetch) {
  const r = await fetchFn(`https://api.github.com/repos/${env.GH_REPO}/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'resume-tailor-relay', 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_type: type, client_payload: payload })
  });
  if (r.status === 204) return;
  if (payload.key) await finishJob(env, payload.chat, payload.key);
  throw new Error('Could not start the GitHub workflow (' + r.status + '). Check GH_TOKEN and GH_REPO.');
}
