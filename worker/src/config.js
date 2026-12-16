/* Worker settings and who may use the bot.
   Secrets (wrangler secret put): TG_TOKEN, TG_SECRET, ALLOWED_CHAT_ID, GH_TOKEN, API_SECRET
   Vars (wrangler.toml): GH_REPO, APP_URL, APP_ORIGIN.  KV binding: RT.  Durable Object: LOCKS */

export const DAY = 86400;
export const DRAFT_TTL = 14 * DAY;
export const JOB_TTL = 15 * 60;      // a job counts as "in progress" for at most 15 min (the Action times out after 10)
export const UPDATE_TTL = 3600;      // remember handled Telegram update ids for an hour
export const PASTE_WAIT = 3000;      // ms of quiet after the last piece of a split paste (optional var PASTE_WAIT_MS overrides)
export const MAX_UPLOAD = 3000000;   // bytes

/* ALLOWED_CHAT_ID is one chat id or a comma-separated list. The first one is the owner. */
export const allowedChats = env => String(env.ALLOWED_CHAT_ID || '').split(',').map(s => s.trim()).filter(Boolean);
export const isAllowed = (env, chat) => chat !== undefined && chat !== null && allowedChats(env).includes(String(chat));
export const ownerChat = env => allowedChats(env)[0] || '';
