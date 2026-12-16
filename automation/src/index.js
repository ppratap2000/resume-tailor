/* GitHub Actions entry point (.github/workflows/tailor.yml).
   EVENT=tailor : job link or JD text -> tailored draft -> Telegram
   EVENT=export : draft id + template + format -> PDF or Word file -> Telegram
   Wires real clients into the jobs; tests call run() with fakes instead. */
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { createGemini } from './clients/gemini.js';
import { createTelegram } from './clients/telegram.js';
import { createRelay } from './clients/relay.js';
import { runTailor } from './jobs/tailor.js';
import { runExport } from './jobs/export.js';

const JOBS = { tailor: runTailor, export: runExport };
const JOB_KEY = /^[a-z]+-[a-f0-9]{32}$/;

export function createServices(config, { fetchFn = fetch, sleep, log = console.log } = {}) {
  const telegram = createTelegram({ token: () => config.tgToken, fetchFn });
  const relay = createRelay({ url: () => config.relayUrl, secret: () => config.apiSecret, fetchFn });
  const chat = config.payload.chat || config.defaultChat;
  const gemini = createGemini({
    apiKey: () => config.geminiKey, models: config.models, fetchFn, sleep, log,
    onBusy: () => chat ? telegram.sendMessage(chat, 'Google’s AI is busy right now. Still trying, this may take a few more minutes…') : Promise.resolve()
  });
  return { telegram, relay, gemini, chat };
}

/* Runs one event. Always releases the job lock, so a failed job can be retried at once. Returns an exit code. */
export async function run(config, services, { fetchFn = fetch, log = console.log } = {}) {
  const { payload } = config, job = JOBS[config.event] || runTailor;
  let code = 0;
  try {
    const chat = services.chat || config.need('TG_CHAT_ID');
    await job(payload, { ...services, chat, appUrl: config.appUrl, fetchFn, log });
  } catch (e) {
    log('Failed: ' + e.message);
    if (services.chat && config.hasTelegram) await services.telegram.sendMessage(services.chat, '⚠️ ' + e.message).catch(() => {});
    code = 1;
  }
  if (JOB_KEY.test(payload.key || '')) await services.relay.releaseJob(payload.key, services.chat).catch(() => {});
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const config = loadConfig();
  process.exitCode = await run(config, createServices(config));
}
