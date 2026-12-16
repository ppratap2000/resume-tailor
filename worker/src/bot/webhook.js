/* Telegram webhook: authenticate, filter chats, handle each update once, answer fast. */
import { isAllowed, UPDATE_TTL } from '../config.js';
import { lock } from '../locks.js';
import { say, esc } from '../telegram.js';
import { onButton } from './buttons.js';
import { onMessage } from './messages.js';

export async function telegramWebhook(req, env, ctx, origin) {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TG_SECRET) return new Response('forbidden', { status: 403 });
  const u = await req.json();
  const chat = u.callback_query ? u.callback_query.message?.chat?.id : u.message?.chat?.id;
  // Only allowed chats are served; everyone else is ignored silently.
  if (!isAllowed(env, chat)) return new Response('ok');
  // Telegram re-delivers an update if it thinks we missed it: handle each update only once.
  if (u.update_id !== undefined && !(await lock(env, chat, 'upd:' + u.update_id, UPDATE_TTL))) return new Response('ok');
  // Answer Telegram at once and do the work afterwards: a slow reply makes Telegram re-send the update.
  ctx.waitUntil((async () => {
    try {
      if (u.callback_query) await onButton(env, u.callback_query, chat);
      else if (u.message) await onMessage(env, u.message, chat, { origin, pasteWait: env.PASTE_WAIT_MS ? +env.PASTE_WAIT_MS : undefined });
    } catch (e) {
      await say(env, chat, '⚠️ ' + esc(e.message)).catch(() => {});
    }
  })());
  return new Response('ok'); // always 200, or Telegram keeps retrying
}
