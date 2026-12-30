// 同梱カードの決まり。自動で作るときと、テストの両方で同じものを使う。
import { politeLeft } from '../js/tone.js';

export const PREFIX = { english: 'en', sharoshi: 'sr', ai: 'ai', fitness: 'fit' };
const MAX = { english: 420, sharoshi: 520, ai: 420, fitness: 240 };
const norm = (s) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
const words = (s) => s.toLowerCase().replace(/[^a-z' ]/g, '').trim();
const grams = (s) => { const t = norm(s); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };

/** 決まりに合わないところを言葉で返す。空なら合格 */
export function problems(pack, c) {
  const out = [], bad = (ok, why) => ok || out.push(why);
  for (const k of ['title', 'summary', 'detail']) if (typeof c[k] !== 'string' || !c[k].trim()) return [`${k}が空`];
  const all = `${c.title}\n${c.summary}\n${c.detail}`;
  bad(c.title.length <= 60, '見出しが長い');
  bad(c.summary.length <= 90, '要約が長い');
  bad(c.detail.length <= MAX[pack], `本文が長い（${c.detail.length}字）`);
  bad(!/\*\*|https?:|<|\]\(/.test(all), '余計な記号');
  bad(!politeLeft(`${c.summary}\n${c.detail}`.replace(/^（.*）$/gm, '')).length, '敬語がある');
  bad(!/(だぜ|だな。|マジ|やねん|やで。|やね。)/.test(all), '口調がちがう');
  if (c.fixed) bad(/^\d{4}-\d\d-\d\d$/.test(c.fixed.date) && c.fixed.note?.length > 9 && c.fixed.note.length <= 120 && !politeLeft(c.fixed.note.replace(/「[^」]*」/g, '')).length, '訂正の書き方がちがう');
  if (pack === 'english') {
    const talk = c.detail.split('## コツ')[0];
    bad(/^[\x20-\x7e’]+$/.test(c.title), '見出しが英語でない');
    bad(/^## ミニ会話\nA: [\x20-\x7e’]+\n（.+）\nB: [\x20-\x7e’]+\n（.+）\n\n## コツ\n.+$/.test(c.detail), '会話の形がちがう');
    bad(!/\b(let us|i am|it is|that is|do not|i will|we are|you are|i have to have)\b/i.test(c.title), '話し言葉でない');
    bad(!words(talk).includes(words(c.title)), '会話に見出しがそのまま入っている');
  }
  if (pack === 'sharoshi') {
    bad(/^## .+\n/.test(c.detail), '小見出しがない');
    bad(/\.(go\.jp|or\.jp)$/.test(URL.canParse(c.sourceUrl) ? new URL(c.sourceUrl).hostname : ''), '出典が公的なページでない');
    bad(c.sourceName && c.evidence?.length, '根拠がない');
  }
  if (pack === 'sharoshi') bad(!/(覚えよう|確認しよう|押さえよう|おさえよう)/.test(c.summary), '要約に答えがない');
  if (pack === 'ai') bad(/^## かんたんに言うと\n.+\n\n## 使ってみよう\n[^]*「.+」/.test(c.detail), '形がちがう');
  if (pack === 'ai') bad(!/\d/.test(all.normalize('NFKC')), '古くなる数字がある');
  return out;
}
/** 見出しが同じ、またはほとんど同じカードを返す */
export function twin(c, cards, limit = 0.75) {
  const g = grams(c.title), n = norm(c.title);
  return cards.find((o) => {
    if (norm(o.title) === n) return true;
    const h = grams(o.title), small = Math.min(g.size, h.size);
    return small >= 6 && [...g].filter((x) => h.has(x)).length / small >= limit;
  });
}
