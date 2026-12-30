// 社労士カードの数字が、出典ページの本文に本当に書かれているかを確かめる。
// 使い方: node tools/verify-sources.mjs [最近の枚数]   （PDFの確認には pdftotext が必要）
import fs from 'node:fs';
import { pageText, contains } from './page-text.mjs';

const all = JSON.parse(fs.readFileSync(new URL('../data/sharoshi.json', import.meta.url)));
const cards = process.argv[2] ? all.slice(-process.argv[2]) : all;
let bad = 0;
for (const c of cards) {
  let text;
  try { text = pageText(c.sourceUrl); } catch { bad++; console.log(`❌ ${c.id} 出典を開けない: ${c.sourceUrl}`); continue; }
  const miss = c.evidence.filter((e) => !contains(text, e));
  if (miss.length) { bad++; console.log(`❌ ${c.id} ${c.title}\n   見つからない: ${miss.join(' / ')}`); }
}
console.log(bad ? `${bad}件に要確認あり` : `✅ ${cards.length}件すべて、出典の本文と一致`);
process.exit(bad ? 1 : 0);
