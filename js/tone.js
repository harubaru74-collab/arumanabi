// 文体をタメ口にそろえる。
// 事実を変えないため、AIは使わず「文末の活用」だけを機械的に置き換える。
// 「」『』の中（引用・発言例）は原文のまま残し、活用に自信がない語も触らない。

export const TONE_VERSION = 1;

const I_ROW = { い: ['う', 'って', 'わ'], き: ['く', 'い', 'か'], ぎ: ['ぐ', 'い', 'が'], し: ['す', 'し', 'さ'], ち: ['つ', 'っ', 'た'], に: ['ぬ', 'ん', 'な'], び: ['ぶ', 'ん', 'ば'], み: ['む', 'ん', 'ま'], り: ['る', 'っ', 'ら'] };
const KANJI = /[\u4e00-\u9fff々]/;
// 「漢字1字＋し」でもサ行五段（話す・示す…）になる語。それ以外の「〜し」は「する」とみなす
const GODAN_SHI = /(話|示|出|残|戻|増や|減ら|及ぼ|果た|促|生か|活か|押|渡|直|試|探|指|消|写|移|隠|崩|返|貸|外|回|過ご|見直|満た|起こ|もたら|明か|動か|落と|目指|繰り返|見逃|照ら|鳴ら|下|交わ|伸ば|こな)$/;
// 「〜き・り・み…」だけど一段活用の語
const ICHIDAN_I = /(でき|起き|生き|見|(?:^|[てでをがもは])み|過ぎ|すぎ|感じ|信じ|生じ|応じ|通じ|命じ|禁じ|用い|報い|率い|足り|借り|下り|降り|落ち|満ち|伸び|延び|浴び|帯び|着|(?:^|[がもはにとで])い|閉じ|試み|省み)$/;

/** 連用形（ますの前）から、辞書形・過去形・否定形を作る。分からなければ null */
export function conjugate(stem) {
  const last = stem.at(-1);
  const head = stem.slice(0, -1);
  if (!last) return null;
  if (/(て|で)い$/.test(stem)) return { dict: head + 'いる', past: head + 'いた', neg: head + 'いない' };
  if (/(て|で)き$/.test(stem) && !/(で)き$/.test(stem)) return { dict: head + 'くる', past: head + 'きた', neg: head + 'こない' };
  if (/(て|で)い?き$/.test(stem) && /いき$/.test(stem)) return { dict: head + 'く', past: head + 'った', neg: head + 'かない' };
  if (stem === 'あり' || /[はがもにでを、]あり$/.test(stem)) return { dict: head + 'る', past: head + 'った', neg: head.slice(0, -1) + 'ない' };
  if (last === 'し' && !GODAN_SHI.test(head)) return { dict: head + 'する', past: head + 'した', neg: head + 'しない' };
  if (/[言思行使払扱違伴合買会]い$/.test(stem)) return { dict: head + 'う', past: head + 'った', neg: head + 'わない' };
  if (/(向か|従|伴|補|失|負|狙|争|疑|誓|願|問|追|沿|揃|そろ|違|笑|整|賄|奪|担|養|救|競|誘|伺|もら|かな|しま|手伝|行な|おこな|とな|なら|まかな|あ|払|扱|支払|言|思|使)い$/.test(stem)) return { dict: head + 'う', past: head + 'った', neg: head + 'わない' };
  if (ICHIDAN_I.test(stem) || /[えけげせてでねへべめれ]$/.test(stem)) {
    // 「〜い」は、漢字1字＋いだと五段の可能性があるので触らない
    if (last === 'い' && KANJI.test(head.at(-1) || '') && !/(用|報|率)$/.test(head)) return null;
    return { dict: stem + 'る', past: stem + 'た', neg: stem + 'ない' };
  }
  if (KANJI.test(last)) return /[見出着得経]/.test(last) ? { dict: stem + 'る', past: stem + 'た', neg: stem + 'ない' } : null;
  const row = I_ROW[last];
  if (!row || last === 'い') return null;
  const past = { き: 'いた', ぎ: 'いだ', し: 'した', ち: 'った', り: 'った', び: 'んだ', み: 'んだ', に: 'んだ' }[last];
  if (/行き$/.test(stem) || /(^|[^\u4e00-\u9fff])いき$/.test(stem)) return { dict: head + 'く', past: head + 'った', neg: head + 'かない' };
  return { dict: head + row[0], past: head + past, neg: head + row[2] + 'ない' };
}

