/* The Cloudflare Worker end to end: real routing, handlers and Locks Durable Object,
   with in-memory KV and storage, and Telegram and GitHub mocked at the HTTP level. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildDocx } from '../core/index.js';
import { createWorld, OWNER, FRIEND, STRANGER } from './helpers/worker-env.js';
import { RESUME, JD } from './helpers/fixtures.js';

const LINK = 'https://www.linkedin.com/jobs/view/4012345678';

test('webhook: wrong secret is refused, strangers are ignored silently', async () => {
  const w = createWorld();
  assert.equal((await w.tgUpdate({ message: { chat: { id: +OWNER }, text: 'hi' } }, 'wrong')).status, 403);
  assert.equal((await w.send(STRANGER, LINK)).status, 200);
  assert.equal(w.f.calls.length, 0, 'no reply, no workflow');
});

test('private API: needs the bearer secret', async () => {
  const w = createWorld();
  assert.equal((await w.request('/resume')).status, 401);
  assert.equal((await w.request('/resume', { headers: { Authorization: 'Bearer nope-nope-' } })).status, 401);
  assert.equal((await w.api('/resume')).status, 200);
  assert.equal(await (await w.request('/')).text(), 'Resume Tailor relay is running.');
});

test('profiles are per chat; the owner keeps the resume saved before multi-user support', async () => {
  const w = createWorld();
  await w.env.RT.put('resume', 'LEGACY OWNER RESUME');
  assert.equal(await (await w.api('/resume?chat=' + OWNER)).text(), 'LEGACY OWNER RESUME');
  assert.equal(await (await w.api('/resume')).text(), 'LEGACY OWNER RESUME', 'no chat = owner (older runners)');
  assert.equal(await (await w.api('/resume?chat=' + FRIEND)).text(), '', 'friends never see the owner’s data');

  await w.send(FRIEND, '/resume ' + RESUME);
  assert.match(w.said().at(-1).text, /^Saved your base resume/);
  assert.equal(await (await w.api('/resume?chat=' + FRIEND)).text(), RESUME);
  assert.equal(await (await w.api('/resume?chat=' + OWNER)).text(), 'LEGACY OWNER RESUME');

  await w.send(FRIEND, '/details Knows GraphQL');
  assert.equal(await (await w.api('/details?chat=' + FRIEND)).text(), 'Knows GraphQL');
  await w.send(FRIEND, '/myresume');
  assert.match(w.said().at(-1).text, /^<pre>Asha Verma/);
});

test('a Word resume sent on its own is saved as the base resume', async () => {
  const w = createWorld();
  w.files.set('resume-file', await buildDocx(RESUME, JSZip, 'compact').generateAsync({ type: 'nodebuffer' }));
  await w.tgUpdate({ message: { chat: { id: +OWNER }, document: { file_id: 'resume-file', file_name: 'Asha.docx', file_size: 9000 } } });
  const saved = await (await w.api('/resume?chat=' + OWNER)).text();
  assert.match(saved, /^Asha Verma\n/);
  assert.ok(saved.includes('- Led migration of 3 services to Docker on AWS.'), 'bullets survive');
  await w.tgUpdate({ message: { chat: { id: +OWNER }, document: { file_id: 'x', file_name: 'cv.pdf', file_size: 10 } } });
  assert.match(w.said().at(-1).text, /I can read Word \(\.docx\) and \.txt files/);
});

test('one run per job: re-deliveries and repeats are ignored until the runner releases the job', async () => {
  const w = createWorld();
  await w.tgUpdate({ update_id: 50, message: { chat: { id: +OWNER }, text: LINK } });
  await w.tgUpdate({ update_id: 50, message: { chat: { id: +OWNER }, text: LINK } }); // Telegram re-delivery
  assert.equal(w.dispatches().length, 1);
  const { event_type, client_payload: p } = w.dispatches()[0];
  assert.equal(event_type, 'tailor');
  assert.deepEqual({ url: p.url, chat: p.chat }, { url: LINK, chat: +OWNER });
  assert.match(p.key, /^tailor-[a-f0-9]{32}$/);

  await w.send(OWNER, 'https://www.linkedin.com/jobs/search/?currentJobId=4012345678'); // same job, other link form
  assert.equal(w.dispatches().length, 1);
  assert.match(w.said().at(-1).text, /already working on that job/);

  await w.send(FRIEND, LINK); // another user, same job: runs in parallel
  assert.equal(w.dispatches().length, 2);

  await w.api(`/job/${p.key}?chat=${OWNER}`, { method: 'DELETE' });
  await w.send(OWNER, LINK);
  assert.equal(w.dispatches().length, 3, 'retry allowed after release');
});

test('a failed GitHub dispatch tells the user and releases the job so they can retry', async () => {
  const w = createWorld();
  w.githubStatus = 401;
  await w.send(OWNER, LINK);
  assert.match(w.said().at(-1).text, /Could not start the GitHub workflow \(401\)/);
  w.githubStatus = 204;
  await w.send(OWNER, LINK);
  assert.match(w.said().at(-1).text, /^Got it\. Reading the job page/);
  assert.equal(w.dispatches().length, 2);
});

test('a long job description pasted in several messages becomes one job', async () => {
  const w = createWorld();
  const part1 = JD + ' '.repeat(10) + 'x'.repeat(4000), part2 = 'Benefits: health insurance and remote work.';
  await Promise.all([w.send(OWNER, part1), new Promise(r => setTimeout(r, 5)).then(() => w.send(OWNER, part2))]);
  assert.equal(w.dispatches().length, 1);
  const jd = w.dispatches()[0].client_payload.jd;
  assert.ok(jd.startsWith('Senior Frontend Engineer') && jd.endsWith('remote work.'));
  assert.match(w.said().at(-1).text, /Got the job description/);
});

test('export buttons start an export run, only for the chat that owns the draft', async () => {
  const w = createWorld();
  const { id } = await (await w.api('/draft', { method: 'POST', body: { resume: RESUME, company: 'Acme', chat: OWNER } })).json();

  await w.tap(OWNER, `doc:compact:${id}`);
  const d = w.dispatches()[0];
  assert.equal(d.event_type, 'export');
  assert.deepEqual({ id: d.client_payload.id, theme: d.client_payload.theme, format: d.client_payload.format }, { id, theme: 'compact', format: 'doc' });
  assert.equal(w.answers().at(-1).text, 'Making your Word file… about a minute.');

  await w.tap(OWNER, `doc:compact:${id}`);
  assert.equal(w.answers().at(-1).text, 'Already making this Word file. It will arrive here shortly.');
  await w.tap(OWNER, `pdf:compact:${id}`);
  assert.equal(w.dispatches().length, 2, 'PDF and Word of the same draft run side by side');

  await w.tap(FRIEND, `pdf:modern:${id}`);
  assert.equal(w.dispatches().length, 2);
  assert.deepEqual(w.answers().at(-1), { callback_query_id: w.answers().at(-1).callback_query_id, text: 'This draft has expired. Send the job link again.', show_alert: true });

  await w.tap(OWNER, `pdf:fancy:${id}`);
  assert.equal(w.answers().at(-1).text, undefined, 'unknown buttons are just acknowledged');
});

test('replying to a draft with edited text saves a new draft with export buttons', async () => {
  const w = createWorld();
  const { id } = await (await w.api('/draft', { method: 'POST', body: { resume: RESUME, company: 'Acme', chat: OWNER, jd: JD } })).json();
  const edited = RESUME.replace('Pune', 'Mumbai');
  await w.send(OWNER, edited, { reply_to_message: { text: `Draft for Acme.\nref: ${id}` } });
  const msg = w.said().at(-1), newId = /ref: ([a-f0-9]{32})/.exec(msg.text)[1];
  assert.notEqual(newId, id);
  const d = await (await w.request('/draft/' + newId)).json();
  assert.equal(d.resume, edited);
  assert.equal(d.company, 'Acme');
  assert.equal(msg.reply_markup.inline_keyboard.flat().filter(b => b.callback_data).length, 8);

  await w.send(OWNER, '/company Acme India');
  assert.equal((await (await w.request('/draft/' + newId)).json()).company, 'Acme India', '/company edits the latest draft');
});

test('drafts are served to the web app with CORS, unknown ids are 404', async () => {
  const w = createWorld();
  const { id } = await (await w.api('/draft', { method: 'POST', body: { resume: 'x', chat: OWNER } })).json();
  const r = await w.request('/draft/' + id);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://app.test');
  assert.equal((await r.json()).resume, 'x');
  assert.equal((await w.request('/draft/' + 'f'.repeat(32))).status, 404);
  assert.equal((await w.request('/draft/not-a-draft-id')).status, 404);
});
