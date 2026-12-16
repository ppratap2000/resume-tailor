/* Word (.docx) to plain text, no libraries: a .docx is a zip and the text is in word/document.xml.
   The zip is opened with the built-in DecompressionStream, so the Worker needs no npm dependencies.
   Bullet and numbered paragraphs become "- " lines, which the resume parser understands. */

export async function docxText(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a valid .docx');
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    if (name === 'word/document.xml') {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      let xml;
      if (method === 0) xml = new TextDecoder().decode(data);
      else if (method === 8) xml = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      else throw new Error('unsupported compression');
      return xmlToText(xml);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('no document text found');
}
export function xmlToText(xml) {
  const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
  const lines = [];
  for (const [para] of xml.matchAll(/<w:p(?=[\s>])[\s\S]*?<\/w:p>/g)) {
    let t = '';
    for (const m of para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) t += m[1] !== undefined ? dec(m[1]) : m[0] === '<w:tab/>' ? ' ' : '\n';
    t = t.replace(/[ \t]+/g, ' ').trim();
    const isList = /<w:numPr>/.test(para) || /<w:pStyle w:val="[^"]*(List|Bullet)[^"]*"/i.test(para);
    if (t && isList && !/^[-•*▪●]/.test(t)) t = '- ' + t;
    lines.push(t);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
