/**
 * あるまなび「ニュースタブ」の見出し係（自分専用）
 *
 * アプリから合言葉つきで頼まれたときだけ、GoogleニュースのRSSを8ジャンル取ってきて渡す。
 * AIは使わない。見出しはどこにも保存しない。
 *
 * 使い方
 *  1. この中身をGASの新しいプロジェクトに貼って保存する
 *  2. setup を実行して、ログに出た合言葉をメモする
 *  3. デプロイ → 新しいデプロイ → ウェブアプリ（実行：自分 / アクセス：全員）
 *  4. 出てきたURLと合言葉を、アプリの 📥 →「ニュースの見出し」に貼る
 *
 * アクセスを「全員」にしても、合言葉がないと何も渡さない。URLと合言葉は人に教えないこと。
 */
const TOPICS = {
  nation: 'NATION', world: 'WORLD', business: 'BUSINESS', tech: 'TECHNOLOGY',
  science: 'SCIENCE', health: 'HEALTH', entame: 'ENTERTAINMENT', sports: 'SPORTS',
};

/** 最初に1回だけ実行する。もう一度実行しても、合言葉は変わらない */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('NEWS_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('NEWS_KEY', key);
  }
  // ここで外部への接続も試しておくと、許可の確認が1回で済む
  const n = Object.values(collect_()).filter(Boolean).length;
  console.log('ニュースの取得：' + n + '/8 ジャンル成功');
  console.log('合言葉：' + key);
}

function doGet(e) {
  const key = PropertiesService.getScriptProperties().getProperty('NEWS_KEY');
  if (!key || !e || !e.parameter || e.parameter.key !== key) return json_({ error: 'key' });
  return json_({ feeds: collect_() });
}

function collect_() {
  const names = Object.keys(TOPICS);
  const res = UrlFetchApp.fetchAll(names.map((n) => ({
    url: 'https://news.google.com/rss/headlines/section/topic/' + TOPICS[n] + '?hl=ja&gl=JP&ceid=JP:ja',
    muteHttpExceptions: true,
  })));
  const feeds = {};
  names.forEach((n, i) => {
    // 使わない長いリンクを外して、スマホの通信量をへらす
    feeds[n] = res[i].getResponseCode() === 200
      ? res[i].getContentText('UTF-8').replace(/&lt;a href=.*?&gt;/g, '&lt;a&gt;') : '';
  });
  return feeds;
}

function json_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}
