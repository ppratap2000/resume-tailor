/* KV storage: per-chat profiles (base resume, extra details) and drafts.
   Keys: resume:<chat>, details:<chat>, draft:<id>, last:<chat>.
   Before multi-user support the owner's profile lived under "resume" and "details":
   the owner still reads those until they save a new one. */
import { DRAFT_TTL, ownerChat } from './config.js';

const PROFILE_FIELDS = ['resume', 'details'];

export async function getProfileField(env, chat, field) {
  if (!PROFILE_FIELDS.includes(field)) throw new Error('unknown profile field');
  const v = await env.RT.get(`${field}:${chat}`);
  if (v !== null) return v;
  return String(chat) === String(ownerChat(env)) ? (await env.RT.get(field)) || '' : '';
}
export async function setProfileField(env, chat, field, value) {
  if (!PROFILE_FIELDS.includes(field)) throw new Error('unknown profile field');
  await env.RT.put(`${field}:${chat}`, value);
}

const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
export const isDraftId = id => /^[a-f0-9]{32}$/.test(id || '');

export async function saveDraft(env, d) {
  const id = newId();
  await env.RT.put('draft:' + id, JSON.stringify(d), { expirationTtl: DRAFT_TTL });
  if (d.chat) await env.RT.put('last:' + d.chat, id, { expirationTtl: DRAFT_TTL });
  return id;
}
export const putDraft = (env, id, d) => env.RT.put('draft:' + id, JSON.stringify(d), { expirationTtl: DRAFT_TTL });
export const getDraftRaw = (env, id) => isDraftId(id) ? env.RT.get('draft:' + id) : Promise.resolve(null);

/* A chat's draft, or null if it expired or belongs to another chat. */
export async function getDraft(env, id, chat) {
  const raw = await getDraftRaw(env, id), d = raw && JSON.parse(raw);
  if (!d) return null;
  if (chat !== undefined && d.chat && String(d.chat) !== String(chat)) return null;
  return d;
}
export const lastDraftId = (env, chat) => env.RT.get('last:' + chat);
