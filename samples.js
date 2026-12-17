/* GD 業務總入口 — 樣品借還頁面 v0.3.0
 * 用 app.js 提供的 window.GDX（api、el、toast、模糊搜尋）。所有文字用 textContent，不用 innerHTML。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let S = null;            // samples.list 回來的資料
  let tab = 'list', filter = '全部', query = '', picked = {};
  let box = null;

  const STATUS_CLS = { '在庫': 'ok', '申請中': 'info', '借出中': 'busy', '維修中': 'warn', '停用': 'muted', '已歸還': 'ok', '已拒絕': 'muted', '已取消': 'muted' };
  const tag = (s, extra) => X().el('span', { class: 'stag ' + (STATUS_CLS[s] || '') + (extra ? ' ' + extra : ''), text: s });
  const plusDays = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  async function load() {
    const el = X().el;
    box.textContent = '';
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    try {
      S = await X().api('samples.list');
    } catch (e) {
      box.textContent = '';
      box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message }));
      return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '樣品借還' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: load })
    ]);
  }

  function render() {
    const el = X().el;
    const oldBar = document.getElementById('sv-bar');
    if (oldBar) oldBar.remove();
    box.textContent = '';
    box.appendChild(header());
    const mine = S.loans.filter((l) => l.mine && (l.status === '申請中' || l.status === '借出中'));
    const active = S.loans.filter((l) => l.status === '借出中' || l.status === '申請中');
    const pending = S.loans.filter((l) => l.status === '申請中');
    const tabs = [['list', '樣品清單', S.samples.length], ['mine', '我的借用', mine.length], ['active', '借出中', active.length]];
    if (S.isManager) tabs.push(['admin', '管理', pending.length]);
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'list') listTab(body);
    if (tab === 'mine') loanList(body, S.loans.filter((l) => l.mine), true, '你還沒有借用紀錄');
    if (tab === 'active') loanList(body, active, false, '目前沒有借出中的樣品');
    if (tab === 'admin' && S.isManager) adminTab(body);
  }

  /* ---------- 樣品清單：搜尋、篩選、勾選後申請 ---------- */

  function listTab(body) {
    const el = X().el;
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋型號、序號、樣品編號（可用掃描槍）', 'aria-label': '搜尋樣品', maxlength: '60', value: query, autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    const listBox = el('div', { class: 'rows' });
    const statuses = ['全部', '在庫', '申請中', '借出中', '維修中', '停用'];
    const chips = el('div', { class: 'chips' }, statuses.map((s) =>
      el('button', { class: 'chip' + (filter === s ? ' on' : ''), text: s, onclick: () => { filter = s; render(); } })));
    body.appendChild(input);
    body.appendChild(chips);
    body.appendChild(listBox);

    function draw() {
      listBox.textContent = '';
      let items = S.samples.filter((s) => filter === '全部' || s.status === filter);
      const toks = query.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) items = X().rank(items, toks, (s) => [[s.model, 2], [s.serial, 2], [s.id, 2], [s.name, 1], [s.loc, 1]], 500).map((r) => r.it);
      if (!items.length) listBox.appendChild(el('p', { class: 'muted small', text: S.samples.length ? '找不到符合的樣品' : '還沒有樣品資料' + (S.isManager ? '，到「管理」新增' : '') }));
      items.forEach((s) => {
        const can = s.status === '在庫';
        const cb = can ? el('input', { type: 'checkbox', 'aria-label': '選擇 ' + s.model + ' ' + s.serial }) : null;
        if (cb) { cb.checked = !!picked[s.id]; cb.addEventListener('change', () => { if (cb.checked) picked[s.id] = true; else delete picked[s.id]; bar(); }); }
        listBox.appendChild(el('div', { class: 'srow' }, [
          cb || el('span', { class: 'cb-space' }),
          el('button', { class: 'srow-main', onclick: () => openSample(s) }, [
            el('b', { text: s.model }),
            el('span', { class: 'muted small', text: [s.serial ? '序號 ' + s.serial : '', s.id, s.loc].filter(Boolean).join('｜') })
          ]),
          tag(s.status)
        ]));
      });
    }
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = input.value; draw(); }, 150); });
    // 掃描槍掃完會送 Enter：只有一台符合且在庫時自動勾選
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const hit = S.samples.filter((s) => s.serial && X().norm(s.serial) === X().norm(input.value));
      if (hit.length === 1 && hit[0].status === '在庫') { picked[hit[0].id] = true; input.value = ''; query = ''; draw(); bar(); X().toast('已選 ' + hit[0].model); }
    });
    draw();
    bar();
  }

  function bar() {
    const el = X().el;
    let b = document.getElementById('sv-bar');
    if (b) b.remove();
    const ids = Object.keys(picked);
    if (!ids.length || tab !== 'list') return;
    b = el('div', { id: 'sv-bar', class: 'sv-bar' }, [
      el('span', { text: '已選 ' + ids.length + ' 台' }),
      el('button', { class: 'btn btn-ghost', text: '清除', onclick: () => { picked = {}; render(); } }),
      el('button', { class: 'btn btn-primary', text: '申請借用', onclick: applyForm })
    ]);
    document.body.appendChild(b);
  }

  function applyForm() {
    const el = X().el;
    const ids = Object.keys(picked);
    const items = S.samples.filter((s) => picked[s.id]);
    const target = el('input', { id: 'f-target', maxlength: '100', required: true, placeholder: '例如：○○音響、△△活動' });
    const purpose = el('textarea', { id: 'f-purpose', maxlength: '300', rows: '3', placeholder: '展示、測試、活動使用…' });
    const due = el('input', { id: 'f-due', type: 'date', min: plusDays(0), max: plusDays(90), value: plusDays(7), required: true });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const send = el('button', { class: 'btn btn-primary', text: '送出申請' });
    send.addEventListener('click', async () => {
      msg.textContent = '';
      if (!target.value.trim()) { msg.textContent = '請填借用對象'; return; }
      send.disabled = true; send.textContent = '送出中…';
      try {
        await X().api('samples.apply', { sids: ids, target: target.value, purpose: purpose.value, due: due.value });
        picked = {}; closeModal(); X().toast('已送出，等管理人核准'); tab = 'mine'; load();
      } catch (e) { msg.textContent = e.message; send.disabled = false; send.textContent = '送出申請'; }
    });
    modal('申請借用 ' + ids.length + ' 台', [
      el('ul', { class: 'mlist' }, items.map((s) => el('li', { text: s.model + (s.serial ? '　序號 ' + s.serial : '') }))),
      field('借用對象（必填）', target), field('用途', purpose), field('預計歸還日（最長 90 天）', due),
      msg, el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), send])
    ]);
  }

  /* ---------- 借用清單 ---------- */

  function loanList(body, loans, withCancel, empty) {
    const el = X().el;
    if (!loans.length) { body.appendChild(el('p', { class: 'muted small', text: empty })); return; }
    loans.forEach((l) => {
      const act = [];
      if (withCancel && l.status === '申請中') act.push(el('button', { class: 'copy', text: '取消申請', onclick: () => change('samples.cancel', { id: l.id }, '已取消') }));
      body.appendChild(el('div', { class: 'lrow' + (l.overdue ? ' late' : '') }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), tag(l.status), l.overdue ? tag('逾期', 'bad') : null]),
        el('div', { class: 'muted small', text: [l.serial ? '序號 ' + l.serial : '', l.sid, withCancel ? '' : l.name].filter(Boolean).join('｜') }),
        el('div', { class: 'small', text: [l.target ? '對象 ' + l.target : '', l.status === '借出中' || l.status === '申請中' ? '應還 ' + l.due : '', l.back ? '已還 ' + l.back + (l.cond ? '（' + l.cond + '）' : '') : ''].filter(Boolean).join('　') }),
        act.length ? el('div', { class: 'cust-act' }, act) : null
      ]));
    });
  }

  async function change(action, data, okText) {
    try { await X().api(action, data); X().toast(okText); closeModal(); load(); }
    catch (e) { X().toast(e.message); }
  }

  /* ---------- 管理（只有管理人看得到；後端也會再檢查一次） ---------- */

  function adminTab(body) {
    const el = X().el;
    const pending = S.loans.filter((l) => l.status === '申請中');
    const out = S.loans.filter((l) => l.status === '借出中').sort((a, b) => (a.due || '').localeCompare(b.due || ''));

    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-primary', text: '＋ 新增樣品', onclick: () => sampleForm(null) }),
      el('button', { class: 'btn btn-outline', text: '匯出借用紀錄（CSV）', onclick: exportCsv })
    ]));

    body.appendChild(el('div', { class: 'label', text: '待審核（' + pending.length + '）' }));
    if (!pending.length) body.appendChild(el('p', { class: 'muted small', text: '沒有待審核的申請' }));
    pending.forEach((l) => {
      const reason = el('input', { maxlength: '300', placeholder: '拒絕原因（選填）', 'aria-label': '拒絕原因' });
      body.appendChild(el('div', { class: 'lrow' }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), el('span', { class: 'muted small', text: l.serial ? '序號 ' + l.serial : l.sid })]),
        el('div', { class: 'small', text: l.name + '｜對象 ' + l.target + '｜應還 ' + l.due }),
        l.purpose ? el('div', { class: 'muted small', text: '用途：' + l.purpose }) : null,
        el('div', { class: 'cust-act' }, [
          el('button', { class: 'copy primary', text: '核准借出', onclick: () => change('samples.approve', { id: l.id }, '已核准') }),
          reason,
          el('button', { class: 'copy', text: '拒絕', onclick: () => change('samples.reject', { id: l.id, note: reason.value }, '已拒絕') })
        ])
      ]));
    });

    body.appendChild(el('div', { class: 'label', text: '借出中，依應還日排序（' + out.length + '）' }));
    if (!out.length) body.appendChild(el('p', { class: 'muted small', text: '沒有借出中的樣品' }));
    out.forEach((l) => {
      const cond = el('select', { 'aria-label': '歸還狀況' }, ['良好', '損壞', '缺件'].map((c) => el('option', { value: c, text: c })));
      const note = el('input', { maxlength: '300', placeholder: '備註（選填）', 'aria-label': '歸還備註' });
      body.appendChild(el('div', { class: 'lrow' + (l.overdue ? ' late' : '') }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), l.overdue ? tag('逾期', 'bad') : null]),
        el('div', { class: 'small', text: l.name + '｜對象 ' + l.target + '｜應還 ' + l.due }),
        el('div', { class: 'cust-act' }, [cond, note,
          el('button', { class: 'copy primary', text: '登記歸還', onclick: () => change('samples.return', { id: l.id, cond: cond.value, note: note.value }, '已登記歸還') })])
      ]));
    });
  }

  function sampleForm(s) {
    const el = X().el;
    const f = {
      brand: el('input', { maxlength: '30', value: s ? s.brand : 'Shure' }),
      model: el('input', { maxlength: '60', value: s ? s.model : '', required: true }),
      serial: el('input', { maxlength: '60', value: s ? s.serial : '', placeholder: '可用掃描槍輸入' }),
      name: el('input', { maxlength: '200', value: s ? s.name : '' }),
      loc: el('input', { maxlength: '60', value: s ? s.loc : '', placeholder: '例如：辦公室、測試空間' }),
      note: el('textarea', { maxlength: '300', rows: '2' }),
      status: el('select', {}, ['在庫', '維修中', '停用'].concat(s && (s.status === '申請中' || s.status === '借出中') ? [s.status] : [])
        .map((x) => el('option', { value: x, text: x })))
    };
    if (s) { f.note.value = s.note; f.status.value = s.status; }
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const save = el('button', { class: 'btn btn-primary', text: '儲存' });
    save.addEventListener('click', async () => {
      msg.textContent = '';
      if (!f.model.value.trim()) { msg.textContent = '型號必填'; return; }
      save.disabled = true;
      try {
        const data = {}; Object.keys(f).forEach((k) => { data[k] = f[k].value; });
        if (s) data.id = s.id;
        const r = await X().api('samples.save', data);
        closeModal(); X().toast('已儲存 ' + r.id); load();
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    modal(s ? '編輯 ' + s.id : '新增樣品', [
      field('品牌', f.brand), field('型號（必填）', f.model), field('序號', f.serial), field('名稱說明', f.name),
      field('存放位置', f.loc), field('狀態', f.status), field('備註', f.note), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), save])
    ]);
  }

  async function exportCsv() {
    try {
      const d = await X().api('samples.export');
      const esc = (v) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
      const csv = '\ufeff' + [d.head].concat(d.rows).map((r) => r.map(esc).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = '樣品借用紀錄_' + S.today + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { X().toast('匯出失敗：' + e.message); }
  }

  /* ---------- 單台樣品：歷史紀錄 ---------- */

  async function openSample(s) {
    const el = X().el;
    const hist = el('div', { class: 'rows' }, [el('p', { class: 'muted small', text: '載入借用紀錄…' })]);
    modal(s.model + (s.serial ? '　' + s.serial : ''), [
      el('p', { class: 'small' }, [tag(s.status), document.createTextNode('　' + [s.id, s.brand, s.loc].filter(Boolean).join('｜'))]),
      s.name ? el('p', { class: 'small', text: s.name }) : null,
      s.note ? el('p', { class: 'muted small', text: '備註：' + s.note }) : null,
      el('div', { class: 'label', text: '借用紀錄' }), hist,
      el('div', { class: 'mact' }, [
        S.isManager ? el('button', { class: 'btn btn-outline', text: '編輯樣品', onclick: () => sampleForm(s) }) : null,
        el('button', { class: 'btn btn-primary', text: '關閉', onclick: closeModal })
      ])
    ]);
    try {
      const list = await X().api('samples.history', { sid: s.id });
      hist.textContent = '';
      if (!list.length) hist.appendChild(el('p', { class: 'muted small', text: '還沒有借用紀錄' }));
      list.forEach((l) => hist.appendChild(el('div', { class: 'row' }, [
        el('span', { text: l.name + (l.target ? '｜' + l.target : '') }),
        el('span', { class: 'row-r', text: [l.status, l.out ? '借 ' + l.out : '', l.back ? '還 ' + l.back : '', l.cond].filter(Boolean).join('・') })
      ])));
    } catch (e) { hist.textContent = '讀取失敗：' + e.message; }
  }

  /* ---------- 小工具：表單欄位、彈出視窗 ---------- */

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    const id = input.id || 'sf-' + (++fid);
    input.id = id;
    return el('div', { class: 'field' }, [el('label', { for: id, text: label }), input]);
  }

  function modal(title, kids) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'sv-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'sv-modal') closeModal(); } }, [
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [el('h2', { text: title })].concat(kids))
    ]);
    document.body.appendChild(m);
    const first = m.querySelector('input,select,textarea,button');
    if (first) first.focus();
  }
  function closeModal() { const m = document.getElementById('sv-modal'); if (m) m.remove(); }

  window.GDSamples = {
    open(container) { box = container; tab = tab || 'list'; load(); },
    close() { closeModal(); const b = document.getElementById('sv-bar'); if (b) b.remove(); picked = {}; }
  };
})();
