// 出典ページの本文を、照合できる形で読む。カード作りと、出典の確認の両方で使う。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const DIGIT = '〇一二三四五六七八九';
const UNIT = { 十: 10, 百: 100, 千: 1000 };
const kanjiNumber = (s) => {
  if (/^[〇一二三四五六七八九]+$/.test(s)) return [...s].map((c) => DIGIT.indexOf(c)).join('');
  let sum = 0, n = 0;
  for (const c of s) { if (UNIT[c]) { sum += (n || 1) * UNIT[c]; n = 0; } else n = DIGIT.indexOf(c); }
  return String(sum + n);
};
/** 条文の「八時間」「百分の二十五」を、カードと同じ数字にそろえる */
export const arabic = (s) => s.replace(/[〇一二三四五六七八九十百千]+/g, kanjiNumber);
export const tight = (s) => s.normalize('NFKC').replace(/[\s,、，]/g, '');

const curl = (url, ...opt) => execFileSync('curl', ['-sSfL', '--retry', '2', '-m', '40', '-A', 'Mozilla/5.0', ...opt, url], { maxBuffer: 64e6 });
const unescape = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const strip = (x) => unescape(x.replace(/<[^>]+>/g, ' ')).replace(/[ \t　]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

// ---- 法律の条文（e-Gov法令API） ---------------------------------------
const laws = new Map();
export function law(id) {
  if (!laws.has(id)) {
    const main = curl(`https://laws.e-gov.go.jp/api/1/lawdata/${id}`).toString().match(/<MainProvision[\s\S]*?<\/MainProvision>/)?.[0] || '';
    const arts = new Map();
    let ch = '';
    for (const m of main.matchAll(/<ChapterTitle>([\s\S]*?)<\/ChapterTitle>|<Article [^>]*?Num="([^"]+)"[^>]*>([\s\S]*?)<\/Article>/g)) {
      if (m[1] !== undefined) { ch = strip(m[1]); continue; }
      const body = m[3].replace(/<(ParagraphNum|ItemTitle)>([^<]*)<\/\1>/g, '\n$2 ').replace(/<\/(ArticleCaption|ArticleTitle)>/g, '\n');
      arts.set(m[2], { num: m[2], chapter: ch, title: strip(m[3].match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/)?.[1] || ''), text: strip(body) });
    }
    laws.set(id, arts);
  }
  return laws.get(id);
}
export const lawUrl = (id, num) => `https://laws.e-gov.go.jp/law/${id}#Mp-At_${num}`;

// ---- 公式ページ -------------------------------------------------------
const pages = new Map();
export function pageText(url) {
  const m = url.match(/^https:\/\/laws\.e-gov\.go\.jp\/law\/(\w+)#.*At_(\w+)$/);
  if (m) {
    const a = law(m[1]).get(m[2]);
    if (!a) throw new Error('条文が見つからない');
    return a.text;
  }
  if (pages.has(url)) return pages.get(url);
  let text;
  if (url.endsWith('.pdf')) {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'src-')), 'page.pdf');
    fs.writeFileSync(f, curl(url));
    text = execFileSync('pdftotext', ['-layout', f, '-']).toString();
    fs.rmSync(path.dirname(f), { recursive: true });
  } else {
    const buf = curl(url);
    let html = buf.toString('utf8');
    if (/charset=["']?shift_jis/i.test(html)) html = new TextDecoder('shift_jis').decode(buf);
    text = strip(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''));
  }
  pages.set(url, text);
  return text;
}
/** メニューなどを除いた、読みたい部分だけ */
export function mainText(url) {
  const t = pageText(url);
  const from = t.search(/本文ここから|詳しく解説/), to = t.search(/本文ここまで|このページに関するお問い合わせ|関連リンク/);
  return t.slice(from > 0 ? (t.indexOf('詳しく解説') === from ? Math.max(0, from - 900) : from) : 0, to > from + 200 ? to : undefined).slice(0, 6000);
}
/** 言葉が本文にあるか。漢数字の条文とも比べられる */
export const contains = (text, s) => tight(text).includes(tight(s)) || arabic(tight(text)).includes(arabic(tight(s)));
/** カードの数字のうち、本文に無いもの */
export function strayNumbers(text, card) {
  const src = new Set([...tight(text).matchAll(/\d+(?:\.\d+)?/g), ...arabic(tight(text)).matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]));
  return [...new Set([...tight(card).matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]))].filter((n) => !src.has(n));
}
