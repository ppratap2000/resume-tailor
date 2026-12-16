/* Resume text -> file bytes in Node: PDF with pdfmake, Word with JSZip. Layout comes from core. */
import { createRequire } from 'node:module';
import { buildPdf, buildDocx, fileNameFor, FORMATS } from '../../core/index.js';

const require = createRequire(import.meta.url);
const pdfMake = require('pdfmake/build/pdfmake');
const vfs = require('pdfmake/build/vfs_fonts');
pdfMake.vfs = vfs.pdfMake ? vfs.pdfMake.vfs : vfs;
const JSZip = require('jszip');

export async function renderResume(text, template, format) {
  const data = format === 'doc'
    ? await buildDocx(text, JSZip, template).generateAsync({ type: 'nodebuffer' })
    : await new Promise((resolve, reject) => {
      try { pdfMake.createPdf(buildPdf(text, template)).getBuffer(b => resolve(Buffer.from(b))); } catch (e) { reject(e); }
    });
  return data;
}

export const exportFileName = (text, company, format) => fileNameFor(text, company, (FORMATS[format] || FORMATS.pdf).ext);
