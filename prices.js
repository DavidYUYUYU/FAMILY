/* GD 業務總入口 — 查價頁面 v0.6.0
 * 價格只存在記憶體（不寫進瀏覽器儲存），登出或關閉分頁就消失。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, q = '', showAdv = false;

  const money = (n) => (n === null || n === undefined || isNaN(n) ? '—' : 'NT$' + Math.round(n).toLocaleString('en-US'));

  async function open(container) {
    box = container;
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '讀取價格表…' }));
    try { await X().loadPrices(); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '查價' }),
      el('button', { class: 'btn btn-ghost', text: '重新讀取', onclick: async () => { X().dropPrices(); open(box); } })
    ]);
  }

  function render() {
    const el = X().el, P = X().prices();
    box.textContent = '';
    box.appendChild(header());
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    body.appendChild(el('p', { class: 'muted small', text: P.file + '｜更新 ' + P.updated + '｜' + P.items.length + ' 個型號' }));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '打型號或品名，例如 sm58、glxd', maxlength: '60', value: q, 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    body.appendChild(input);
    if (P.canSI) {
      const adv = el('input', { type: 'checkbox', id: 'p-adv' }); adv.checked = showAdv;
      adv.addEventListener('change', () => { showAdv = adv.checked; draw(); });
      body.appendChild(el('label', { class: 'ck', for: 'p-adv' }, [adv, '顯示成本與毛利（只有你看得到）']));
      body.appendChild(el('p', { class: 'muted small', text: 'SI 規則：比經銷價至少高 ' + P.si.floor + '%，依序試 ' + P.si.steps.join('、') + '，取到 ' + P.si.unit + ' 元（' + ({ ceil: '無條件進位', round: '四捨五入', floor: '無條件捨去' }[P.si.mode]) + '）' }));
    }
    const list = el('div', { class: 'rows' });
    body.appendChild(list);

    function draw() {
      list.textContent = '';
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) { list.appendChild(el('p', { class: 'muted small', text: '輸入型號開始查價' })); return; }
      const hits = X().rank(P.items, toks, (it) => [[it.model, 2], [it.name, 1], [it.cat, 1]], 30);
      if (!hits.length) { list.appendChild(el('p', { class: 'muted small', text: '找不到符合的型號' })); return; }
      hits.forEach((h) => list.appendChild(card(h.it, h.m.fuzzy, P.canSI)));
    }
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; draw(); }, 150); });
    draw();
    input.focus();
  }

  function card(it, fuzzy, canSI) {
    const el = X().el;
    const cell = (label, v, cls) => el('div', { class: 'pcell' + (cls ? ' ' + cls : '') }, [el('span', { class: 'muted small', text: label }), el('b', { text: v })]);
    const cells = [cell('建議售價', money(it.msrp)), cell('經銷價', money(it.dealer))];
    if (it.vol !== null) cells.push(cell('量價' + (it.volq ? '（' + it.volq + ' 台以上）' : ''), money(it.vol)));
    if (it.demo !== null) cells.push(cell('展示機', money(it.demo)));
    if (canSI) cells.push(cell('SI 價（' + it.siTier + '）', money(it.si), 'si'));
    if (canSI && showAdv) {
      cells.push(cell('成本', money(it.cost)));
      cells.push(cell('經銷毛利', it.margin === null ? '—' : it.margin + '%'));
    }
    const text = it.model + (it.name ? ' ' + it.name : '') + '\n建議售價 ' + money(it.msrp);
    return el('div', { class: 'pcard' }, [
      el('div', { class: 'pcard-top' }, [
        el('b', { text: it.model }),
        fuzzy ? el('span', { class: 'fuzzy', text: '相近' }) : null,
        el('span', { class: 'muted small', text: [it.name, it.cat].filter(Boolean).join('｜') })
      ]),
      el('div', { class: 'pgrid' }, cells),
      canSI ? el('p', { class: 'muted small', text: it.siWhy }) : null,
      el('div', { class: 'cust-act' }, [el('button', { class: 'copy', text: '複製型號與建議售價', onclick: () => {
        navigator.clipboard.writeText(text).then(() => X().toast('已複製'), () => X().toast('無法複製'));
      } })])
    ]);
  }

  window.GDPrices = { open: open, close() {} };
})();
