// 離線快取：第一次開啟後，之後沒有網路也能使用
const CACHE = 'steward-2.7.0';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './sad-ant.png'].concat(Array.from({length:50}, (_, i) => './sad/' + String(i+1).padStart(2,'0') + '.png'));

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
// 50 張可憐的小螞蟻：[中文標題, 中文內容, 英文標題, 英文內容]，每次通知依序換下一張
const NAGS = [["小蟻：你今天還沒記帳……", "帳本一片空白，我好難過。", "You haven’t logged today…", "The ledger is blank. I’m so sad."], ["我的碗空空的……", "今天花了什麼？告訴我，我就有糧食了。", "My bowl is empty…", "Tell me what you spent and I’ll have food again."], ["外面下雨了……", "我淋著雨，等你記一筆。", "It’s raining outside…", "I’m standing in the rain waiting for one entry."], ["我只剩這一枚錢幣了……", "你今天的錢，都去哪裡了呢？", "This is my last little coin…", "Where did today’s money go?"], ["糧倉空空的……", "冬天來了怎麼辦？（箴 6:8）", "The storehouse is empty…", "What will we do when winter comes? (Prov 6:8)"], ["已經這麼晚了……", "我從早上等你等到現在。", "It’s so late already…", "I’ve waited for you since this morning."], ["我寫了一張紙條給你：", "「今天，花了多少？」", "I wrote you a little note:", "“How much did you spend today?”"], ["冬天會來的……", "你今天有搬糧食回家嗎？", "Winter is coming…", "Did you carry any food home today?"], ["我累到趴下了……", "等你記帳等到沒力氣。", "I’m too tired to stand…", "Waiting for you wore me out."], ["我舉牌抗議（小小聲）", "記・一・筆・好・嗎？", "A tiny protest sign:", "One. Entry. Please?"], ["偷偷看你一眼……", "你是不是忘記我了？", "Peeking at you…", "Did you forget about me?"], ["我的心碎成兩半了……", "只要記一筆，就能黏回來。", "My heart broke in two…", "One entry will glue it back."], ["用水汪汪的眼睛看著你……", "拜託嘛，只要 3 秒。", "Looking at you with big wet eyes…", "Please? It only takes 3 seconds."], ["我撐著小雨傘等你……", "再晚一點就要淋濕了。", "Holding my tiny umbrella…", "A bit later and I’ll be soaked."], ["我在數今天的麵包屑……", "可是你還沒告訴我花了多少。", "Counting today’s crumbs…", "But you haven’t told me what you spent."], ["我好想睡……", "可是你還沒記帳，我睡不著。", "I’m so sleepy…", "But I can’t sleep until you log today."], ["叮咚！小蟻來電", "今天的帳，記了嗎？", "Ring ring! Little Ant calling", "Did you log today?"], ["小芽也垂頭喪氣了……", "澆一點水吧，記一筆就好。", "Even the sprout is drooping…", "Water it a little — just one entry."], ["錢包空空，帳本也空空……", "至少讓帳本不要空嘛。", "Empty wallet, empty ledger…", "At least let the ledger have something."], ["小蟻跪著拜託你……", "小事忠心（路 16:10），記一筆就好。", "Little Ant is begging…", "Faithful in little things (Luke 16:10) — just one."], ["我的盤子空空的……", "叉子都準備好了，帳卻還沒記。", "My plate is empty…", "Fork’s ready, but nothing’s logged yet."], ["舞台上只剩我一個……", "聚光燈下，等你記一筆。", "Alone on the stage…", "Waiting in the spotlight for one entry."], ["我只存了這麼一點點……", "你今天有幫我加一點嗎？", "I only saved this much…", "Will you add a little today?"], ["我抱著膝蓋縮成一團……", "今天好安靜，你都沒來。", "Curled up hugging my knees…", "It’s so quiet today. You never came."], ["日曆上又多一個叉叉……", "今天可以換成打勾嗎？", "Another X on the calendar…", "Can today be a check mark instead?"], ["好冷喔……", "我圍著圍巾在門口等你。", "It’s so cold…", "I’m waiting at the door in my scarf."], ["我點著一根小蠟燭……", "在黑暗裡等你回來記帳。", "I lit a little candle…", "Waiting in the dark for you to come log."], ["罐子倒過來也倒不出東西……", "今天的帳也是空的嗎？", "I shook the jar — nothing…", "Is today’s ledger empty too?"], ["這塊麵包屑好重……", "一個人搬不動，來幫我記一筆嘛。", "This crumb is so heavy…", "I can’t carry it alone — log one with me?"], ["我看著月亮想你……", "月亮都出來了，帳還沒記。", "Looking at the moon, thinking of you…", "The moon is out and nothing’s logged."], ["我在信箱前等了一整天……", "沒有收到你的帳。", "Waited by the mailbox all day…", "No entry from you arrived."], ["我的氣球消氣了……", "就像今天的帳本一樣扁扁的。", "My balloon went flat…", "Just like today’s ledger."], ["筆都削好了……", "紙上還是一個字都沒有。", "The pencil’s sharpened…", "But the page is still blank."], ["我躲在罐子裡偷看……", "你今天有花錢嗎？", "Hiding in a jar, peeking out…", "Did you spend anything today?"], ["我拿放大鏡找了半天……", "找不到今天的收據。", "Searched all day with my magnifier…", "Couldn’t find today’s receipts."], ["收據堆成小山了……", "我一個人整理不完。", "The receipts piled up…", "I can’t sort them all by myself."], ["我跌倒了，頭上貼著 OK 繃……", "你記一筆，我就不痛了。", "I fell and got a band-aid…", "One entry and it won’t hurt anymore."], ["沙漏快漏完了……", "今天就要結束了。", "The hourglass is almost empty…", "Today is nearly over."], ["我一個人坐在長椅上……", "等你一起記帳。", "Sitting alone on a bench…", "Waiting to log with you."], ["送你的花都垂下來了……", "因為你今天都沒來。", "The flower I saved for you is drooping…", "Because you didn’t come today."], ["我在聽悲傷的歌……", "歌名叫〈今天沒記帳〉。", "Listening to a sad song…", "It’s called “Nothing Logged Today.”"], ["釣了一整天……", "桶子裡和帳本一樣空。", "Fished all day…", "The bucket’s as empty as the ledger."], ["叩叩叩……", "有人在家嗎？今天的帳記了嗎？", "Knock knock…", "Anyone home? Logged today?"], ["我用望遠鏡找你……", "你在哪裡？今天花了什麼？", "Looking for you through a telescope…", "Where are you? What did you spend?"], ["我坐在紙箱裡……", "紙箱上寫著：「請記帳」。", "Sitting in a cardboard box…", "The box says: “Please log.”"], ["我提著燈籠出來找你……", "天都黑了。", "Out with my lantern looking for you…", "It’s already dark."], ["今天的籃子空空的……", "日用的飲食，也要記下來喔。（太 6:11）", "Today’s basket is empty…", "Daily bread gets logged too. (Matt 6:11)"], ["我拿著橄欖枝等好消息……", "好消息就是：你記帳了！", "Holding an olive branch for good news…", "The good news would be: you logged!"], ["嗚——我吹響羊角號……", "召集你回來記帳！", "Toot — I’m blowing the shofar…", "Calling you back to log!"], ["我的燈快沒油了……", "像那五個愚拙的童女（太 25）。", "My lamp is running out of oil…", "Like the five foolish virgins (Matt 25)."]];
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
      data: {url: './index.html?nag=1'}
    });
  })());
});
// 點通知：留一個「要跳出小螞蟻」的記號，並通知已經開著的 App。
// 不只靠網址參數，因為 iPhone 從背景叫回 App 時常常不會換網址。
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    try { await (await caches.open('steward-prefs')).put('./__pendingNag', new Response(String(Date.now()))); } catch(err){}
    const wins = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const w of wins) {
      try { if ('focus' in w) await w.focus(); } catch(err){}
      w.postMessage({type: 'nag'});
      return;
    }
    return self.clients.openWindow('./index.html?nag=1');
  })());
});
