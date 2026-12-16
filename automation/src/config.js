/* Runner configuration from environment variables (GitHub Actions secrets and vars).
   Values are read lazily: a missing secret only fails the step that needs it, with a clear message. */

export function loadConfig(env = process.env) {
  const need = k => { if (!env[k]) throw new Error(`Setup problem: the ${k} secret is missing in GitHub.`); return env[k]; };
  return {
    need,
    event: env.EVENT || 'tailor',
    payload: parsePayload(env.PAYLOAD),
    defaultChat: env.TG_CHAT_ID || '',
    appUrl: env.APP_URL || '',
    get geminiKey() { return need('GEMINI_API_KEY'); },
    // When the main model is overloaded, alternate with a lighter one.
    models: [...new Set([env.GEMINI_MODEL || 'gemini-flash-latest', env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest'])],
    get tgToken() { return need('TG_TOKEN'); },
    hasTelegram: !!env.TG_TOKEN,
    get relayUrl() { return need('WORKER_URL').replace(/\/$/, ''); },
    get apiSecret() { return need('API_SECRET'); }
  };
}

function parsePayload(raw) {
  try { return JSON.parse(raw || '{}') || {}; } catch { return {}; }
}
