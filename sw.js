// 離線快取：第一次開啟後，之後沒有網路也能使用
const CACHE = 'steward-2.3.0';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './sad-ant.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'steward-prefs').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// 先用網路拿最新版，沒網路時用快取
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // 只快取 App 自己的檔案；Google 登入、Apps Script 等外部連線直接交給瀏覽器
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, {ignoreSearch: true}))
  );
});

// ===== 晚上的記帳提醒：可憐的小螞蟻 =====
const NAG = {
  zh: [
    ['小蟻：你今天還沒記帳……', '我的糧倉空空的。只要 3 秒，記一筆就好。'],
    ['小蟻在這裡等你一整天了', '今天花了什麼？告訴我嘛……'],
    ['冬天會來的……', '你今天搬了糧食嗎？（箴 6:8）'],
    ['我不會罵你，', '但我會一直在這裡，眼巴巴地等你。'],
    ['連續記帳快要斷了……', '小事忠心，在大事上也忠心。記一筆就好。']
  ],
  en: [
    ['Little Ant: you haven’t logged today…', 'My storehouse is empty. Just 3 seconds, one entry.'],
    ['I’ve waited for you all day', 'What did you spend today? Tell me…'],
    ['Winter is coming…', 'Did you gather any food today? (Prov 6:8)'],
    ['I won’t scold you,', 'but I’ll keep waiting here with big sad eyes.'],
    ['Your streak is about to break…', 'Faithful in little things. Just one entry.']
  ]
};
async function prefLang(){
  try { const r = await (await caches.open('steward-prefs')).match('./__lang'); return r ? (await r.text()) : 'zh'; } catch(e){ return 'zh'; }
}
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const lang = (await prefLang()) === 'en' ? 'en' : 'zh';
    const list = NAG[lang], [title, body] = list[Math.floor(Math.random() * list.length)];
    await self.registration.showNotification(title, {
      body, icon: './sad-ant.png', badge: './icon-192.png', tag: 'steward-nag', renotify: true,
      data: {url: './index.html?quick=1'}
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL(e.notification.data && e.notification.data.url || './index.html?quick=1', self.location.href).href;
    const wins = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const w of wins) { if ('focus' in w) { await w.focus(); if ('navigate' in w) return w.navigate(url); return; } }
    return self.clients.openWindow(url);
  })());
});
