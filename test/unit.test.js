import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMarkdown, parsePaste, resolveSource, fingerprint, isDuplicate, sentences, cleanTitle, makeCard } from '../js/parse.js';
import { toCasual, politeLeft } from '../js/tone.js';
import { order, pick, flashCard, mixNews } from '../js/source.js';
import { parseFeed, merge, cleanHeadline, parseLink } from '../js/headlines.js';
import { problems, twin, PREFIX } from '../tools/card-rules.mjs';
import { arabic, contains, strayNumbers } from '../tools/page-text.mjs';
import { roll, FRIENDS } from '../js/lucky.js';
import { sift } from '../tools/make-cards.mjs';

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
test('同梱カードは、決まりどおりで重ならない', () => {
  for (const n of Object.keys(PREFIX)) {
    const p = pack(n);
    p.forEach((c, i) => {
      assert.equal(c.id, `${PREFIX[n]}-${String(i + 1).padStart(3, '0')}`);
      assert.deepEqual(problems(n, c), [], c.id);
      assert.equal(twin(c, p.slice(0, i), 0.95), undefined, c.id);
    });
  }
});
test('英文の「!」「?」の後ろのすき間は消えない', () => {
  assert.equal(sentences('B: Not at all! Say cheese! OK').join(''), 'B: Not at all! Say cheese! OK');
});
test('貼り付けから、GASのURLと合言葉を見つける', () => {
  const url = 'https://script.google.com/macros/s/AKfycbTEST_abc-0123456789abcdef0123456789abcdef/exec', key = '0f'.repeat(16);
  assert.deepEqual(parseLink(`合言葉：${key}\nURL ${url}`), { url, key });
  assert.deepEqual(parseLink(`${url}\n${key}`), { url, key });
  assert.throws(() => parseLink(url), /合言葉/);
  assert.throws(() => parseLink(key + ' https://script.google.com/macros/s/AKfycbTEST/dev'), /URL/);
});
test('おさんぽ仲間は、続けては出ず、15枚以内に必ず出る', () => {
  let miss = 0, hits = 0, worst = 0; const ranks = { 1: 0, 2: 0, 3: 0 };
  for (let i = 0; i < 40000; i++) {
    const f = roll(miss);
    if (f) { assert.ok(miss >= 2); hits++; ranks[f.rank]++; worst = Math.max(worst, miss + 1); miss = 0; } else miss++;
  }
  assert.ok(worst <= 15 && 40000 / hits > 6 && 40000 / hits < 10, `${40000 / hits}枚に1回、最長${worst}`);
  assert.ok(ranks[1] > ranks[2] && ranks[2] > ranks[3] && ranks[3] > 0);
  assert.equal(new Set(FRIENDS.map((f) => f.em)).size, FRIENDS.length);
});
test('条文の漢数字と、カードの数字を比べられる', () => {
  const t = '使用者は、労働時間が六時間を超える場合においては少くとも四十五分、百分の二十五以上、千五百円';
  assert.equal(arabic('百分の二十五 千五百 二〇二六'), '100分の25 1500 2026');
  assert.ok(contains(t, '6時間を超える場合'));
  assert.deepEqual(strayNumbers(t, '6時間を超えたら45分。1,500円で100分の25'), []);
  assert.deepEqual(strayNumbers(t, '8時間なら5分'), ['8', '5']);
});
test('Geminiのカードは、間違い・重複・敬語・根拠なしを落とす', async () => {
  const src = { name: '労働基準法 第三十四条', url: 'https://laws.e-gov.go.jp/law/322AC0000000049#Mp-At_34', full: '使用者は、労働時間が六時間を超える場合においては少くとも四十五分、八時間を超える場合においては少くとも一時間の休憩時間を労働時間の途中に与えなければならない。', text: '' };
  const good = { title: '休憩は6時間を超えたら45分', summary: '8時間を超えたら、1時間必要だよ。', detail: '## 覚えるポイント\\n・6時間を超えたら45分\\n・8時間を超えたら1時間\\n\\n## ひっかけ注意\\n休憩は、労働時間の途中に与えるよ。', evidence: ['六時間を超える場合', '労働時間の途中に与えなければならない'] };
  const raw = [good, { ...good, title: '休憩は10分でもいい', summary: '10分だよ。' }, { ...good, title: '根拠を作ったカード', evidence: ['休憩は不要とする', '労働時間の途中'] }, { ...good, title: '敬語のカードはだめ', summary: '1時間必要です。' }, good, { ...good, title: '校閲で落ちるカード' }, null, {}];
  const log = console.log; console.log = () => {};
  const out = await sift('sharoshi', raw.filter(Boolean), [], src, async () => [{ i: 0, ok: true }, { i: 1, ok: false, reason: '' }]);
  console.log = log;
  assert.deepEqual(out.map((c) => c.title), ['休憩は6時間を超えたら45分']);
  assert.equal(out[0].sourceName, src.name);
  assert.match(out[0].detail, /\n\n## ひっかけ注意\n/);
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

const item = (t, s, d, more = '') => `<item><title>${t} - ${s}</title><link>https://news.google.com/rss/articles/${encodeURIComponent(t)}?oc=5</link><pubDate>${d}</pubDate><description>${more}</description><source url="https://example.jp">${s}</source></item>`;
test('RSSから見出し・媒体・時刻・ほかの見出しを写す', () => {
  const li = (t, s) => `&lt;li&gt;&lt;a href="https://x.jp" target="_blank"&gt;${t}&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;${s}&lt;/font&gt;&lt;/li&gt;`;
  const xml = item('A&amp;B社、来年4月に新工場を建設へ', '例新聞', 'Wed, 30 Dec 2026 01:05:00 GMT', `&lt;ol&gt;${li('A&amp;amp;B社、来年4月に新工場を建設へ', '例新聞')}${li('工場建設で地元に500人の雇用', '例テレビ')}&lt;/ol&gt;`)
    + item('きょうの占い', '例新聞', 'Wed, 30 Dec 2026 01:05:00 GMT');
  const [h, ...none] = parseFeed(xml, 'business');
  assert.equal(none.length, 0);
  assert.equal(h.title, 'A&B社、来年4月に新工場を建設へ');
  assert.deepEqual(h.more, [{ title: '工場建設で地元に500人の雇用', source: '例テレビ' }]);
  const c = flashCard(h);
  assert.deepEqual([c.date, c.time, c.sourceName], ['2026-12-30', '10:05', '例新聞']);
  assert.equal(cleanHeadline('事件の記憶をたどる特集記事 | BSSニュース | BSS山陰放送 (1ページ)', 'TBS'), '事件の記憶をたどる特集記事');
  assert.equal(cleanHeadline('次世代機で空気を変えられるか：2026年のアキバ（後編）（1/4 ページ） - ITmedia PC USER', 'ITmedia'), '次世代機で空気を変えられるか：2026年のアキバ（後編）');
  assert.equal(cleanHeadline('円相場の推移 - 東京円、162円台半ば - 写真・画像(1/1)', '例'), '円相場の推移 - 東京円、162円台半ば');
  assert.equal(cleanHeadline('全国の300人に聞いた人気ランキング（1/3） | 例サイト', '例'), '全国の300人に聞いた人気ランキング');
  assert.equal(cleanHeadline('架空高校が初戦を突破（2回戦）', '例'), '架空高校が初戦を突破（2回戦）');
});
test('見出しは、3日より前と同じ話題を外し、前からのIDを残す', () => {
  const now = Date.parse('2026-12-30T12:00:00Z'), h = (id, title, at) => ({ id, title, at, genre: 'nation' });
  const out = merge([h('a', '東京で初雪を観測、平年より4日早い', '2026-12-30T01:00:00Z'), h('z', '古いニュースの見出しです', '2026-12-26T01:00:00Z')],
    [h('b', '東京で初雪を観測、平年より4日早く', '2026-12-30T02:00:00Z'), h('c', '高速道路の渋滞がピークに', '2026-12-30T03:00:00Z')], now);
  assert.deepEqual(out.map((x) => x.id), ['c', 'a']);
});
test('ニュースは同じジャンルが続かず、解説カードがはさまり、1枚も減らない', () => {
  const f = Array.from({ length: 40 }, (_, i) => ({ id: 'f' + i, category: 'flash', genre: ['nation', 'nation', 'sports', 'world'][i % 4], createdAt: `2026-12-30T${String(i % 24).padStart(2, '0')}:00:00Z` }));
  const out = mixNews(f, news.filter((c) => c.category === 'news'));
  assert.equal(new Set(out.map((c) => c.id)).size, 43);
  assert.equal(out[4].category, 'news');
  const g = out.filter((c) => c.genre).map((c) => c.genre);
  assert.ok(g.slice(0, 20).every((x, i) => x !== g[i - 1]));
});
