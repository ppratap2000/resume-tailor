import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keywords, has, kwScore, audit, total } from '../core/index.js';
import { RESUME, JD } from './helpers/fixtures.js';

test('keywords: known tech terms get weight 2, repeated JD phrases weight 1', () => {
  const k = keywords(JD), terms = Object.fromEntries(k.map(x => [x.t, x.w]));
  for (const t of ['react', 'typescript', 'next.js', 'aws', 'docker', 'ci/cd', 'graphql', 'kubernetes', 'redux', 'python']) assert.equal(terms[t], 2, t);
  assert.equal(terms.dashboards, 1);
  assert.ok(!('with' in terms) && !('experience' in terms), 'stop words are skipped');
});

test('has: matches synonyms and whole words only', () => {
  assert.ok(has('5 years with k8s', 'kubernetes'));
  assert.ok(has('Built in nodejs', 'node.js'));
  assert.ok(!has('reactive streams', 'react'));
  assert.ok(has('C# and .NET', 'c#'));
});

test('kwScore: weighted percentage with hits and misses', () => {
  const s = kwScore('react and aws', [{ t: 'react', w: 2 }, { t: 'aws', w: 2 }, { t: 'graphql', w: 2 }, { t: 'dashboards', w: 1 }]);
  assert.equal(s.pct, 57);
  assert.deepEqual(s.hits, ['react', 'aws']);
  assert.deepEqual(s.miss, ['graphql', 'dashboards']);
  assert.equal(kwScore('anything', []).pct, 0);
});

test('audit: finds contact details, sections, bullets with numbers', () => {
  const a = audit(RESUME);
  assert.ok(a.email && a.phone && a.li);
  assert.deepEqual(a.missSec, []);
  assert.equal(a.bullets, 4);
  assert.equal(a.nums, 3);
  assert.equal(a.odd, null);
});

test('total: score is 0-100 and improves when JD keywords are added truthfully', () => {
  const k = keywords(JD), before = total(RESUME, k), after = total(RESUME + '\nGraphQL, Kubernetes, mentoring', k);
  assert.ok(before.score >= 0 && before.score <= 100);
  assert.ok(after.score > before.score);
  assert.deepEqual(before.parts.map(p => p[2]), [50, 20, 15, 15], 'weights add up to 100');
});
