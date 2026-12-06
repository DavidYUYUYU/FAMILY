// 離線快取：第一次開啟後，之後沒有網路也能使用
const CACHE = 'steward-2.4.0';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './sad-ant.png'].concat(Array.from({length:20}, (_, i) => './sad/' + String(i+1).padStart(2,'0') + '.png'));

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
// 20 張可憐的小螞蟻：[中文標題, 中文內容, 英文標題, 英文內容]，每次通知依序換下一張
const NAGS = [["小蟻：你今天還沒記帳……", "帳本一片空白，我好難過。", "You haven’t logged today…", "The ledger is blank. I’m so sad."], ["我的碗空空的……", "今天花了什麼？告訴我，我就有糧食了。", "My bowl is empty…", "Tell me what you spent and I’ll have food again."], ["外面下雨了……", "我淋著雨，等你記一筆。", "It’s raining outside…", "I’m standing in the rain waiting for one entry."], ["我只剩這一枚錢幣了……", "你今天的錢，都去哪裡了呢？", "This is my last little coin…", "Where did today’s money go?"], ["糧倉空空的……", "冬天來了怎麼辦？（箴 6:8）", "The storehouse is empty…", "What will we do when winter comes? (Prov 6:8)"], ["已經這麼晚了……", "我從早上等你等到現在。", "It’s so late already…", "I’ve waited for you since this morning."], ["我寫了一張紙條給你：", "「今天，花了多少？」", "I wrote you a little note:", "“How much did you spend today?”"], ["冬天會來的……", "你今天有搬糧食回家嗎？", "Winter is coming…", "Did you carry any food home today?"], ["我累到趴下了……", "等你記帳等到沒力氣。", "I’m too tired to stand…", "Waiting for you wore me out."], ["我舉牌抗議（小小聲）", "記・一・筆・好・嗎？", "A tiny protest sign:", "One. Entry. Please?"], ["偷偷看你一眼……", "你是不是忘記我了？", "Peeking at you…", "Did you forget about me?"], ["我的心碎成兩半了……", "只要記一筆，就能黏回來。", "My heart broke in two…", "One entry will glue it back."], ["用水汪汪的眼睛看著你……", "拜託嘛，只要 3 秒。", "Looking at you with big wet eyes…", "Please? It only takes 3 seconds."], ["我撐著小雨傘等你……", "再晚一點就要淋濕了。", "Holding my tiny umbrella…", "A bit later and I’ll be soaked."], ["我在數今天的麵包屑……", "可是你還沒告訴我花了多少。", "Counting today’s crumbs…", "But you haven’t told me what you spent."], ["我好想睡……", "可是你還沒記帳，我睡不著。", "I’m so sleepy…", "But I can’t sleep until you log today."], ["叮咚！小蟻來電", "今天的帳，記了嗎？", "Ring ring! Little Ant calling", "Did you log today?"], ["小芽也垂頭喪氣了……", "澆一點水吧，記一筆就好。", "Even the sprout is drooping…", "Water it a little — just one entry."], ["錢包空空，帳本也空空……", "至少讓帳本不要空嘛。", "Empty wallet, empty ledger…", "At least let the ledger have something."], ["小蟻跪著拜託你……", "小事忠心（路 16:10），記一筆就好。", "Little Ant is begging…", "Faithful in little things (Luke 16:10) — just one."]];
async function prefLang(){
  try { const r = await (await caches.open('steward-prefs')).match('./__lang'); return r ? (await r.text()) : 'zh'; } catch(e){ return 'zh'; }
}
// 輪播：記住上一次用到第幾張，下次換下一張
async function nextIdx(){
  try {
    const c = await caches.open('steward-prefs'), r = await c.match('./__nagIdx');
    const i = r ? ((+(await r.text()) + 1) % NAGS.length) : 0;
    await c.put('./__nagIdx', new Response(String(i)));
    return i;
  } catch(e){ return Math.floor(Math.random() * NAGS.length); }
}
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const en = (await prefLang()) === 'en';
    const idx = await nextIdx(), n = NAGS[idx], pic = './sad/' + String(idx + 1).padStart(2, '0') + '.png';
    await self.registration.showNotification(en ? n[2] : n[0], {
      body: en ? n[3] : n[1], icon: pic, image: pic, badge: './icon-192.png', tag: 'steward-nag', renotify: true,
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
