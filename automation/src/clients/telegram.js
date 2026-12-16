/* Minimal Telegram Bot API client: messages and file uploads (multipart). */

export function createTelegram({ token, fetchFn = fetch }) {
  const tok = () => typeof token === 'function' ? token() : token;

  async function call(method, fields, file) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    if (file) fd.append('document', new Blob([file.data]), file.name);
    const res = await fetchFn(`https://api.telegram.org/bot${tok()}/${method}`, { method: 'POST', body: fd });
    const j = await res.json().catch(() => ({}));
    if (!j.ok) throw new Error('Telegram: ' + (j.description || res.status));
    return j.result;
  }

  return {
    call,
    sendMessage: (chat, text, extra = {}) => call('sendMessage', { chat_id: chat, text, ...extra }),
    sendHtml: (chat, text, extra = {}) => call('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra }),
    sendDocument: (chat, file, caption) => call('sendDocument', { chat_id: chat, caption }, file)
  };
}

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
