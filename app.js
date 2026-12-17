/* GD 業務總入口 前端 v0.6.0
 * 安全重點：
 * - 登入憑證只存在 sessionStorage（關掉分頁就消失），不存任何業務資料到瀏覽器。
 * - 所有畫面文字用 textContent 放入，不用 innerHTML，避免被插入惡意程式。
 * - 連結只接受 https。
 */
(function () {
  'use strict';

  const CFG = window.GD_CONFIG || {};
  const TOK_KEY = 'gd_portal_tok';
  const $ = (id) => document.getElementById(id);

  let token = null;
  let D = null;            // bootstrap 回來的資料
  let prefs = { hidden: {}, collapsed: { mywork: true }, order: [], openMode: 'remember' };
  let lastActive = Date.now();
  let saveTimer = null;

  /* ---------- 小工具 ---------- */

  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (kids || []).forEach((c) => { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3000);
  }
  function linkOrSpan(url, cls, kids) {
    const u = safeUrl(url);
    return u ? el('a', { class: cls, href: u, target: '_blank', rel: 'noopener noreferrer' }, kids)
             : el('div', { class: cls + ' disabled', 'aria-disabled': 'true' }, kids);
  }

  /* ---------- 登入 ---------- */

  function tokenExp(t) {
    try {
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return (p.exp || 0) * 1000;
    } catch (e) { return 0; }
  }

  function showLogin(msg) {
    $('app').hidden = true; $('drawer').hidden = true; $('login').hidden = false;
    $('login-msg').textContent = msg || '';
    if (window.google && google.accounts) {
      google.accounts.id.renderButton($('gsi-btn'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'zh-TW' });
      google.accounts.id.prompt();
    }
  }

  function onCredential(resp) {
    token = resp.credential;
    sessionStorage.setItem(TOK_KEY, token);
    if (!D) load();               // 已經在畫面中時只換新憑證，不重新載入
  }

  function initGsi() {
    if (!window.google || !google.accounts) { setTimeout(initGsi, 200); return; }
    google.accounts.id.initialize({ client_id: CFG.CLIENT_ID, callback: onCredential, auto_select: true, cancel_on_tap_outside: false });
    const saved = sessionStorage.getItem(TOK_KEY);
    if (saved && tokenExp(saved) > Date.now() + 60000) { token = saved; load(); }
    else showLogin();
  }

  function logout(msg) {
    token = null; D = null; stockLoading = null; P = null;
    sessionStorage.removeItem(TOK_KEY);
    try { localStorage.removeItem(SNAP_KEY); } catch (e) {}
    $('sections').textContent = ''; $('search-results').textContent = '';
    if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    showLogin(msg);
  }

  /* ---------- API ---------- */

  async function api(action, data) {
    if (!token || tokenExp(token) < Date.now() + 30000) { logout('登入已過期，請重新登入'); throw new Error('expired'); }
    const res = await fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: token, action: action, data: data || null }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    const json = await res.json();
    if (!json.ok) {
      if (json.relogin) logout('這個帳號沒有使用權限，或登入已過期');
      throw new Error(json.error || '錯誤');
    }
    return json.data;
  }

  /* 首頁快照：上次的首頁先顯示，背景再換成最新資料。
   * 只存不敏感的內容（區塊、工具、文件名稱、數字），不存庫存／客戶／價格；登出就刪除。 */
  const SNAP_KEY = 'gd_portal_snap';
  function tokenEmail(t) {
    try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; } catch (e) { return ''; }
  }
  function saveSnap(d) {
    try {
      const copy = Object.assign({}, d, { stock: d.stock ? { lazy: true } : null, timing: null, canCustomer: false });
      localStorage.setItem(SNAP_KEY, JSON.stringify({ email: tokenEmail(token), at: Date.now(), d: copy }));
    } catch (e) { /* 存不了就算了 */ }
  }
  function readSnap() {
    try {
      const x = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
      if (!x || !x.email || x.email !== tokenEmail(token) || Date.now() - x.at > 7 * 864e5) return null;
      return x.d;
    } catch (e) { return null; }
  }
  function applyD(d, doRoute) {
    D = d;
    if (D.prefs) prefs = Object.assign(prefs, D.prefs);
    if (prefs.openMode === 'expand') prefs.collapsed = {};
    if (prefs.openMode === 'collapse') { prefs.collapsed = {}; D.sections.forEach((s) => { prefs.collapsed[s.id] = true; }); }
    $('app').hidden = false;
    renderHeader();
    renderSections();
    if (doRoute !== false) route();
    setBell(D.unread || 0);
  }

  async function load() {
    $('login').hidden = true;
    const snap = readSnap();
    if (snap) {
      applyD(snap);
      $('hello-sub').textContent += '　·　更新中…';
    } else {
      // 沒有快照：先把畫面框架顯示出來，不要對著空白畫面等
      $('app').hidden = false;
      $('hello-title').textContent = '載入中…';
      $('hello-sub').textContent = '正在準備你的首頁';
      if (!$('sections').childElementCount) $('sections').appendChild(el('div', { class: 'panel skeleton' }, [el('p', { class: 'muted', text: '讀取資料中，第一次登入會比較久…' })]));
    }
    let fresh;
    try {
      fresh = await api('bootstrap');
    } catch (e) {
      if (!snap) $('sections').textContent = '';
      if ($('login').hidden && !snap) showLogin(e.message === 'expired' ? '' : '無法載入：' + e.message);
      else if (snap) toast('暫時連不上，顯示的是上次的資料');
      return;
    }
    // 庫存如果已經讀過就保留，不用重讀
    if (D && D.stock && !D.stock.lazy && fresh.stock && fresh.stock.lazy) fresh.stock = D.stock;
    // 已經在訂貨或樣品頁就不要重新載入那一頁
    applyD(fresh, !snap || !location.hash.replace('#', ''));
    saveSnap(fresh);
  }

  function savePrefs() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('savePrefs', prefs).catch(() => toast('設定沒有存成功，稍後再試'));
    }, 800);
  }

  /* ---------- 畫面 ---------- */

  function renderHeader() {
    const h = new Date().getHours();
    const hi = h < 11 ? '早安' : h < 18 ? '午安' : '晚安';
    $('hello-title').textContent = hi + '，' + D.me.name;
    const now = new Date();
    const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const newEol = D.eol.filter((x) => (x.date || '').slice(0, 7) === month).length;
    const today = new Date();
    $('hello-sub').textContent = (today.getMonth() + 1) + ' 月 ' + today.getDate() + ' 日' +
      (newEol ? ' · 本月新增 ' + newEol + ' 項停產' : '');
    $('me-name').textContent = D.me.name;
    $('me-role').textContent = D.me.role;
    $('me-avatar').textContent = (D.me.name || '?').slice(0, 2).toUpperCase();
    $('btn-order').hidden = !D.sections.some((s) => s.id === 'core');
    $('btn-order').href = '#orders/new';
    $('ver').textContent = D.version ? '版本 ' + D.version + (D.timing ? '｜載入耗時 ' + Object.keys(D.timing).map((k) => k + ' ' + D.timing[k] + 'ms').join('、') : '') : '';
    $('foot').textContent = '隱藏的區塊可以在右上角「版面設定」打開';
  }

  function orderedSections() {
    const ids = D.sections.map((s) => s.id);
    const ord = (prefs.order || []).filter((x) => ids.indexOf(x) >= 0);
    ids.forEach((x) => { if (ord.indexOf(x) < 0) ord.push(x); });
    return ord.map((id) => D.sections.find((s) => s.id === id));
  }

  function renderSections() {
    const box = $('sections');
    box.textContent = '';
    orderedSections().forEach((s) => {
      if (prefs.hidden[s.id]) return;
      let body;
      if (s.id === 'core') body = coreBody();
      else if (s.id === 'recent') body = recentBody();
      else if (s.id === 'inventory') body = inventoryBody();
      else if (s.id === 'customer') body = customerBody();
      else if (s.id === 'samples') body = samplesBody();
      else if (s.id === 'prices') body = el('div', {}, [
        el('p', { class: 'muted small', text: '打型號就看到建議售價、經銷價、量價' + (D.canSI ? '，以及你的 SI 分層價' : '') + '。上方搜尋框也會一起顯示價格。' }),
        el('a', { class: 'btn btn-primary', href: '#prices', text: '開啟查價' })
      ]);
      else {
        const tools = D.tools.filter((t) => t.section === s.id);
        if (!tools.length) return;            // 這個角色看不到任何工具，整個區塊不顯示
        body = toolsBody(tools);
      }
      box.appendChild(sectionCard(s, body));
    });
  }

  function sectionCard(s, body) {
    const open = !prefs.collapsed[s.id];
    const head = el('button', { class: 'sec-head', 'aria-expanded': String(open), onclick: () => {
      prefs.collapsed[s.id] = !prefs.collapsed[s.id];
      renderSections();
      if (prefs.openMode === 'remember') savePrefs();
    } }, [
      el('span', { class: 'sec-title', text: s.title }),
      el('span', { class: 'sec-toggle', text: open ? '收合 ▴' : '展開 ▾' })
    ]);
    const card = el('section', { class: 'panel' }, [head]);
    if (open) card.appendChild(el('div', { class: 'sec-body' }, [body]));
    return card;
  }

  function row(left, right, rightCls, url) {
    const kids = [el('span', { text: left }), el('span', { class: 'row-r ' + (rightCls || ''), text: right || '' })];
    return url ? el('a', { class: 'row', href: url, target: '_blank', rel: 'noopener noreferrer' }, kids) : el('div', { class: 'row' }, kids);
  }

  function coreBody() {
    const grid = el('div', { class: 'core-grid' });

    // 業務訂貨
    const os = D.orders || {};
    const ostat = (n, label, cls) => el('div', { class: 'stat' + (cls && n ? ' ' + cls : '') }, [el('b', { text: String(n || 0) }), el('span', { class: 'muted small', text: label })]);
    grid.appendChild(el('article', { class: 'card' }, [
      el('h2', { text: '業務訂貨' }),
      el('p', { class: 'muted small', text: '向原廠補貨申請 · 追蹤到貨' }),
      os.error ? el('p', { class: 'warn small', text: os.error }) : el('div', { class: 'stats' }, [
        ostat(os.registered, '處理中'), ostat(os.ordered, '已下訂'), ostat(os.soon, '7 天內到台', 'hi'), ostat(os.late, '趕不上需求日', 'bad')
      ].concat(os.canManage ? [ostat(os.toHandle, '待我處理', 'hi'), ostat(os.urgent, '急件', 'bad')] : [])),
      el('div', { class: 'cust-act' }, [
        el('a', { class: 'btn btn-primary', href: '#orders/new', text: '＋ 新增申請' }),
        el('a', { class: 'btn btn-outline', href: os.canManage ? '#orders/manage' : '#orders/mine', text: os.canManage ? '管理' : '我的申請' })
      ])
    ]));

    // 技術文件
    const brands = Array.from(new Set(D.docs.map((d) => d.brand).filter(Boolean)));
    let pick = '全部', showAll = false;
    const list = el('div', { class: 'rows' });
    const chips = el('div', { class: 'chips' });
    const more = el('button', { class: 'card-link as-btn' });
    function drawDocs() {
      chips.textContent = '';
      ['全部'].concat(brands).forEach((b) => chips.appendChild(el('button', {
        class: 'chip' + (b === pick ? ' on' : ''), text: b, onclick: () => { pick = b; drawDocs(); } })));
      const docs = D.docs.filter((d) => pick === '全部' || d.brand === pick);
      list.textContent = '';
      (showAll ? docs : docs.slice(0, 5)).forEach((d) => list.appendChild(row(d.name, [d.type, d.date].filter(Boolean).join(' · '), '', safeUrl(d.url))));
      if (!docs.length) list.appendChild(el('p', { class: 'muted small', text: '目前沒有文件' }));
      more.hidden = docs.length <= 5;
      more.textContent = showAll ? '收起' : '顯示全部（' + docs.length + '）';
    }
    more.addEventListener('click', () => { showAll = !showAll; drawDocs(); });
    drawDocs();
    grid.appendChild(el('article', { class: 'card' }, [
      el('h2', { text: '技術文件' }),
      el('p', { class: 'muted small', text: '規格書 · 說明書 · 標案規格 · 認證' }),
      chips, list, more
    ]));

    // 停產資訊
    let eolAll = false;
    const eolList = el('div', { class: 'rows' });
    const eolMore = el('button', { class: 'card-link as-btn' });
    function drawEol() {
      eolList.textContent = '';
      (eolAll ? D.eol : D.eol.slice(0, 5)).forEach((x) => eolList.appendChild(
        row(x.model + ' → ' + (x.replace || '無直接替代'), x.lastOrder ? '最後訂貨 ' + x.lastOrder : (x.status || ''), x.lastOrder ? 'warn' : '')));
      if (!D.eol.length) eolList.appendChild(el('p', { class: 'muted small', text: '目前沒有停產資料' }));
      eolMore.hidden = D.eol.length <= 5;
      eolMore.textContent = eolAll ? '收起' : '完整清單（' + D.eol.length + '）';
    }
    eolMore.addEventListener('click', () => { eolAll = !eolAll; drawEol(); });
    drawEol();
    grid.appendChild(el('article', { class: 'card' }, [
      el('h2', { text: '停產資訊' }),
      el('p', { class: 'muted small', text: '停產型號 · 替代品 · 最後訂貨日' }),
      eolList, eolMore
    ]));
    return grid;
  }

  function toolsBody(tools) {
    return el('div', { class: 'tool-grid' }, tools.map((t) =>
      linkOrSpan(t.url, 'tool', [
        el('strong', { text: t.name }),
        el('span', { class: 'muted small', text: t.desc }),
        safeUrl(t.url) ? null : el('span', { class: 'tag', text: '尚未上線' })
      ])));
  }

  function recentBody() {
    if (!D.recent.length) return el('p', { class: 'muted small', text: '目前沒有更新' });
    return el('div', { class: 'rows' }, D.recent.map((r) =>
      el('div', { class: 'row recent' }, [el('span', { class: 'muted', text: r.date }), el('b', { text: r.kind }), el('span', { text: r.text })])));
  }

  // 價格表：只放記憶體，不寫進瀏覽器儲存
  let P = null, priceLoading = null;
  function loadPrices() {
    if (P) return Promise.resolve(P);
    if (!priceLoading) priceLoading = api('price.list').then((d) => { P = d; return d; }).finally(() => { priceLoading = null; });
    return priceLoading;
  }

  let stockLoading = null;
  function ensureStock() {
    if (!D.stock || !D.stock.lazy) return Promise.resolve();
    if (!stockLoading) {
      stockLoading = api('stock.get').then((st) => { D.stock = st || { error: '沒有庫存資料' }; })
        .catch((e) => { D.stock = { error: '庫存檔讀取失敗：' + e.message }; })
        .then(() => { renderSections(); const q = $('q').value; if (q.trim()) search(q); });
    }
    return stockLoading;
  }

  function inventoryBody() {
    const st = D.stock || {};
    if (st.lazy) { ensureStock(); return el('p', { class: 'muted small', text: '讀取今天的 STK 庫存中…' }); }
    if (st.error) return el('p', { class: 'warn small', text: st.error });
    const low = (st.rows || []).filter((r) => r.qty < 10).length;
    return el('div', { class: 'info' }, [
      el('p', {}, [el('b', { text: st.file || '' }), el('span', { class: 'muted small', text: '　' + (st.rows || []).length + ' 個品項' })]),
      st.isToday ? null : el('p', { class: 'warn small', text: '今天的 STK 還沒放進資料夾，目前顯示的是 ' + (st.date || '') + ' 的庫存' }),
      el('p', { class: 'muted small', text: '在上方搜尋框打型號、料號或品名就會顯示庫存。低於 10 的有 ' + low + ' 項，報價前請與倉管確認。' })
    ]);
  }

  function samplesBody() {
    const sm = D.samples || {};
    if (sm.error) return el('p', { class: 'warn small', text: sm.error });
    const facts = [
      el('div', { class: 'stat' }, [el('b', { text: String(sm.mine || 0) }), el('span', { class: 'muted small', text: '我借用中／申請中' })])
    ];
    if (sm.myOverdue) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: String(sm.myOverdue) }), el('span', { class: 'small', text: '我逾期未還' })]));
    if (sm.isManager) {
      facts.push(el('div', { class: 'stat' + (sm.pending ? ' hi' : '') }, [el('b', { text: String(sm.pending || 0) }), el('span', { class: 'muted small', text: '待我審核' })]));
      facts.push(el('div', { class: 'stat' + (sm.overdue ? ' bad' : '') }, [el('b', { text: String(sm.overdue || 0) }), el('span', { class: 'muted small', text: '全部逾期' })]));
    }
    return el('div', {}, [
      el('div', { class: 'stats' }, facts),
      el('a', { class: 'btn btn-primary', href: '#samples', text: '開啟樣品借還' })
    ]);
  }

  function customerBody() {
    return el('p', { class: 'muted small', text: '在上方搜尋框打公司名稱、統編、聯絡人或電話（2 個字以上），會從 Ragic 查出客戶資料。只有被指定的帳號看得到這個區塊。' });
  }

  /* ---------- 搜尋：關鍵字模糊比對（不用 AI，只會找出資料裡真的有的東西） ----------
   * 1. 正規化：全形轉半形、大小寫一致、去掉空白和 - _ / . + 等符號
   *    → 「sm-58」「ＳＭ５８」「SM 58」都等於「sm58」
   * 2. 多個關鍵字用空白分開，每個都要對到（例：「GLXD 規格」）
   * 3. 對不到時容許打錯 1～2 個字（型號 3 碼以上才啟用，避免亂配）
   * 4. 依符合程度排序：開頭符合 > 包含 > 相近
   */

  function norm(s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\-_/.+,，、()（）]/g, '');
  }

  // 編輯距離（含相鄰字母對調算 1 次，例如 GLDX ↔ GLXD）；超過上限就提早停止
  function editDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 0; j <= b.length; j++) { d[0][j] = j; }
    for (let i = 1; i <= a.length; i++) {
      let best = Infinity;
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
        d[i][j] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
    }
    return d[a.length][b.length];
  }

  // 一個關鍵字對一個欄位的分數：0＝沒對到
  // 相近比對的規則（避免配到別的產品）：
  //  - 關鍵字 4 個字元以上才啟用
  //  - 第一個字元必須相同（型號開頭通常就是系列，BLX 不能配到 GLXD）
  //  - 4～7 字元容許錯 1 個，8 字元以上容許錯 2 個
  function tokenScore(tok, field) {
    const f = norm(field);
    if (!f || !tok) return 0;
    if (f.indexOf(tok) === 0) return 3;
    if (f.indexOf(tok) > 0) return 2;
    if (tok.length < 4) return 0;
    const max = tok.length >= 8 ? 2 : 1;
    for (let len = tok.length - max; len <= tok.length + max; len++) {
      for (let i = 0; i + len <= f.length; i++) {
        if (f[i] !== tok[0]) continue;
        if (editDist(tok, f.substr(i, len), max) <= max) return 1;
      }
    }
    return 0;
  }

  // 每個關鍵字都要在某個欄位對到；回傳 { score, fuzzy }，對不到回傳 null
  function matchItem(tokens, fields) {
    let total = 0, fuzzy = false;
    for (const tok of tokens) {
      let best = 0;
      fields.forEach((f) => { best = Math.max(best, tokenScore(tok, f[0]) * f[1]); });
      if (!best) return null;
      if (best < 2) fuzzy = true;
      total += best;
    }
    return { score: total, fuzzy: fuzzy };
  }

  function rank(list, tokens, fieldsOf, limit) {
    return list.map((it) => ({ it: it, m: matchItem(tokens, fieldsOf(it)) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m.score - a.m.score)
      .slice(0, limit || 10);
  }

  // 把原文中「照字面出現」的關鍵字標亮（用 DOM 節點，不用 innerHTML）
  function hl(text, rawTokens) {
    const span = el('span');
    const s = String(text || '');
    const low = s.toLowerCase();
    let i = 0;
    while (i < s.length) {
      let at = -1, len = 0;
      rawTokens.forEach((t) => {
        const k = low.indexOf(t, i);
        if (k >= 0 && (at < 0 || k < at)) { at = k; len = t.length; }
      });
      if (at < 0) { span.appendChild(document.createTextNode(s.slice(i))); break; }
      if (at > i) span.appendChild(document.createTextNode(s.slice(i, at)));
      span.appendChild(el('mark', { text: s.slice(at, at + len) }));
      i = at + len;
    }
    return span;
  }

  function resRow(mainText, right, rightCls, url, raw, fuzzy) {
    const kids = [
      el('span', {}, [hl(mainText, raw), fuzzy ? el('span', { class: 'fuzzy', text: '相近' }) : null]),
      el('span', { class: 'row-r ' + (rightCls || ''), text: right || '' })
    ];
    return url ? el('a', { class: 'row', href: url, target: '_blank', rel: 'noopener noreferrer' }, kids) : el('div', { class: 'row' }, kids);
  }

  function search(q) {
    const box = $('search-results');
    box.textContent = '';
    const raw = q.trim().slice(0, 60).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
    const tokens = raw.map(norm).filter(Boolean);
    if (!tokens.length || !D) { box.hidden = true; return; }

    // [欄位, 權重]：型號、文件名稱比品牌、分類重要
    const eol = rank(D.eol, tokens, (x) => [[x.model, 2], [x.replace, 2], [x.brand, 1], [x.note, 1]]);
    const docs = rank(D.docs, tokens, (d) => [[d.name, 2], [d.kw, 2], [d.brand, 1], [d.cat, 1]]);
    const tools = rank(D.tools, tokens, (t) => [[t.name, 2], [t.desc, 1]]);
    if (D.stock && D.stock.lazy) ensureStock();
    const hasPrice = D.sections.some((s) => s.id === 'prices');
    if (hasPrice && !P) loadPrices().then(() => { if ($('q').value.trim()) search($('q').value); }).catch(() => {});
    const prices = P ? rank(P.items, tokens, (it) => [[it.model, 2], [it.name, 1]], 6) : [];
    const stock = D.stock && D.stock.rows ? rank(D.stock.rows, tokens, (r) => [[r.spec, 2], [r.code, 2], [r.name, 1]]) : [];

    box.appendChild(el('h2', { class: 'res-title', text: '搜尋「' + q.trim() + '」' }));
    if (prices.length) {
      const m = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
      box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '價格' })].concat(
        prices.map((r) => resRow(r.it.model + (r.it.name ? '　' + r.it.name : ''),
          '建議 ' + m(r.it.msrp) + '｜經銷 ' + m(r.it.dealer) + (P.canSI && r.it.si ? '｜SI ' + m(r.it.si) : ''), '', '', raw, r.m.fuzzy)))));
    }
    if (stock.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '庫存（' + D.stock.date + '）' })].concat(
      stock.map((r) => {
        const x = r.it;
        const row = resRow([x.spec, x.name].filter(Boolean).join('　') || x.code, x.qty < 10 ? '剩 ' + x.qty + '・請與倉管確認' : '庫存 ' + x.qty, x.qty < 10 ? 'warn' : '', '', raw, r.m.fuzzy);
        if (x.wh) row.appendChild(el('span', { class: 'sub muted small', text: x.code + (x.wh ? '｜' + x.wh : '') }));
        return row;
      }))));
    if (!docs.length && !eol.length && !tools.length && !stock.length && !prices.length && !D.canCustomer && !(hasPrice && !P)) {
      box.appendChild(el('p', { class: 'muted', text: '找不到符合的項目。可以試試只打型號的一部分，例如「GLXD」。' }));
    }
    if (eol.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '停產資訊' })].concat(
      eol.map((r) => resRow(r.it.model + ' → ' + (r.it.replace || '無直接替代'),
        r.it.lastOrder ? '最後訂貨 ' + r.it.lastOrder : r.it.status, 'warn', '', raw, r.m.fuzzy)))));
    if (docs.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '技術文件' })].concat(
      docs.map((r) => resRow(r.it.name, [r.it.brand, r.it.type].filter(Boolean).join(' · '), '', safeUrl(r.it.url), raw, r.m.fuzzy)))));
    if (tools.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '工具' })].concat(
      tools.map((r) => resRow(r.it.name, safeUrl(r.it.url) ? '開啟' : '尚未上線', '', safeUrl(r.it.url), raw, r.m.fuzzy)))));
    if (D.canCustomer) {
      const holder = el('div', { class: 'rows' }, [el('div', { class: 'label', text: '客戶（Ragic）' })]);
      box.appendChild(holder);
      customerLookup(q.trim(), holder);
    }
    box.hidden = false;
  }

  // 客戶在伺服器端搜尋，整份名單不會下載到這台裝置
  let custSeq = 0;
  function customerLookup(q, holder) {
    const seq = ++custSeq;
    if (q.replace(/\s/g, '').length < 2) { holder.appendChild(el('p', { class: 'muted small', text: '打 2 個字以上才會查客戶' })); return; }
    const wait = el('p', { class: 'muted small', text: '查詢中…' });
    holder.appendChild(wait);
    api('customerSearch', { q: q }).then((list) => {
      if (seq !== custSeq) return;          // 已經有更新的搜尋，丟掉舊結果
      wait.remove();
      if (!list.length) { holder.appendChild(el('p', { class: 'muted small', text: '查無客戶' })); return; }
      list.forEach((c) => holder.appendChild(customerRow(c)));
    }).catch((e) => { if (seq === custSeq) wait.textContent = '客戶查詢失敗：' + e.message; });
  }

  function copyBtn(label, value) {
    return el('button', { class: 'copy', text: label, 'aria-label': '複製' + label, onclick: () => {
      navigator.clipboard.writeText(value).then(() => toast('已複製' + label), () => toast('無法複製'));
    } });
  }

  function customerRow(c) {
    const tel = (c.mobile || c.phone || '').replace(/[^\d+#]/g, '');
    return el('div', { class: 'cust' }, [
      el('div', { class: 'cust-top' }, [el('b', { text: c.name }), c.code ? el('span', { class: 'muted small', text: c.code }) : null]),
      el('div', { class: 'muted small', text: [c.contact, c.phone, c.mobile, c.tax ? '統編 ' + c.tax : ''].filter(Boolean).join('　') }),
      el('div', { class: 'cust-act' }, [
        copyBtn('公司', c.name),
        c.tax ? copyBtn('統編', c.tax) : null,
        c.contact ? copyBtn('聯絡人', c.contact) : null,
        tel ? el('a', { class: 'copy', href: 'tel:' + tel, text: '撥打' }) : null
      ])
    ]);
  }

  /* ---------- 設定抽屜 ---------- */

  function renderSettings() {
    const ul = $('set-list');
    ul.textContent = '';
    const list = orderedSections();
    list.forEach((s, i) => {
      const cb = el('input', { type: 'checkbox', id: 'vis-' + s.id, 'aria-label': '顯示' + s.title });
      cb.checked = !prefs.hidden[s.id];
      cb.addEventListener('change', () => { prefs.hidden[s.id] = !cb.checked; renderSections(); savePrefs(); });
      const move = (d) => () => {
        const ord = list.map((x) => x.id);
        const j = i + d;
        if (j < 0 || j >= ord.length) return;
        ord.splice(j, 0, ord.splice(i, 1)[0]);
        prefs.order = ord; renderSettings(); renderSections(); savePrefs();
      };
      ul.appendChild(el('li', { class: 'set-row' }, [
        el('label', { for: 'vis-' + s.id, class: 'set-name', text: s.title }),
        el('button', { class: 'mini', 'aria-label': s.title + ' 上移', text: '↑', disabled: i === 0, onclick: move(-1) }),
        el('button', { class: 'mini', 'aria-label': s.title + ' 下移', text: '↓', disabled: i === list.length - 1, onclick: move(1) }),
        cb
      ]));
    });
    Array.from($('set-open').children).forEach((b) => b.classList.toggle('on', b.dataset.v === prefs.openMode));
  }

  /* ---------- 事件 ---------- */

  function bind() {
    $('btn-settings').addEventListener('click', () => { renderSettings(); $('drawer').hidden = false; });
    $('btn-bell').addEventListener('click', () => { $('noti').hidden = false; drawNotices(); pollNotices(true); });
    $('noti-close').addEventListener('click', () => { $('noti').hidden = true; });
    $('noti').addEventListener('click', (e) => { if (e.target === $('noti')) $('noti').hidden = true; });
    $('noti-all').addEventListener('click', async () => {
      notices.forEach((x) => { x.read = true; }); setBell(0); drawNotices();
      try { await api('notify.read', { all: true }); } catch (e) { toast('沒有成功，稍後再試'); }
    });
    $('btn-close').addEventListener('click', () => { $('drawer').hidden = true; });
    $('drawer').addEventListener('click', (e) => { if (e.target === $('drawer')) $('drawer').hidden = true; });
    $('btn-logout').addEventListener('click', () => logout('已登出'));
    $('btn-collapse-all').addEventListener('click', () => {
      D.sections.forEach((s) => { prefs.collapsed[s.id] = true; }); renderSections(); if (prefs.openMode === 'remember') savePrefs();
    });
    $('btn-expand-all').addEventListener('click', () => {
      prefs.collapsed = {}; renderSections(); if (prefs.openMode === 'remember') savePrefs();
    });
    Array.from($('set-open').children).forEach((b) => b.addEventListener('click', () => {
      prefs.openMode = b.dataset.v; renderSettings(); savePrefs();
    }));
    let qt;
    $('q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => search(e.target.value), 200); });

    // 閒置自動登出
    ['click', 'keydown', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
    setInterval(() => {
      if (!token) return;
      if (Date.now() - lastActive > (CFG.IDLE_HOURS || 8) * 3600e3) { logout('閒置太久，已自動登出'); return; }
      // 憑證約 1 小時到期：快到期且使用者還在用時，請 Google 無聲換一張新的
      if (tokenExp(token) - Date.now() < 5 * 60e3 && window.google && google.accounts) google.accounts.id.prompt();
    }, 60e3);
  }

  /* ---------- 通知（鈴鐺）：畫面開著時每 3 分鐘檢查一次 ---------- */

  let notices = [];
  function setBell(n) {
    const b = $('bell-n');
    b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n);
    $('btn-bell').setAttribute('aria-label', n ? '通知，' + n + ' 則未讀' : '通知');
  }
  async function pollNotices(show) {
    if (!token || !D) return;
    try {
      const before = notices.filter((x) => !x.read).length;
      notices = await api('notify.list');
      const n = notices.filter((x) => !x.read).length;
      setBell(n);
      if (!show && n > before && notices[0] && !notices[0].read) toast('🔔 ' + notices[0].title);
      if (show) drawNotices();
    } catch (e) { /* 網路不穩時下次再試 */ }
  }
  function drawNotices() {
    const box = $('noti-list');
    box.textContent = '';
    if (!notices.length) { box.appendChild(el('p', { class: 'muted small', text: '目前沒有通知' })); return; }
    notices.forEach((x) => box.appendChild(el('button', { class: 'nitem' + (x.read ? '' : ' unread'), onclick: async () => {
      if (!x.read) { x.read = true; setBell(notices.filter((y) => !y.read).length); api('notify.read', { ids: [x.id] }).catch(() => {}); }
      $('noti').hidden = true;
      if (x.link) location.hash = '#' + x.link;
    } }, [
      el('span', { class: 'nitem-top' }, [el('b', { text: x.title }), el('span', { class: 'muted small', text: x.at })]),
      el('span', { class: 'muted small', text: x.body })
    ])));
  }
  setInterval(() => { if (document.visibilityState === 'visible') pollNotices(false); }, 180e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pollNotices(false); });

  /* ---------- 分頁切換（#samples 開樣品借還；手機返回鍵也能回首頁） ---------- */

  function route() {
    const h = location.hash.replace(/^#/, '').split('/');
    const has = (id) => D && D.sections.some((s) => s.id === id);
    const view = h[0] === 'samples' && has('samples') ? 'samples' : h[0] === 'orders' && has('core') ? 'orders' : h[0] === 'prices' && has('prices') ? 'prices' : '';
    $('home').hidden = !!view;
    $('view-samples').hidden = view !== 'samples';
    $('view-orders').hidden = view !== 'orders';
    $('view-prices').hidden = view !== 'prices';
    if (view === 'prices') window.GDPrices.open($('view-prices'));
    if (view !== 'samples' && window.GDSamples) window.GDSamples.close();
    if (view !== 'orders' && window.GDOrders) window.GDOrders.close();
    if (view === 'samples') window.GDSamples.open($('view-samples'));
    if (view === 'orders') window.GDOrders.open($('view-orders'), h[1]);
    if (view) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  window.GDX = { api: api, el: el, toast: toast, norm: norm, rank: rank,
    loadPrices: loadPrices, prices: () => P, dropPrices: () => { P = null; } };

  document.addEventListener('DOMContentLoaded', () => { bind(); initGsi(); });
})();
