/* Resume Tailor core: the domain logic shared by all three runtimes.
   Pure ES modules with no dependencies, so the same code runs in the browser (web app),
   in Node (GitHub Actions runner) and in Cloudflare Workers (Telegram relay). */
export { DICT, SYN, has, keywords } from './ats/keywords.js';
export { kwScore, audit, total } from './ats/score.js';
export { factsText, analysePrompt, tailorPrompt, EXTRACT } from './ai/prompts.js';
export { normUrl, jobKey } from './jobs/url.js';
export { readPage } from './jobs/reader.js';
export { HEADS, parseResume } from './resume/parse.js';
export { clean, fileNameFor, linkOf } from './resume/files.js';
export { THEMES, TEMPLATE_IDS, DEFAULT_TEMPLATE, getTemplate } from './templates/index.js';
export { buildPdf } from './render/pdf.js';
export { buildDocx } from './render/docx.js';
export { FORMATS, exportKeyboard, parseExportButton, editLink } from './bot/buttons.js';
