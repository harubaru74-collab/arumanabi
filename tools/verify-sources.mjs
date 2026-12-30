// 社労士カードの数字が、出典ページの本文に本当に書かれているかを確かめる。
// 使い方: node tools/verify-sources.mjs   （PDFの確認には pdftotext が必要）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const cards = JSON.parse(fs.readFileSync(new URL('../data/sharoshi.json', import.meta.url)));
const tight = (s) => s.normalize('NFKC').replace(/[\s,、，]/g, '');
const cache = new Map();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-'));

function pageText(url) {
  if (cache.has(url)) return cache.get(url);
  const f = path.join(dir, 'page');
  execFileSync('curl', ['-sSfL', '-m', '40', '-o', f, url]);
  let text;
  if (url.endsWith('.pdf')) text = execFileSync('pdftotext', ['-layout', f, '-']).toString();
  else {
    const buf = fs.readFileSync(f);
    let html = buf.toString('utf8');
    if (/charset=["']?shift_jis/i.test(html)) html = new TextDecoder('shift_jis').decode(buf);
    text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  }
  cache.set(url, tight(text));
  return cache.get(url);
}

let bad = 0;
for (const c of cards) {
  let text;
  try { text = pageText(c.sourceUrl); } catch (e) { bad++; console.log(`❌ ${c.id} 出典を開けない: ${c.sourceUrl}`); continue; }
  const miss = c.evidence.filter((e) => !text.includes(tight(e)));
  if (miss.length) { bad++; console.log(`❌ ${c.id} ${c.title}\n   見つからない: ${miss.join(' / ')}`); }
}
console.log(bad ? `${bad}件に要確認あり` : `✅ ${cards.length}件すべて、出典の本文と一致`);
fs.rmSync(dir, { recursive: true });
process.exit(bad ? 1 : 0);
