/* Telegram Bot API calls made by the Worker. */

export const tg = (env, method, body) => fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then(r => r.json());

export const say = (env, chat, text, reply_markup) => tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(reply_markup ? { reply_markup } : {}) });

export const answer = (env, q, text, alert) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}), ...(alert ? { show_alert: true } : {}) });

export async function downloadFile(env, fileId) {
  const f = await tg(env, 'getFile', { file_id: fileId });
  return fetch(`https://api.telegram.org/file/bot${env.TG_TOKEN}/${f.result.file_path}`);
}

export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
