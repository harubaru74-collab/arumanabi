import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMarkdown, parsePaste, resolveSource, fingerprint, isDuplicate, sentences, cleanTitle, makeCard } from '../js/parse.js';
import { toCasual, politeLeft } from '../js/tone.js';
import { order, pick } from '../js/source.js';

const md = (f) => fs.readFileSync(new URL(`fixtures/${f}`, import.meta.url), 'utf8');
const pack = (n) => JSON.parse(fs.readFileSync(new URL(`../data/${n}.json`, import.meta.url)));
const labor = parseMarkdown(md('roumu-news-2026-12-30.md'), 'labor', '2026-12-30');
const news = parseMarkdown(md('daily-news-topics-2026-12-30.md'), 'news', '2026-12-30');

test('原稿がトピックごとのカードになる', () => {
  assert.equal(labor.length, 6);
  assert.equal(news.length, 4);
  assert.deepEqual(news.map((c) => c.category), ['news', 'news', 'ai', 'news']);
  assert.equal(labor[1].title, '専業主婦など国民年金「第3号」厚労省が縮小に向け検討開始');
  for (const c of [...labor, ...news]) assert.doesNotMatch(c.title + c.summary + c.detail, /\*\*|\]\(|\|/);
});
test('PQC表記にそろい、POCが残らない', () => {
  assert.match(news[2].summary + news[2].detail, /耐量子暗号（PQC）/);
  const c = makeCard({ id: 'x', category: 'ai', title: 't', summary: '耐量子暗号（POC）だよ。', detail: '', date: '2026-01-01' });
  assert.equal(c.summary, '耐量子暗号（PQC）だよ。');
});
test('出典は元記事名になり、切れるリンクは検索に回す', () => {
  assert.equal(labor[1].sourceUrl, 'https://news.ntv.co.jp/category/society/aa2d9a251a9d45feb49fa7ae43e8022e');
  assert.match(news[0].sourceName, /大和総研/);
  assert.equal(news[0].sourceKind, 'search');
  assert.equal(resolveSource('A社「記事」', 'https://example.com/a').kind, 'search');
  assert.equal(resolveSource('A社「記事」', 'https://jinjibu.jp/').kind, 'search');
  assert.equal(resolveSource('', 'https://example.com/a'), null);
});
test('見出しの番号だけ外し、中身の数字は残す', () => {
  assert.equal(cleanTitle('① 100日後に最高の上司に（全国・全業種）'), '100日後に最高の上司に');
  assert.equal(cleanTitle('9月から始まる制度'), '9月から始まる制度');
  assert.equal(cleanTitle('3. 47都道府県で出そろう'), '47都道府県で出そろう');
});
test('同じ話題は重複、続報は別カード', () => {
  const again = { ...labor[1], title: '専業主婦など国民年金「第3号」縮小に向け厚労省が検討本格化' };
  assert.ok(isDuplicate(fingerprint(labor[1]), fingerprint(again)));
  const follow = { ...labor[1], sourceUrl: 'https://news.example.jp/2', summary: '与党の部会が、廃止時期を示す法案の骨子をまとめたよ。', detail: '施行は段階的に行い、対象年齢ごとに経過措置を置く方針だよ。' };
  assert.ok(!isDuplicate(fingerprint(labor[1]), fingerprint(follow)));
  assert.ok(!isDuplicate(fingerprint(labor[1]), fingerprint(labor[2])));
});
test('タメ口にそろえ、引用と数字は変えない', () => {
  const t = (a, b) => assert.equal(toCasual(a), b);
  t('対象になります。', '対象になるよ。'); t('できませんでした。', 'できなかったよ。'); t('休みましょう。', '休もうね。');
  t('求められますが、難しいです。', '求められるけど、難しいよ。'); t('向かいます。', '向かうよ。');
  t('「不正です。」と言いました。', '「不正です。」と言ったよ。');
  t('12.5%増え、3,029品目です。', '12.5%増え、3,029品目だよ。');
  for (const c of [...labor, ...news]) assert.deepEqual(politeLeft(c.summary + '\n' + c.detail), [], c.title);
});
test('文は引用の途中で切れない', () => {
  assert.deepEqual(sentences('「高い。困る」という声。次の文。'), ['「高い。困る」という声。', '次の文。']);
});
test('貼り付けは50文字未満でエラー、最大12枚', () => {
  assert.throws(() => parsePaste('短い文', 'labor', '2026-12-30', 1), /50文字/);
  const long = Array.from({ length: 30 }, (_, i) => `第${i}段落。` + 'これは長めの文章だよ。'.repeat(18)).join('\n\n');
  const cards = parsePaste(long, 'news', '2026-12-30', 1);
  assert.equal(cards.length, 12);
  assert.match(cards.at(-1).detail, /第29段落/);
});
test('並びは同じ日なら変わらず、翌日は変わる', () => {
  const list = [...labor, ...news], ids = (d) => order(list, d).map((c) => c.id).join();
  assert.equal(ids('2026-12-30'), order([...list].reverse(), '2026-12-30').map((c) => c.id).join());
  assert.notEqual(ids('2026-12-30'), ids('2026-12-31'));
});
test('英語カードの例文は、見出しと別の会話になっている', () => {
  const n = (s) => s.toLowerCase().replace(/[^a-z' ]/g, '').trim();
  for (const c of pack('english')) {
    const talk = c.detail.split('## コツ')[0];
    assert.ok(!n(talk).includes(n(c.title)), c.title);
    assert.match(talk, /^A: .+$/m); assert.match(talk, /^B: .+$/m);
  }
});
test('同梱カードはタメ口で、IDが重ならない', () => {
  for (const n of ['english', 'fitness', 'sharoshi']) {
    const p = pack(n);
    assert.equal(new Set(p.map((c) => c.id)).size, p.length);
    for (const c of p) {
      const t = (c.summary + '\n' + c.detail).replace(/^（.*）$/gm, '');
      assert.deepEqual(politeLeft(t), [], c.title);
      if (n === 'sharoshi') assert.ok(c.sourceUrl && c.evidence.length, c.title);
    }
  }
});
test('同梱カードは決まった形で、見出しが重ならない', () => {
  const max = { english: 420, fitness: 240, sharoshi: 520 }, pre = { english: 'en', fitness: 'fit', sharoshi: 'sr' };
  for (const n of Object.keys(max)) {
    const p = pack(n);
    assert.equal(new Set(p.map((c) => c.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))).size, p.length, n);
    p.forEach((c, i) => {
      assert.equal(c.id, `${pre[n]}-${String(i + 1).padStart(3, '0')}`);
      assert.ok(c.title && c.summary && c.detail && c.detail.length <= max[n], `${c.id} ${c.detail?.length}字`);
      if (n === 'sharoshi') assert.match(new URL(c.sourceUrl).hostname, /\.(go\.jp|or\.jp)$/, c.id);
    });
  }
});
test('ひと回りしたあとに足したカードは、復習より先に新作で出る', () => {
  const l = (n) => Array.from({ length: n }, (_, i) => ({ id: 'c' + (i + 1) }));
  const show = (r) => r.out.map((o) => o.card.id + (o.round ? '#' + o.round : '')).join();
  let r = pick(l(3), { at: 0, round: 0, seen: [] }, 2);
  assert.equal(show(r), 'c1,c2');
  r = pick(l(3), r.st, 2); assert.equal(show(r), 'c3,c1#1');
  r = pick(l(5), r.st, 3); assert.equal(show(r), 'c4,c5,c2#1');
  r = pick(l(5), r.st, 4); assert.equal(show(r), 'c3#1,c4#1,c5#1,c1#2');
  // 以前の形の記録（round 0 で最後まで配り終えたところ）からも、復習に入れる
  assert.equal(show(pick(l(3), { at: 3, round: 0, seen: ['c1', 'c2', 'c3'] }, 1)), 'c1#1');
});