const isAdj = (s) => /(ない|たい|しい|[高低多少近遠長短強弱大良早速安重軽深浅広狭]い|きい|さい|やすい|にくい|づらい|らしい|すい|よい|いい)$/.test(s);

function convertPlain(s) {
  const V = '([\\u4e00-\\u9fff々ぁ-んァ-ヶー]{1,8}?)';
  const END = '(?=$|[。！？!?\\n）)」])';
  const verb = (re, f) => { s = s.replace(re, (m, stem, ...r) => { const c = conjugate(stem); return c ? f(c, ...r) : m; }); };

  s = s.replace(/ではありません(?=$|[。！\n）)])/g, 'じゃないよ').replace(/ではありませんが/g, 'じゃないけど');
  s = s.replace(/てください(ね)?(?=$|[。！\n）)])/g, 'てね').replace(/でください(ね)?(?=$|[。！\n）)])/g, 'でね');
  s = s.replace(/でしょうか(?=$|[。？?\n）)])/g, 'かな').replace(/でしょう(?=$|[。！\n）)])/g, 'だろうね');

  verb(new RegExp(V + 'ませんでした(が)?' , 'g'), (c, ga) => c.neg.slice(0, -1) + 'かった' + (ga ? 'けど' : 'よ'));
  verb(new RegExp(V + 'ません(が(?=、))' , 'g'), (c) => c.neg + 'けど');
  verb(new RegExp(V + 'ません(?:よ|ね)?' + END, 'g'), (c) => c.neg + 'よ');
  verb(new RegExp(V + 'ましょう(?:ね)?' + END, 'g'), (c) => (/する$/.test(c.dict) ? c.dict.slice(0, -2) + 'しよう' : /[えけげせてでねへべめれいきぎじちにびみり]る$/.test(c.dict) && c.neg === c.dict.slice(0, -1) + 'ない' ? c.dict.slice(0, -1) + 'よう' : c.dict.slice(0, -1) + ({ う: 'おう', く: 'こう', ぐ: 'ごう', す: 'そう', つ: 'とう', ぶ: 'ぼう', む: 'もう', る: 'ろう' }[c.dict.at(-1)])) + 'ね');
  verb(new RegExp(V + 'ました(が(?=、))', 'g'), (c) => c.past + 'けど');
  verb(new RegExp(V + 'ました(?:よ|ね)?' + END, 'g'), (c) => c.past + 'よ');
  verb(new RegExp(V + 'ます(が(?=、))', 'g'), (c) => c.dict + 'けど');
  verb(new RegExp(V + 'ます(ので|から|し、)', 'g'), (c, r) => c.dict + (r === 'ので' ? 'から' : r));
  verb(new RegExp(V + 'ます(?:よ|ね)?' + END, 'g'), (c) => c.dict + 'よ');

  s = s.replace(/(.{0,3})でしたが(?=、)/g, '$1だったけど').replace(/(.{0,3})でした(?:よ|ね)?(?=$|[。！\n）)])/g, '$1だったよ');
  s = s.replace(/([んの])です(?:よ|ね)?(?=$|[。！\n）)])/g, 'んだよ').replace(/([んの])ですが(?=、)/g, 'んだけど');
  s = s.replace(/([^\n。、]{1,4})です(が(?=、)|ので|から|(?:よ|ね)?(?=$|[。！\n）)]))/g, (m, h, r) => {
    const adj = isAdj(h) || /(た|る)$/.test(h);
    if (r === 'が') return h + (adj ? 'けど' : 'だけど');
    if (r === 'ので' || r === 'から') return h + (adj ? 'から' : 'だから');
    return h + (adj ? 'よ' : 'だよ');
  });
  return s;
}

/** 引用符の外側だけをタメ口にする */
export function toCasual(text) {
  let depth = 0, buf = '', out = '';
  const flush = () => { out += convertPlain(buf); buf = ''; };
  for (const ch of text) {
    if ('「『“'.includes(ch)) { if (depth === 0) flush(); depth++; out += ch; continue; }
    if ('」』”'.includes(ch) && depth > 0) { depth--; out += ch; continue; }
    if (ch === '\n') { if (depth === 0) flush(); depth = 0; out += ch; continue; }
    if (depth > 0) out += ch; else buf += ch;
  }
  flush();
  return out;
}

/** 引用符の外に残っている敬語の文末を数える（検証用） */
export function politeLeft(text) {
  const plain = text.replace(/「[^」]*」|『[^』]*』/g, '「」');
  return plain.match(/[^。、\n]{0,12}(です|ます|ました|ません|でした|でしょう|ください|ましょう)(?=$|[。！？\n]|が、)/g) || [];
}
