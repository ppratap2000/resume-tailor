/* Resume Tailor relay (Cloudflare Worker, free tier).
   - Receives Telegram updates (webhook) from allowed chats and starts GitHub Actions runs.
   - Stores profiles and drafts in KV, so nothing private is committed to the public repo.
   - Serves a small private API to the runner, and drafts to the web app.

   Routes
     POST   /telegram            Telegram webhook (secret header)
     GET    /draft/:id           a draft, for "Edit in app" (unguessable 128-bit id, CORS for the web app)
     GET    /resume?chat=        base resume      ┐
     GET    /details?chat=       extra details    │ private: Bearer API_SECRET
     POST   /draft               save a draft     │
     DELETE /job/:key?chat=      release a job    ┘ */
import { authed, cors } from './http.js';
import { ownerChat } from './config.js';
import { telegramWebhook } from './bot/webhook.js';
import { getProfileField, saveDraft, getDraftRaw } from './store.js';
import { finishJob } from './jobs.js';

export { Locks } from './locks.js';

const json = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname, m = req.method;
    const chatParam = () => url.searchParams.get('chat') || ownerChat(env);
    try {
      if (m === 'OPTIONS') return cors(new Response(null, { status: 204 }), env);
      if (p === '/telegram' && m === 'POST') return await telegramWebhook(req, env, ctx, url.origin);
      if (p.startsWith('/draft/') && m === 'GET') {
        const v = await getDraftRaw(env, p.slice(7));
        return cors(v ? json(v) : new Response('not found', { status: 404 }), env);
      }
      if (p === '/') return new Response('Resume Tailor relay is running.');

      if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
      if (p === '/resume' && m === 'GET') return new Response(await getProfileField(env, chatParam(), 'resume'));
      if (p === '/details' && m === 'GET') return new Response(await getProfileField(env, chatParam(), 'details'));
      if (p === '/draft' && m === 'POST') return Response.json({ id: await saveDraft(env, await req.json()) });
      if (p.startsWith('/job/') && m === 'DELETE') { await finishJob(env, chatParam(), p.slice(5)); return new Response('ok'); }
      return new Response('not found', { status: 404 });
    } catch (e) {
      return new Response('error: ' + e.message, { status: 500 });
    }
  }
};
