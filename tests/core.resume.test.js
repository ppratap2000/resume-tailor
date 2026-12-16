import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResume, fileNameFor, clean, linkOf, normUrl, jobKey } from '../core/index.js';
import { RESUME } from './helpers/fixtures.js';

test('parseResume: header, sections, roles, skills and bullets', () => {
  const B = parseResume(RESUME), of = t => B.filter(b => b.t === t);
  assert.deepEqual(B.slice(0, 3).map(b => b.t), ['name', 'headline', 'contact']);
  assert.equal(B[0].v, 'Asha Verma');
  assert.deepEqual(B[2].v, ['asha.verma@example.com', '+91 98765 43210', 'linkedin.com/in/ashaverma', 'Pune']);
  assert.deepEqual(of('head').map(b => b.v), ['SUMMARY', 'SKILLS', 'EXPERIENCE', 'PROJECTS', 'EDUCATION']);
  assert.deepEqual(of('role')[0], { t: 'role', title: 'Senior Software Engineer', org: 'Finlytics', date: 'Jan 2022 – Present' });
  assert.deepEqual(of('role')[2], { t: 'role', title: 'Budget Bot', org: '', date: '2023' }, 'projects keep the whole name');
  assert.deepEqual(of('skill')[0], { t: 'skill', k: 'Languages', v: 'JavaScript, TypeScript, Python' });
  assert.equal(of('bullet').length, 4);
});

test('parseResume: accepts • and * bullets', () => {
  const B = parseResume('Name\nEXPERIENCE\n• one\n* two');
  assert.deepEqual(B.filter(b => b.t === 'bullet').map(b => b.v), ['one', 'two']);
});

test('fileNameFor: Name_Company.ext, safe characters only', () => {
  assert.equal(fileNameFor(RESUME, 'Acme & Co.', 'pdf'), 'Asha_Verma_Acme_Co.pdf');
  assert.equal(fileNameFor(RESUME, '', 'docx'), 'Asha_Verma_Company.docx');
  assert.equal(fileNameFor('', '', 'pdf'), 'Resume_Company.pdf');
  assert.equal(clean('Zoë  Müller'), 'Zoe_Muller');
});

test('linkOf: emails and profile links become links, plain text does not', () => {
  assert.equal(linkOf('a@b.com'), 'mailto:a@b.com');
  assert.equal(linkOf('linkedin.com/in/x'), 'https://linkedin.com/in/x');
  assert.equal(linkOf('https://github.com/x'), 'https://github.com/x');
  assert.equal(linkOf('Pune'), null);
  assert.equal(linkOf('+91 98765 43210'), null);
});

test('normUrl and jobKey: every LinkedIn link form maps to one job', () => {
  const forms = [
    'linkedin.com/jobs/view/frontend-engineer-at-acme-4012345678/?trk=abc',
    'https://www.linkedin.com/jobs/view/4012345678',
    'https://www.linkedin.com/jobs/search/?currentJobId=4012345678&geoId=102713980',
    'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678'
  ];
  for (const u of forms) {
    assert.equal(normUrl(u), 'https://www.linkedin.com/jobs/view/4012345678', u);
    assert.equal(jobKey(u), 'linkedin:4012345678', u);
  }
  assert.equal(jobKey('https://Jobs.Example.com/123/?utm_source=x#apply'), 'https://jobs.example.com/123');
  assert.equal(normUrl('example.com/careers/1'), 'https://example.com/careers/1');
});
