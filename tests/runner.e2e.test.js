/* The GitHub Actions runner end to end, with Gemini, Telegram and the relay mocked at the HTTP level.
   PDF and Word files are really generated. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../automation/src/config.js';
import { createServices, run } from '../automation/src/index.js';
import { fakeFetch, geminiReply, status } from './helpers/fake-fetch.js';
import { RESUME, JD, TAILORED } from './helpers/fixtures.js';

const DRAFT_ID = 'c'.repeat(32), JOB = 'tailor-' + 'd'.repeat(32);
const ENV = { GEMINI_API_KEY: 'g', TG_TOKEN: 't', TG_CHAT_ID: '111', WORKER_URL: 'https://relay.test/', API_SECRET: 's', APP_URL: 'https://app.test/' };
const quiet = () => {};

/* Gemini answers by prompt type; the relay stores one draft; Telegram accepts everything. */
function world({ resume = RESUME, page = 'Job page '.repeat(200) + JD, gemini } = {}) {
  const saved = {};
  const f = fakeFetch([
    ['r.jina.ai', () => new Response(page)],
    ['generativelanguage', c => {
      const p = JSON.parse(c.body).contents[0].parts[0].text;
      if (gemini) return gemini(p);
      if (p.includes('Extract the job posting')) return geminiReply({ found: true, title: 'Senior Frontend Engineer', company: 'Acme', location: 'Bengaluru', jd: JD });
      if (p.includes('senior technical recruiter')) return geminiReply({ requirements: [{ requirement: 'GraphQL', status: 'missing', fix: 'learn it' }], top_fixes: [] });
      if (p.includes('expert resume writer')) return geminiReply({ resume: TAILORED, company: 'Acme', changes: ['Moved React first'], gaps: ['GraphQL: explain REST depth'] });
      throw new Error('unexpected prompt');
    }],
    ['relay.test/resume', c => { assert.equal(c.headers.Authorization, 'Bearer s'); return new Response(resume); }],
    ['relay.test/details', () => new Response('Knows GraphQL basics')],
    [/relay\.test\/draft$/, c => { saved.draft = JSON.parse(c.body); return { id: DRAFT_ID }; }],
    ['relay.test/draft/', () => saved.draft ? new Response(JSON.stringify(saved.draft)) : status(404)],
    ['relay.test/job/', () => new Response('ok')],
    ['api.telegram.org', () => ({ ok: true, result: {} })]
  ]);
  return { f, saved };
}
async function runEvent(event, payload, w) {
  const config = loadConfig({ ...ENV, EVENT: event, PAYLOAD: JSON.stringify(payload) });
  const services = createServices(config, { fetchFn: w.f, sleep: async () => {}, log: quiet });
  return run(config, services, { fetchFn: w.f, log: quiet });
}
const form = c => c.body instanceof FormData ? c.body : null;

test('tailor: job link -> draft saved -> .txt draft and scored message with export buttons', async () => {
  const w = world();
  assert.equal(await runEvent('tailor', { url: 'https://www.linkedin.com/jobs/view/4012345678', chat: '222', key: JOB }, w), 0);

  assert.equal(w.f.to('relay.test/resume')[0].url, 'https://relay.test/resume?chat=222', 'profile is per chat');
  const d = w.saved.draft;
  assert.equal(d.company, 'Acme');
  assert.equal(d.chat, '222');
  assert.ok(d.after >= d.before);
  assert.equal(d.resume, TAILORED.trim());

  const [doc, msg] = w.f.to('api.telegram.org');
  assert.match(doc.url, /sendDocument$/);
  assert.equal(form(doc).get('document').name, 'Asha_Verma_Acme_draft.txt');
  assert.match(form(msg).get('text'), /ATS score: \d+ → <b>\d+<\/b>/);
  const kb = JSON.parse(form(msg).get('reply_markup')).inline_keyboard;
  assert.equal(kb.flat().filter(b => b.callback_data).length, 8);
  assert.equal(kb.at(-1)[0].url, `https://app.test/#draft=${DRAFT_ID}&w=https%3A%2F%2Frelay.test`);

  assert.equal(w.f.to('relay.test/job/')[0].url, `https://relay.test/job/${JOB}?chat=222`, 'job lock released');
});

test('tailor: pasted JD skips the page reader', async () => {
  const w = world({ gemini: p => p.includes('From this job description') ? geminiReply({ title: 'FE', company: 'Pasted Co' })
    : p.includes('senior technical recruiter') ? geminiReply({ requirements: [] }) : geminiReply({ resume: TAILORED, changes: [], gaps: [] }) });
  assert.equal(await runEvent('tailor', { jd: JD, chat: '222' }, w), 0);
  assert.equal(w.f.to('r.jina.ai').length, 0);
  assert.equal(w.saved.draft.company, 'Pasted Co');
});

test('tailor: no saved resume -> clear error to the user, exit code 1, lock still released', async () => {
  const w = world({ resume: '' });
  assert.equal(await runEvent('tailor', { url: 'https://example.com/job', chat: '222', key: JOB }, w), 1);
  const msg = form(w.f.to('sendMessage')[0]);
  assert.match(msg.get('text'), /No base resume saved yet/);
  assert.equal(w.f.to('relay.test/job/').length, 1);
});

test('tailor: a blocked page falls back to Gemini url_context, then asks for the text', async () => {
  const w = world({ page: 'Sign in to view. Join LinkedIn', gemini: () => geminiReply({ found: false }) });
  assert.equal(await runEvent('tailor', { url: 'https://www.linkedin.com/jobs/view/4012345678', chat: '222' }, w), 1);
  const tools = w.f.to('generativelanguage').map(c => JSON.parse(c.body).tools);
  assert.deepEqual(tools, [[{ url_context: {} }]]);
  assert.match(form(w.f.to('sendMessage')[0]).get('text'), /copy the job description text/);
});

for (const [format, ext, magic] of [['pdf', 'pdf', '%PDF'], ['doc', 'docx', 'PK']]) {
  test(`export: ${format} in the compact template is generated and sent as Name_Company.${ext}`, async () => {
    const w = world();
    w.saved.draft = { resume: TAILORED, company: 'Acme', jd: JD, chat: '222' };
    assert.equal(await runEvent('export', { id: DRAFT_ID, theme: 'compact', format, chat: '222' }, w), 0);
    const sent = form(w.f.to('sendDocument')[0]), file = sent.get('document');
    assert.equal(file.name, `Asha_Verma_Acme.${ext}`);
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(0, magic.length).toString(), magic);
    assert.ok(bytes.length > 2000);
    assert.match(sent.get('caption'), new RegExp(`^Compact template${format === 'doc' ? ' · Word' : ''} · ATS score \\d+\\.$`));
  });
}

test('export: unknown template falls back to modern; expired draft is reported', async () => {
  const w = world();
  w.saved.draft = { resume: TAILORED, company: 'Acme', chat: '222' };
  assert.equal(await runEvent('export', { id: DRAFT_ID, theme: 'nope', chat: '222' }, w), 0);
  assert.match(form(w.f.to('sendDocument')[0]).get('caption'), /^Modern template · ATS score –\.$/);

  const gone = world();
  assert.equal(await runEvent('export', { id: DRAFT_ID, theme: 'modern', chat: '222' }, gone), 1);
  assert.match(form(gone.f.to('sendMessage')[0]).get('text'), /draft has expired/);
});
