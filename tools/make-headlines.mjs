// ニュースタブの見出し集め。GitHub Actionsから動かす。AIは使わず、RSSの見出し・媒体名・時刻・リンクだけを写す。
// 使い方: node tools/make-headlines.mjs [--dry]
import fs from 'node:fs';
import { bigrams, dice, hash } from '../js/parse.js';

const FILE = new URL('../data/headlines.json', import.meta.url);
export const TOPICS = { nation: 'NATION', world: 'WORLD', business: 'BUSINESS', tech: 'TECHNOLOGY', science: 'SCIENCE', health: 'HEALTH', entame: 'ENTERTAINMENT', sports: 'SPORTS' };
const feedUrl = (t) => `https://news.google.com/rss/headlines/section/topic/${t}?hl=ja&gl=JP&ceid=JP:ja`;
const KEEP_DAYS = 3, MAX = 500;
const NG = /占い|運勢|【PR】|PR TIMES|プレゼントキャンペーン|サプリメント.*(新登場|新発売)|Vietnam\.vn/;
// 末尾に付くページ数、写真ページの印、掲載日
const TAIL = /\s*(?:[-－]\s*写真・画像\s*[（(]\d+\s*[/／]\s*\d+[）)]|[（(\[［](?:写真・画像|写真特集)?\s*\d+(?:\s*[/／]\s*\d+)?\s*(?:ページ目?|枚目)?[）)\]］]|[|｜]\s*Page\s*\d+|[（(]\d{4}年\d+月\d+日掲載[）)])\s*$/i;

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const tag = (x, name) => decode(x.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))?.[1] || '').trim();

/** 見出しの後ろに付く媒体名やページ数だけを外す。言葉は変えない */
export function cleanHeadline(title, source) {
  let t = title.replace(/\s+/g, ' ').trim();
  if (source && t.endsWith(` - ${source}`)) t = t.slice(0, -source.length - 3);
  t = t.replace(/([）)])\s+-\s+[^-]{2,20}$/, (all, p, i) => (TAIL.test(t.slice(0, i + 1)) ? p : all));
  const trim = (x) => { while (TAIL.test(x)) x = x.replace(TAIL, ''); return x.trim(); };
  t = trim(t);
  const cut = trim(t.replace(/\s+[|｜]\s.*$/, ''));
  return cut.length >= 12 ? cut : t;
}
const similar = (a, b) => dice(a, b) >= 0.6;

export function parseFeed(xml, genre) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
    const source = tag(x, 'source'), title = cleanHeadline(tag(x, 'title'), source), url = tag(x, 'link'), at = new Date(tag(x, 'pubDate'));
    if (!title || !source || !/^https:\/\//.test(url) || isNaN(at) || NG.test(title + source)) return null;
    // 説明欄には、同じ出来事を伝えるほかの媒体の見出しが並んでいる
    const seen = [bigrams(title)], more = [];
    for (const [, t, s] of tag(x, 'description').matchAll(/<li>\s*<a[^>]*>([\s\S]*?)<\/a>[\s\S]*?<font[^>]*>([\s\S]*?)<\/font>/g)) {
      const src = decode(s).trim(), head = cleanHeadline(decode(t), src), g = bigrams(head);
      if (!head || head.length > 50 || NG.test(head) || seen.some((o) => similar(o, g))) continue;
      seen.push(g); more.push({ title: head, source: src });
      if (more.length === 2) break; // 1枚を1画面に収めて、テンポよくめくれるようにする
    }
    return { id: 'fl:' + hash(title).toString(36), genre, title, source, url, at: at.toISOString(), more };
  }).filter(Boolean);
}

/** 前回までの分に足して、古いものと同じ話題を外す。前からあるカードを優先し、IDを変えない */
export function merge(old, fresh, now) {
  const since = now - KEEP_DAYS * 864e5, out = [], prints = [];
  for (const h of [...old, ...fresh]) {
    const t = Date.parse(h.at);
    if (t < since || t > now + 36e5) continue;
    const g = bigrams(h.title);
    if (out.some((o) => o.id === h.id) || prints.some((p) => similar(p, g))) continue;
    out.push(h); prints.push(g);
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MAX);
}

async function main() {
  const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)).items : [];
  const fresh = [];
  let failed = 0;
  for (const [genre, topic] of Object.entries(TOPICS)) {
    try {
      const r = await fetch(feedUrl(topic), { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(r.status);
      const got = parseFeed(await r.text(), genre);
      if (!got.length) throw new Error('見出しが0件');
      fresh.push(...got);
      console.log(`✅ ${genre} ${got.length}件`);
    } catch (e) { failed++; console.log(`❌ ${genre}: ${e.message}`); }
  }
  // 全部だめなときは、前回の見出しを残したまま失敗にして気づけるようにする
  if (failed === Object.keys(TOPICS).length) process.exit(1);
  const items = merge(old, fresh, Date.now());
  console.log(`合計 ${items.length}件`);
  if (process.argv.includes('--dry')) console.log(JSON.stringify(items.slice(0, 5), null, 1));
  else fs.writeFileSync(FILE, `{"items":[\n${items.map((h) => JSON.stringify(h)).join(',\n')}\n]}\n`);
}
if (process.argv[1]?.endsWith('make-headlines.mjs')) await main();
