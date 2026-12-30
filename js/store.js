// 端末内の保存（IndexedDB）。カード、保存済み、設定や履歴の3つに分ける。
let dbp;
const open = () => (dbp ||= new Promise((ok, ng) => {
  const r = indexedDB.open('arumanabi', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('cards', { keyPath: 'id' });
    r.result.createObjectStore('saved', { keyPath: 'id' });
    r.result.createObjectStore('kv');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ng(r.error);
}));

async function tx(store, mode, fn) {
  const t = (await open()).transaction(store, mode);
  const req = fn(t.objectStore(store));
  return new Promise((ok, ng) => {
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => ng(t.error);
  });
}
export const all = (s) => tx(s, 'readonly', (o) => o.getAll());
export const put = (s, items) => tx(s, 'readwrite', (o) => { for (const x of [].concat(items)) o.put(x); });
export const del = (s, ids) => tx(s, 'readwrite', (o) => { for (const x of [].concat(ids)) o.delete(x); });
export const get = (k) => tx('kv', 'readonly', (o) => o.get(k));
export const set = (k, v) => tx('kv', 'readwrite', (o) => o.put(v, k));
