/* GD 業務總入口 — 業務訂貨頁面 v0.5.0
 * 用 app.js 的 window.GDX。所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, I = null, L = null, tab = 'new';
  let draft = { brand: '', items: [], need: '', urgent: false, cust: '', note: '' };
  let filter = 'open', brandF = '全部', picked = {};

  const STEP = ['已登記', '已通知訂貨 PM', '已下訂', '已到貨'];
  const plus = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  async function load(keepTab) {
    const el = X().el;
    box.textContent = '';
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    try {
      const r = await Promise.all([I ? Promise.resolve(I) : X().api('orders.init'), X().api('orders.list')]);
      I = r[0]; L = r[1];
    } catch (e) {
      box.textContent = '';
      box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message }));
      return;
    }
    if (!keepTab && I.isViewer && tab === 'new') tab = 'manage';
    if (!draft.brand && I.brands.length) draft.brand = I.brands[0];
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '業務訂貨' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => load(true) })
    ]);
  }

  function render() {
    const el = X().el;
    const bar = document.getElementById('sv-bar'); if (bar) bar.remove();
    box.textContent = '';
    box.appendChild(header());
    const mine = L.orders.filter((o) => o.mine);
    const openMine = mine.filter((o) => o.status !== '已到貨' && o.status !== '已取消').length;
    const toHandle = L.orders.filter((o) => o.canEdit && o.status === '已登記').length;
    const tabs = [];
    if (!I.isViewer && I.brands.length) tabs.push(['new', '新增申請', 0]);
    tabs.push(['mine', '我的申請', openMine]);
    if (I.canManage || I.isViewer) tabs.push(['manage', I.isViewer ? '全部申請' : '管理', toHandle]);
    if (I.isAdmin) tabs.push(['notify', '通知設定', 0]);
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'new') newTab(body);
    if (tab === 'mine') listOrders(body, mine, 'mine');
    if (tab === 'manage') manageTab(body);
    if (tab === 'notify' && I.isAdmin) notifyTab(body);
  }

  /* ---------- 通知設定（只有管理者；後端也會檢查） ---------- */

  async function notifyTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '載入中…' }));
    let R;
    try { R = await X().api('notify.rules'); } catch (e) { body.textContent = '讀取失敗：' + e.message; return; }
    body.textContent = '';
    body.appendChild(el('p', { class: 'muted small', text: '決定每種事件要不要在 App 跳通知、要不要寄 Email、通知誰。改完按最下面「儲存」。' }));
    const evs = R.events.map((e) => {
      const app = el('input', { type: 'checkbox', 'aria-label': e.event + ' App 通知' }); app.checked = e.app;
      const mail = el('input', { type: 'checkbox', 'aria-label': e.event + ' Email' }); mail.checked = e.email;
      const tg = R.targets.map((t) => { const c = el('input', { type: 'checkbox', 'aria-label': e.event + ' 通知' + t }); c.checked = e.targets.indexOf(t) >= 0; return [t, c]; });
      const extra = el('input', { value: e.extra, maxlength: '600', placeholder: '額外收件人 Email，逗號分隔', 'aria-label': e.event + ' 額外收件人' });
      body.appendChild(el('div', { class: 'nrule' }, [
        el('div', { class: 'nrule-top' }, [el('b', { text: e.event }), el('span', { class: 'muted small', text: e.desc })]),
        el('div', { class: 'nrow' }, [el('label', { class: 'ck' }, [app, 'App 通知']), el('label', { class: 'ck' }, [mail, 'Email'])]),
        el('div', { class: 'nrow' }, [el('span', { class: 'small muted', text: '通知誰：' })].concat(tg.map((x) => el('label', { class: 'ck' }, [x[1], x[0]])))),
        extra
      ]));
      return { event: e.event, app: app, mail: mail, tg: tg, extra: extra };
    });

    body.appendChild(el('div', { class: 'label', text: '品牌與訂貨 PM（「品牌PM」指的就是這裡的人）' }));
    const brands = R.brands.map((b) => brandRow(b));
    const holder = el('div', {}, brands.map((b) => b.node));
    body.appendChild(holder);
    body.appendChild(el('button', { class: 'btn btn-outline', text: '＋ 新增品牌', onclick: () => { const b = brandRow({ brand: '', pm: '', on: true }); brands.push(b); holder.appendChild(b.node); } }));

    function brandRow(b) {
      const name = el('input', { value: b.brand, maxlength: '30', placeholder: '品牌', 'aria-label': '品牌名稱' });
      if (b.brand) name.readOnly = true;
      const pm = el('input', { value: b.pm, maxlength: '300', placeholder: '訂貨 PM Email，逗號分隔', 'aria-label': (b.brand || '新品牌') + ' 訂貨 PM' });
      const on = el('input', { type: 'checkbox', 'aria-label': (b.brand || '新品牌') + ' 啟用' }); on.checked = b.on;
      return { node: el('div', { class: 'brow' }, [name, pm, el('label', { class: 'ck' }, [on, '啟用'])]), name: name, pm: pm, on: on };
    }

    const msg = el('p', { class: 'small', role: 'status' });
    const save = el('button', { class: 'btn btn-primary big', text: '儲存' });
    save.addEventListener('click', async () => {
      save.disabled = true; msg.textContent = '';
      try {
        await X().api('notify.saveRules', {
          events: evs.map((x) => ({ event: x.event, app: x.app.checked, email: x.mail.checked, targets: x.tg.filter((t) => t[1].checked).map((t) => t[0]), extra: x.extra.value })),
          brands: brands.map((b) => ({ brand: b.name.value.trim(), pm: b.pm.value, on: b.on.checked })).filter((b) => b.brand)
        });
        X().toast('通知設定已儲存'); I = null; load(true);
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    body.appendChild(msg);
    body.appendChild(save);
  }

  /* ---------- 新增申請 ---------- */

  function newTab(body) {
    const el = X().el;
    if (!I.brands.length) { body.appendChild(el('p', { class: 'muted', text: '你目前沒有可訂貨的品牌，請洽系統管理員。' })); return; }

    body.appendChild(el('div', { class: 'label', text: '1．品牌' }));
    body.appendChild(el('div', { class: 'chips' }, I.brands.map((b) => el('button', {
      class: 'chip' + (draft.brand === b ? ' on' : ''), text: b,
      onclick: () => { if (draft.brand !== b && draft.items.length && !confirmSwitch()) return; draft.brand = b; draft.items = []; render(); }
    }))));

    body.appendChild(el('div', { class: 'label', text: '2．加入型號' }));
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋 ' + draft.brand + ' 型號或品名', maxlength: '60', 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    const res = el('div', { class: 'rows' });
    body.appendChild(q); body.appendChild(res);
    const cat = I.models.filter((m) => m.brand === draft.brand);
    function drawRes() {
      res.textContent = '';
      const toks = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) return;
      X().rank(cat, toks, (m) => [[m.model, 2], [m.name, 1]], 8).forEach((r) => res.appendChild(
        el('button', { class: 'pick', onclick: () => { addItem(r.it.model, r.it.name, false); q.value = ''; drawRes(); } },
          [el('b', { text: r.it.model }), el('span', { class: 'muted small', text: r.it.name }), el('span', { class: 'plus', text: '＋' })])));
      const typed = q.value.trim();
      res.appendChild(el('button', { class: 'pick other', onclick: () => { addItem(typed.slice(0, 60), '', true); q.value = ''; drawRes(); } },
        [el('span', { text: '清單裡沒有？直接加入「' + typed + '」' }), el('span', { class: 'plus', text: '＋' })]));
    }
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(drawRes, 150); });

    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    function drawItems() {
      list.textContent = '';
      if (!draft.items.length) { list.appendChild(el('p', { class: 'muted small', text: '還沒有加入型號' })); return; }
      draft.items.forEach((it, i) => {
        const qty = el('input', { type: 'number', min: '1', max: '9999', inputmode: 'numeric', value: String(it.qty), class: 'qty', 'aria-label': it.model + ' 數量' });
        qty.addEventListener('input', () => { it.qty = Math.max(0, Math.floor(Number(qty.value)) || 0); });
        list.appendChild(el('div', { class: 'item' }, [
          el('div', { class: 'item-m' }, [el('b', { text: it.model }), el('span', { class: 'muted small', text: it.custom ? '清單外型號' : it.name })]),
          el('button', { class: 'mini', 'aria-label': '減少', text: '−', onclick: () => { it.qty = Math.max(1, it.qty - 1); drawItems(); } }),
          qty,
          el('button', { class: 'mini', 'aria-label': '增加', text: '＋', onclick: () => { it.qty = Math.min(9999, it.qty + 1); drawItems(); } }),
          el('button', { class: 'mini', 'aria-label': '移除 ' + it.model, text: '✕', onclick: () => { draft.items.splice(i, 1); drawItems(); } })
        ]));
      });
    }
    function addItem(model, name, custom) {
      if (!model) return;
      const hit = draft.items.find((x) => x.model === model);
      if (hit) hit.qty += 1; else draft.items.push({ model: model, name: name, qty: 1, custom: custom });
      drawItems();
    }
    drawItems();

    body.appendChild(el('div', { class: 'label', text: '3．需求資訊' }));
    const need = el('input', { type: 'date', min: plus(0), value: draft.need });
    need.addEventListener('change', () => { draft.need = need.value; });
    const cust = el('input', { maxlength: '100', value: draft.cust, placeholder: '選填' });
    cust.addEventListener('input', () => { draft.cust = cust.value; });
    const note = el('textarea', { maxlength: '300', rows: '2', placeholder: '選填' });
    note.value = draft.note; note.addEventListener('input', () => { draft.note = note.value; });
    const urgent = el('input', { type: 'checkbox', id: 'o-urgent' });
    urgent.checked = draft.urgent; urgent.addEventListener('change', () => { draft.urgent = urgent.checked; });
    body.appendChild(el('div', { class: 'grid2' }, [field('需求日（客戶要的日期，選填）', need), field('客戶或專案', cust)]));
    body.appendChild(field('備註', note));
    body.appendChild(el('label', { class: 'urgent', for: 'o-urgent' }, [urgent, el('span', { text: '急件（送出後立刻 Email 通知訂貨 PM）' })]));

    const msg = el('p', { class: 'warn small', role: 'alert' });
    const send = el('button', { class: 'btn btn-primary big', text: '送出申請' });
    send.addEventListener('click', async () => {
      msg.textContent = '';
      if (!draft.items.length) { msg.textContent = '請至少加一個型號'; return; }
      if (draft.items.some((x) => !(x.qty > 0))) { msg.textContent = '數量要大於 0'; return; }
      send.disabled = true; send.textContent = '送出中…';
      try {
        const r = await X().api('orders.create', draft);
        X().toast('已送出 ' + r.id);
        draft = { brand: draft.brand, items: [], need: '', urgent: false, cust: '', note: '' };
        tab = 'mine'; load(true);
      } catch (e) { msg.textContent = e.message; send.disabled = false; send.textContent = '送出申請'; }
    });
    body.appendChild(msg);
    body.appendChild(send);
  }

  function confirmSwitch() {
    X().toast('換品牌會清空已加入的型號，再按一次確認');
    if (confirmSwitch.t && Date.now() - confirmSwitch.t < 3000) { confirmSwitch.t = 0; return true; }
    confirmSwitch.t = Date.now();
    return false;
  }

  /* ---------- 申請清單（我的申請／管理共用） ---------- */

  function progress(o) {
    const el = X().el;
    const at = STEP.indexOf(o.status);
    return el('div', { class: 'steps', 'aria-label': '進度：' + o.status },
      STEP.map((s, i) => el('div', { class: 'step' + (o.status === '已取消' ? ' x' : i <= at ? ' done' : '') }, [el('span', { text: s.replace('已通知訂貨 PM', '通知PM') })])));
  }

  function lineLink(o) {
    const text = '您好，想追蹤訂貨申請 ' + o.id + '（' + o.items.map((x) => x.model + '×' + x.qty).join('、') + '）。' +
      (o.need ? '客戶需求日 ' + o.need + '，' : '') + (o.eta ? '目前預計到台 ' + o.eta + '，' : '') + '請問有機會提早嗎？謝謝！';
    return 'https://line.me/R/share?text=' + encodeURIComponent(text);
  }

  function orderCard(o, mode) {
    const el = X().el;
    const cb = mode === 'manage' && o.canEdit && o.status !== '已取消' && o.status !== '已到貨'
      ? el('input', { type: 'checkbox', 'aria-label': '選擇 ' + o.id }) : null;
    if (cb) { cb.checked = !!picked[o.id]; cb.addEventListener('change', () => { if (cb.checked) picked[o.id] = true; else delete picked[o.id]; bulkBar(); }); }
    const act = [];
    if (o.late && mode === 'mine') act.push(el('a', { class: 'copy line', href: lineLink(o), target: '_blank', rel: 'noopener noreferrer', text: 'LINE 追蹤' }));
    if (mode === 'mine' && o.mine && o.status === '已登記') act.push(el('button', { class: 'copy', text: '取消申請', onclick: () => cancel(o) }));
    if (mode === 'manage' && o.canEdit && o.status !== '已取消' && o.status !== '已到貨') act.push(el('button', { class: 'copy', text: '取消此單', onclick: () => cancel(o) }));
    return el('div', { class: 'ocard' + (o.late ? ' late' : '') + (o.urgent && o.status === '已登記' ? ' urg' : '') }, [
      el('div', { class: 'ocard-top' }, [
        cb,
        el('b', { text: o.id }),
        el('span', { class: 'muted small', text: o.brand + '｜' + o.at + (mode === 'manage' ? '｜' + o.name : '') }),
        o.urgent ? el('span', { class: 'stag bad', text: '急件' }) : null,
        o.status === '已取消' ? el('span', { class: 'stag muted', text: '已取消' }) : null
      ]),
      el('div', { class: 'small', text: o.items.map((x) => x.model + ' × ' + x.qty).join('、') }),
      o.status !== '已取消' ? progress(o) : null,
      el('div', { class: 'small' + (o.late ? ' warn' : ' muted'), text: [
        o.need ? '需求日 ' + o.need : '', o.sl ? 'Schedule Line ' + o.sl : '', o.eta ? '預計到台 ' + o.eta : '',
        o.arrived ? '已到貨 ' + o.arrived : '', o.late ? '⚠ 趕不上需求日' : ''].filter(Boolean).join('　') }),
      o.cust || o.note || o.cancel ? el('div', { class: 'muted small', text: [o.cust ? '客戶／專案：' + o.cust : '', o.note ? '備註：' + o.note : '', o.cancel ? '取消原因：' + o.cancel : ''].filter(Boolean).join('　') }) : null,
      act.length ? el('div', { class: 'cust-act' }, act) : null
    ]);
  }

  function listOrders(body, list, mode) {
    const el = X().el;
    if (!list.length) { body.appendChild(el('p', { class: 'muted small', text: mode === 'mine' ? '還沒有訂貨申請' : '沒有符合的申請' })); return; }
    list.forEach((o) => body.appendChild(orderCard(o, mode)));
  }

  async function cancel(o) {
    const reason = o.mine ? '' : (window.prompt('取消原因（會通知申請人）', '') || '');
    try { await X().api('orders.cancel', { id: o.id, reason: reason }); X().toast('已取消 ' + o.id); load(true); }
    catch (e) { X().toast(e.message); }
  }

  /* ---------- 管理（PM／管理者；檢視者唯讀） ---------- */

  function manageTab(body) {
    const el = X().el;
    const FILTERS = [['open', '未完成'], ['已登記', '待處理'], ['已通知訂貨 PM', '已通知'], ['已下訂', '已下訂'], ['已到貨', '已到貨'], ['late', '趕不上'], ['all', '全部']];
    body.appendChild(el('div', { class: 'chips' }, FILTERS.map((f) =>
      el('button', { class: 'chip' + (filter === f[0] ? ' on' : ''), text: f[1], onclick: () => { filter = f[0]; picked = {}; render(); } }))));
    const brands = ['全部'].concat(Array.from(new Set(L.orders.map((o) => o.brand))));
    if (brands.length > 2) body.appendChild(el('div', { class: 'chips' }, brands.map((b) =>
      el('button', { class: 'chip small' + (brandF === b ? ' on' : ''), text: b, onclick: () => { brandF = b; render(); } }))));
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '匯出 CSV', onclick: exportCsv })
    ]));
    const list = L.orders.filter((o) => (brandF === '全部' || o.brand === brandF) && (
      filter === 'all' ? true : filter === 'open' ? o.status !== '已到貨' && o.status !== '已取消' :
      filter === 'late' ? o.late : o.status === filter));
    list.sort((a, b) => (b.urgent - a.urgent) || (a.need || '9').localeCompare(b.need || '9'));
    listOrders(body, list, 'manage');
    bulkBar();
  }

  function bulkBar() {
    const el = X().el;
    let b = document.getElementById('sv-bar'); if (b) b.remove();
    const ids = Object.keys(picked);
    if (!ids.length || tab !== 'manage') return;
    const st = el('select', { 'aria-label': '改成哪個狀態' }, STEP.slice(1).map((s) => el('option', { value: s, text: s })));
    const sl = el('input', { type: 'date', 'aria-label': 'Schedule Line', title: 'Schedule Line（選填）' });
    const go = el('button', { class: 'btn btn-primary', text: '套用' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const r = await X().api('orders.update', { ids: ids, status: st.value, sl: sl.value });
        picked = {}; X().toast('已更新 ' + r.updated + ' 張，已通知申請人'); load(true);
      } catch (e) { X().toast(e.message); go.disabled = false; }
    });
    b = el('div', { id: 'sv-bar', class: 'sv-bar wrap' }, [
      el('span', { text: '已選 ' + ids.length + ' 張' }), st,
      el('label', { class: 'small sl' }, ['Schedule Line', sl]), go,
      el('button', { class: 'btn btn-ghost', text: '清除', onclick: () => { picked = {}; render(); } })
    ]);
    document.body.appendChild(b);
  }

  async function exportCsv() {
    try {
      const d = await X().api('orders.export', {});
      const esc = (v) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
      const csv = '\ufeff' + [d.head].concat(d.rows).map((r) => r.map(esc).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = '訂貨申請_' + L.today + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { X().toast('匯出失敗：' + e.message); }
  }

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    input.id = input.id || 'of-' + (++fid);
    return el('div', { class: 'field' }, [el('label', { for: input.id, text: label }), input]);
  }

  window.GDOrders = {
    open(container, sub) { box = container; if (sub === 'new' || sub === 'mine' || sub === 'manage') tab = sub; load(!!sub); },
    close() { const b = document.getElementById('sv-bar'); if (b) b.remove(); picked = {}; }
  };
})();
