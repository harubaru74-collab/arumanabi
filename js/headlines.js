// ニュースタブの見出し。自分専用のGAS（gas/NewsRelay.gs）から、このスマホにだけ届く。
// 見出しの言葉は変えず、整える・まとめる・古いものを外すだけ。AIは使わない。
import * as db from './store.js';
import { bigrams, dice, hash } from './parse.js';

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


/** 貼り付けられた文章から、GASのURLと合言葉を見つける。順番や余分な文字は気にしない */
export function parseLink(text) {
  const url = text.match(/https:\/\/script\.google\.com\/(?:a\/)?macros\/[\w./-]+?\/exec/)?.[0];
  const key = text.replace(/https?:\/\/\S+/g, ' ').match(/(?<![\da-f])[\da-f]{32}(?![\da-f])/)?.[0];
  if (!url) throw new Error('URLが見つからなかったよ。「https://script.google.com/」で始まって「/exec」で終わるものを貼ってね');
  if (!key) throw new Error('合言葉が見つからなかったよ。setup を実行したときのログに出た、32文字の英数字だよ');
  return { url, key };
}
async function ask({ url, key }) {
  const r = await fetch(`${url}?key=${key}`, { signal: AbortSignal.timeout(30000) });
  const d = await r.json();
  if (d.error === 'key') throw Object.assign(new Error('合言葉がちがうみたい。もう一度コピーしてみてね'), { told: true });
  const items = Object.entries(d.feeds).flatMap(([genre, xml]) => parseFeed(xml, genre));
  if (!items.length) throw Object.assign(new Error('つながったけど、見出しが0本だったよ。少し時間をおいて試してね'), { told: true });
  return items;
}
export const linked = () => db.get('newsLink');
/** つないで、届いたら覚える。URLと合言葉はこのスマホの中だけに置き、バックアップにも入れない */
export async function connect(text) {
  const link = parseLink(text);
  let items;
  try { items = await ask(link); } catch (e) {
    throw e.told ? e : new Error('つながらなかったよ。デプロイの「アクセスできるユーザー」が「全員」になっているか見てみてね');
  }
  await db.set('newsLink', link); await db.set('headlines', items);
  return items.length;
}
export const disconnect = () => Promise.all([db.set('newsLink', null), db.set('headlines', [])]);
/** 新しい見出しを取りに行く。だめなら、前に届いた分を出す */
export async function load() {
  const link = await linked(), old = (await db.get('headlines')) || [];
  if (!link) return { state: 'unset', items: [] };
  try {
    const items = merge(old, await ask(link), Date.now());
    await db.set('headlines', items);
    return { state: 'ok', items };
  } catch { return { state: 'old', items: merge(old, [], Date.now()) }; }
}
