import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGemini, parseJSON, BusyError } from '../automation/src/clients/gemini.js';
import { fakeFetch, geminiReply, status } from './helpers/fake-fetch.js';

const quiet = () => {};
const noSleep = async () => {};
const modelOf = c => decodeURIComponent(/models\/([^:]+):/.exec(c.url)[1]);

test('returns the text of the first candidate, in JSON mode by default', async () => {
  const f = fakeFetch([['generativelanguage', () => geminiReply({ ok: 1 })]]);
  const g = createGemini({ apiKey: 'k', models: ['main'], fetchFn: f, sleep: noSleep, log: quiet });
  assert.deepEqual(await g.json('hi'), { ok: 1 });
  const body = JSON.parse(f.calls[0].body);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(f.calls[0].headers['x-goog-api-key'], 'k');
});

test('on 503 it alternates with the fallback model and tells the user once', async () => {
  let n = 0, busy = 0;
  const f = fakeFetch([['generativelanguage', () => ++n < 4 ? status(503) : geminiReply('done')]]);
  const g = createGemini({ apiKey: 'k', models: ['main', 'lite'], fetchFn: f, sleep: noSleep, log: quiet, onBusy: async () => { busy++; } });
  assert.equal(await g.generate('x'), 'done');
  assert.deepEqual(f.calls.map(modelOf), ['main', 'lite', 'main', 'lite']);
  assert.equal(busy, 1);
});

test('gives up with a BusyError after the last wait', async () => {
  const waits = [];
  const f = fakeFetch([['generativelanguage', () => status(429)]]);
  const g = createGemini({ apiKey: 'k', models: ['main'], fetchFn: f, sleep: async ms => { waits.push(ms); }, waits: [1, 2, 3], log: quiet });
  await assert.rejects(g.generate('x'), BusyError);
  assert.deepEqual(waits, [1, 2, 3]);
  assert.equal(f.calls.length, 4);
});

test('drops a fallback model that does not exist (404)', async () => {
  const f = fakeFetch([['models/lite', () => status(404)], ['models/main', (c, all) => all.length < 2 ? status(503) : geminiReply('ok')]]);
  const g = createGemini({ apiKey: 'k', models: ['main', 'lite'], fetchFn: f, sleep: noSleep, log: quiet });
  assert.equal(await g.generate('x'), 'ok');
  assert.deepEqual(f.calls.map(modelOf), ['main', 'lite', 'main']);
});

test('other errors fail at once with the API message', async () => {
  const f = fakeFetch([['generativelanguage', () => status(400, { error: { message: 'bad key' } })]]);
  const g = createGemini({ apiKey: 'k', models: ['main'], fetchFn: f, sleep: noSleep, log: quiet });
  await assert.rejects(g.generate('x'), /Gemini error: bad key/);
  assert.equal(f.calls.length, 1);
});

test('parseJSON tolerates code fences and stray text', () => {
  assert.deepEqual(parseJSON('```json\n{"a":{"b":1}}\n```'), { a: { b: 1 } });
  assert.throws(() => parseJSON('no json here'), /unexpected AI reply/);
});
