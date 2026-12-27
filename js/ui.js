/* 畫面與操作 */
(function () {
  'use strict';
  const D = window.Data;
  const S = window.Sync;
  const { fmt } = window.Chart;
  const $ = s => document.querySelector(s);
  const main = $('#main');
  const dialog = $('#dialog');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = v => (v === null ? '－' : (v * 100).toFixed(1) + '%');
  const monthLabel = ym => { const [y, m] = D.parts(ym); return `${y}年${m}月`; };
  const personName = id => (D.person(id) || { name: '' }).name;

  const TABS = [
    ['entry', '登錄', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3'],
    ['people', '個人', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-7 8-7s8 3 8 7'],
    ['stores', '門市', 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-6h4v6'],
    ['region', '區域', 'M4 20V11h4v9M10 20V4h4v16M16 20v-6h4v6'],
    ['settings', '設定', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4']
  ];

  const view = {
    entryYm: D.thisMonth(), entryStore: null, extra: [],
    mode: 'month', ym: null, from: null, to: null,
    storeFilter: '', search: ''
  };
  let undoState = null;
  let toastTimer = 0;
  let installPrompt = null;
  let pendingImport = null;

  /* ---------- 小精靈 ---------- */
  const SPRITE = `<svg class="sprite" viewBox="0 0 96 100" aria-hidden="true">
    <path d="M20 58C4 50 2 34 10 31c9-3 17 10 18 20zM76 58c16-8 18-24 10-27-9-3-17 10-18 20z" fill="#fff" stroke="#2b2145" stroke-width="3" stroke-linejoin="round"/>
    <path d="M48 24c0-9 4-15 13-17 2 9-4 15-13 17z" fill="#46b978" stroke="#2b2145" stroke-width="3" stroke-linejoin="round"/>
    <path d="M48 20c20 0 31 21 31 42 0 20-13 32-31 32S17 82 17 62c0-21 11-42 31-42z" fill="#ffc83d" stroke="#2b2145" stroke-width="3"/>
    <g class="eyes" fill="#2b2145"><ellipse cx="37" cy="52" rx="3.6" ry="5"/><ellipse cx="59" cy="52" rx="3.6" ry="5"/></g>
    <circle cx="29" cy="61" r="4.5" fill="#ff9a8b"/><circle cx="67" cy="61" r="4.5" fill="#ff9a8b"/>
    <path d="M44 59q4 4 8 0" fill="none" stroke="#2b2145" stroke-width="3" stroke-linecap="round"/>
    <path d="M33 70h30v19H33z" fill="#fff" stroke="#2b2145" stroke-width="3" stroke-linejoin="round"/>
    <path d="M39 77h18M39 83h11" stroke="#2b2145" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`;

  const header = (title, says, extra = '') => `<header class="top"><div class="top-in">${extra}
    <h1>${title}</h1><div class="say">${SPRITE}<p id="says">${says}</p></div></div></header>`;

  /* ---------- 安裝 ---------- */
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isMobile = isIos || /Android/.test(ua);
  const inLine = /\bLine\//.test(ua);
  let installed = false;
  const canInstall = () => !installed && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone && (isMobile || Boolean(installPrompt));
  const installButton = () => (canInstall() ? `<button class="btn install" data-act="install">${isMobile ? '安裝到手機' : '安裝到電腦'}</button>` : '');
  /** 瀏覽器不能直接跳出安裝視窗時，改用步驟說明 */
  function installHelp() {
    const close = '<menu><button type="button" class="btn" data-act="close">知道了</button></menu>';
    if (inLine) {
      const link = new URL(location.href);
      link.searchParams.set('openExternalBrowser', '1');
      link.hash = '';
      return openDialog(`<h2>先用瀏覽器開啟</h2><p>LINE 裡面不能安裝。按下面的按鈕改用手機瀏覽器開啟，再按一次「安裝到手機」。</p>
        <menu><button type="button" class="btn ghost" data-act="close">取消</button><a class="btn" href="${esc(link.href)}">用瀏覽器開啟</a></menu>`);
    }
    openDialog(isIos
      ? `<h2>安裝到 iPhone 或 iPad</h2><p>Apple 不開放網頁直接安裝，請照這三步：</p><ol class="steps"><li>用 Safari 開啟這個網頁，按「分享」（方框加向上箭頭）。</li><li>往下滑，選「加入主畫面」。</li><li>按右上角的「加入」。</li></ol>${close}`
      : `<h2>安裝到手機</h2><p>如果已經裝過，直接從手機主畫面開啟「業績小精靈」。還沒裝過，請照這兩步：</p><ol class="steps"><li>用 Chrome 開啟這個網頁，按右上角的「⋮」。</li><li>選「加到主畫面」或「安裝應用程式」。</li></ol>${close}`);
  }

  /* ---------- 共用元件 ---------- */
  function currentPeriod() {
    return D.period(view.mode, view.ym, view.from, view.to);
  }
  function periodBar() {
    const p = currentPeriod();
    const modes = [['month', '單月'], ['half', '半年'], ['year', '全年'], ['range', '自訂']];
    return `<section class="period" aria-label="統計期間">
      <div class="seg">${modes.map(([k, t]) => `<button data-act="mode" data-v="${k}" aria-pressed="${view.mode === k}">${t}</button>`).join('')}</div>
      ${view.mode === 'range'
        ? `<div class="range"><label>從<input type="month" id="from" value="${view.from}"></label><label>到<input type="month" id="to" value="${view.to}"></label></div>`
        : `<div class="step"><button data-act="step" data-v="-1" aria-label="往前">‹</button><b>${p.label}</b><button data-act="step" data-v="1" aria-label="往後">›</button></div>`}
      <button class="plain" data-act="export">匯出 Excel</button>
    </section>`;
  }
  const split = s => {
    const w = v => (s.total ? v / s.total * 100 : 0);
    return `<span class="split" aria-hidden="true">${s.r ? `<i class="renew" style="width:${w(s.r)}%"></i>` : ''}${s.n ? `<i class="new" style="width:${w(s.n)}%"></i>` : ''}</span>`;
  };
  function totals(s, extra = '') {
    return `<section class="totals"><div class="big"><strong>${fmt(s.total)}</strong><span>張大單</span></div>
      <dl><div><dt><i class="key new"></i>新約</dt><dd>${fmt(s.n)}<small>${pct(s.total ? s.n / s.total : null)}</small></dd></div>
      <div><dt><i class="key renew"></i>續約</dt><dd>${fmt(s.r)}<small>${pct(s.total ? s.r / s.total : null)}</small></dd></div>${extra}</dl></section>`;
  }
  function growthItem(label, v) {
    if (v === null) return `<div><dt>${label}</dt><dd class="none">資料不足</dd></div>`;
    return `<div><dt>${label}</dt><dd class="${v < 0 ? 'down' : 'up'}">${v < 0 ? '▼' : '▲'} ${Math.abs(v * 100).toFixed(1)}%</dd></div>`;
  }
  function growths(p, filter) {
    const prev = { month: ['比上個月', 1], half: ['比上個半年', 6] }[p.mode];
    return (prev ? growthItem(prev[0], D.growth(p.months, prev[1], filter)) : '') + growthItem('比去年同期', D.growth(p.months, 12, filter));
  }
  function rankList(groups, nameOf, href, noteOf) {
    const max = Math.max(1, ...groups.map(g => g.total));
    return `<ol class="ranks">${groups.map(g => `<li><a href="${href(g.id)}">
      <span class="no${g.rank <= 3 && g.total ? ' top3' : ''}">${g.rank}</span>
      <span class="who"><b>${esc(nameOf(g.id))}</b>${noteOf ? `<small>${esc(noteOf(g.id))}</small>` : ''}</span>
      <span class="num">${fmt(g.total)}</span>
      <span class="track"><span style="width:${g.total / max * 100}%">${split(g)}</span></span></a></li>`).join('')}</ol>`;
  }
  function trend(p, filter) {
    const months = p.mode === 'month' ? D.between(D.shift(view.ym, -11), view.ym) : p.months;
    const data = D.byMonth(months, filter);
    if (!data.some(d => d.has)) return '';
    return { html: `<section><h2>每月趨勢</h2><div class="chart" id="chart"></div>
      <details><summary>看每月數字</summary>${table(['月份', '新約', '續約', '總數'], data.filter(d => d.has).map(d => [monthLabel(d.ym), fmt(d.n), fmt(d.r), fmt(d.total)]))}</details></section>`, data };
  }
  const table = (head, body, foot) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${body.map(r => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody>
    ${foot ? `<tfoot><tr>${foot.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr></tfoot>` : ''}</table></div>`;
  const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const emptyBox = text => `<section class="empty"><p>${text}</p><p><a class="btn" href="#entry">登錄業績</a> <button class="btn ghost" data-act="pick-xlsx">匯入督導表格</button></p></section>`;
  const storeTone = id => { const s = D.store(id); return s ? s.name : '未設定門市'; };

  /* ---------- 登錄 ---------- */
  function entryRows() {
    const sid = view.entryStore, ym = view.entryYm;
    return D.state.people.filter(p =>
      (p.active && p.storeId === sid) || D.getRecord(p.id, sid, ym) || view.extra.includes(`${p.id}|${sid}|${ym}`))
      .sort((a, b) => (b.storeId === sid) - (a.storeId === sid));
  }
  function entrySays() {
    const list = entryRows();
    if (!D.state.people.length) return '先新增夥伴，或匯入現有的督導表格，我就能開始統計。';
    if (!list.length) return '這間門市還沒有夥伴，按下方按鈕新增。';
    const left = list.filter(p => !D.getRecord(p.id, view.entryStore, view.entryYm)).length;
    const m = D.parts(view.entryYm)[1];
    return left ? `${esc(D.storeName(view.entryStore))} ${m}月還有 ${left} 位沒填。` : `${esc(D.storeName(view.entryStore))} ${m}月都填好了！`;
  }
  function entrySummary() {
    const s = D.sum(D.query({ months: [view.entryYm], sid: view.entryStore }));
    return `<span>門市合計</span><span><i class="key new"></i>新約 <b>${fmt(s.n)}</b></span><span><i class="key renew"></i>續約 <b>${fmt(s.r)}</b></span><strong>${fmt(s.total)} 張</strong>`;
  }
  function entryNote(p) {
    const sid = view.entryStore, ym = view.entryYm;
    const notes = [];
    if (p.storeId !== sid) notes.push(`支援，原屬${D.storeName(p.storeId)}`);
    const away = D.groupBy(D.query({ months: [ym], pid: p.id }).filter(x => x.sid !== sid), 'sid');
    if (away.length) notes.push('另有 ' + away.map(g => `${D.storeName(g.id)} ${fmt(g.total)}`).join('、'));
    const last = D.getRecord(p.id, sid, D.shift(ym, -1));
    if (last) notes.push(`上月 ${fmt(last.n)} + ${fmt(last.r)}`);
    return notes.join('；');
  }
  function pageEntry() {
    const stores = D.state.stores.filter(s => s.active);
    if (!stores.some(s => s.id === view.entryStore)) view.entryStore = stores.length ? stores[0].id : null;
    const list = entryRows();
    const rows = list.map(p => {
      const rec = D.getRecord(p.id, view.entryStore, view.entryYm);
      return `<li class="slip" data-pid="${p.id}">
        <div class="who"><b>${esc(p.name)}</b>${p.type ? `<span class="type">${p.type}</span>` : ''}<small>${esc(entryNote(p))}</small></div>
        <label>新約張數<input inputmode="decimal" autocomplete="off" data-k="n" value="${rec ? rec.n : ''}"></label>
        <label>續約張數<input inputmode="decimal" autocomplete="off" data-k="r" value="${rec ? rec.r : ''}"></label>
        <output>${rec ? fmt(D.round(rec.n + rec.r)) : '－'}</output></li>`;
    }).join('');
    main.innerHTML = header('登錄業績', entrySays(), installButton()) + `<div class="page">
      <section class="pickers">
        <div class="step"><button data-act="entry-step" data-v="-1" aria-label="上個月">‹</button><b>${monthLabel(view.entryYm)}</b><button data-act="entry-step" data-v="1" aria-label="下個月">›</button></div>
        <label class="field">業績歸屬門市<select id="entry-store">${options(stores.map(s => [s.id, s.name]), view.entryStore)}</select></label>
      </section>
      ${list.length ? `<ul class="slips">${rows}</ul><div class="sum" id="entry-sum">${entrySummary()}</div>` : ''}
      <section class="actions">
        <button class="btn" data-act="edit-person" data-store="${view.entryStore}">新增夥伴</button>
        ${D.state.people.length ? '<button class="btn ghost" data-act="add-support">加入支援夥伴</button>' : '<button class="btn ghost" data-act="pick-xlsx">匯入督導表格</button>'}
      </section>
      <p class="hint" id="sync-line">${syncLine()}</p>
      <p class="hint">輸入後自動儲存，可填小數，例如 14.5。支援的業績會算進上方選擇的門市。兩格都清空等於沒有登錄。</p></div>`;
  }
  function syncText() {
    const time = S.lastSync ? new Date(S.lastSync).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }) : '';
    return {
      idle: '尚未登入，資料只存在這台裝置。',
      syncing: '同步中…',
      ok: `已同步到雲端${time ? '，' + time : ''}。`,
      offline: '目前連不上雲端，已先存在這台裝置，連上後會自動同步。',
      error: '雲端沒有接受這次同步，資料已存在這台裝置。若持續出現，請檢查 Supabase 專案是否暫停。',
      signin: '登入已過期，請重新登入才能繼續同步。',
      choose: '請先選擇要保留哪一份資料。'
    }[S.status];
  }
  const syncLine = () => (S.enabled ? syncText() + (S.email ? '' : ' <a href="#settings">登入同步</a>') : '');
  // 回傳 null 代表空白，undefined 代表格式不對
  function parseCount(text) {
    const s = text.trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    if (!s) return null;
    return /^(\d{1,5}(\.\d{0,2})?|\.\d{1,2})$/.test(s) ? Number(s) : undefined;
  }
  function onEntryInput(input) {
    const row = input.closest('.slip');
    const [n, r] = ['n', 'r'].map(k => {
      const el = row.querySelector(`[data-k="${k}"]`);
      const v = parseCount(el.value);
      el.setAttribute('aria-invalid', v === undefined);
      return v;
    });
    const out = row.querySelector('output');
    if (n === undefined || r === undefined) {
      out.textContent = '請填數字';
      out.className = 'bad';
      return;
    }
    out.className = '';
    out.textContent = n === null && r === null ? '－' : fmt(D.round((n || 0) + (r || 0)));
    const key = `${row.dataset.pid}|${view.entryStore}|${view.entryYm}`;
    if (!view.extra.includes(key)) view.extra.push(key);
    commit(() => D.setRecord(row.dataset.pid, view.entryStore, view.entryYm, n, r));
    view.ym = view.entryYm;
    $('#entry-sum').innerHTML = entrySummary();
    $('#says').innerHTML = entrySays();
  }

  /* ---------- 個人 ---------- */
  function peopleGroups(p) {
    const q = view.search.trim();
    const groups = D.groupBy(D.query({ months: p.months, sid: view.storeFilter }), 'pid');
    return D.rank(groups).filter(g => !q || personName(g.id).includes(q));
  }
  function peopleList(p) {
    const groups = peopleGroups(p);
    return groups.length
      ? rankList(groups, personName, id => '#people/' + id, id => { const x = D.person(id); return [storeTone(x.storeId), x.type, x.active ? '' : '已離職'].filter(Boolean).join('，'); })
      : `<p class="hint">${p.label}沒有符合的業績。</p>`;
  }
  function pagePeople() {
    const p = currentPeriod();
    const all = D.rank(D.groupBy(D.query({ months: p.months, sid: view.storeFilter }), 'pid'));
    const says = all.length ? `${p.label}${view.storeFilter ? esc(D.storeName(view.storeFilter)) : ''}第一名是${esc(personName(all[0].id))}，共 ${fmt(all[0].total)} 張。` : `${p.label}還沒有業績。`;
    main.innerHTML = header('個人業績', says) + `<div class="page">${periodBar()}
      <section class="filters"><label class="field">門市<select id="store-filter">${options([['', '全部門市'], ...D.state.stores.map(s => [s.id, s.name])], view.storeFilter)}</select></label>
      <label class="field">找夥伴<input type="search" id="search" value="${esc(view.search)}" placeholder="輸入姓名"></label></section>
      <section id="people-list">${peopleList(p)}</section></div>`;
  }
  function pagePerson(id) {
    const x = D.person(id);
    if (!x) return void (location.hash = '#people');
    const p = currentPeriod();
    const s = D.sum(D.query({ months: p.months, pid: id }));
    const cum = mode => {
      const q = D.period(mode, p.mode === 'range' ? view.to : view.ym);
      const months = D.byMonth(q.months, { pid: id }).filter(m => m.has);
      const t = D.sum(months);
      return [q.label + '累積', fmt(t.n), fmt(t.r), fmt(t.total), months.length ? fmt(D.round(t.total / months.length)) : '－'];
    };
    const stores = D.groupBy(D.query({ months: p.months, pid: id }), 'sid').sort((a, b) => b.total - a.total);
    const share = (v, whole) => pct(whole ? v / whole : null);
    const t = trend(p, { pid: id });
    main.innerHTML = header(esc(x.name), `${p.label}${s.total ? `簽了 ${fmt(s.total)} 張大單。` : '還沒有業績。'}`, '<a class="back" href="#people">‹ 個人業績</a>') + `<div class="page">
      <p class="meta">${esc(storeTone(x.storeId))}${x.type ? '，' + x.type : ''}${x.active ? '' : '，已離職'}<button class="plain" data-act="edit-person" data-id="${x.id}">修改資料</button></p>
      ${periodBar()}${totals(s, growths(p, { pid: id }))}${t ? t.html : ''}
      <section><h2>累積與月平均</h2>${table(['期間', '新約', '續約', '總數', '月平均'], [cum('half'), cum('year')])}<p class="hint">月平均以有登錄業績的月份計算。</p></section>
      ${stores.length ? `<section><h2>占門市業績的比例</h2>${table(['歸屬門市', '新約', '占比', '續約', '占比'], stores.map(g => {
        const w = D.sum(D.query({ months: p.months, sid: g.id }));
        return [esc(D.storeName(g.id)), fmt(g.n), share(g.n, w.n), fmt(g.r), share(g.r, w.r)];
      }))}</section>` : ''}</div>`;
    if (t) window.Chart.draw($('#chart'), t.data);
  }

  /* ---------- 門市 ---------- */
  function storeGroups(p) {
    const got = new Map(D.groupBy(D.query({ months: p.months }), 'sid').map(g => [g.id, g]));
    return D.state.stores.filter(s => s.active || got.has(s.id)).map(s => got.get(s.id) || { id: s.id, n: 0, r: 0, total: 0, months: 0 });
  }
  function pageStores() {
    const p = currentPeriod();
    const groups = storeGroups(p);
    const s = D.sum(groups);
    const missing = groups.filter(g => !g.total).length;
    main.innerHTML = header('門市月報表', missing ? `${p.label}有 ${missing} 間門市還沒有業績。` : `${p.label}，${groups.length} 間門市都有業績了。`) + `<div class="page">${periodBar()}
      <section>${table(['門市', '新約', '續約', '大單總數', '去年同期'], groups.map(g => {
        const v = D.growth(p.months, 12, { sid: g.id });
        return [`<a href="#stores/${g.id}">${esc(D.storeName(g.id))}</a>`, fmt(g.n), fmt(g.r), `<b>${fmt(g.total)}</b>`, v === null ? '－' : `${v < 0 ? '▼' : '▲'} ${Math.abs(v * 100).toFixed(1)}%`];
      }), ['區域合計', fmt(s.n), fmt(s.r), fmt(s.total), ''])}<p class="hint">點門市名稱看新續約占比、趨勢和夥伴排名。</p></section></div>`;
  }
  function pageStore(id) {
    const st = D.store(id);
    if (!st) return void (location.hash = '#stores');
    const p = currentPeriod();
    const s = D.sum(D.query({ months: p.months, sid: id }));
    const people = D.rank(D.groupBy(D.query({ months: p.months, sid: id }), 'pid'));
    const pos = D.rank(storeGroups(p)).find(g => g.id === id);
    const t = trend(p, { sid: id });
    main.innerHTML = header(esc(st.name), s.total ? `${p.label}在區域排第 ${pos.rank} 名。` : `${p.label}還沒有業績。`, '<a class="back" href="#stores">‹ 門市月報表</a>') + `<div class="page">
      ${periodBar()}${totals(s, growths(p, { sid: id }))}${t ? t.html : ''}
      ${people.length ? `<section><h2>夥伴排名</h2>${rankList(people, personName, i => '#people/' + i, i => (D.person(i).storeId === id ? D.person(i).type : `目前屬於${storeTone(D.person(i).storeId)}`))}</section>` : ''}</div>`;
    if (t) window.Chart.draw($('#chart'), t.data);
  }

  /* ---------- 區域 ---------- */
  function pageRegion() {
    const p = currentPeriod();
    const s = D.sum(D.query({ months: p.months }));
    const stores = D.rank(storeGroups(p));
    const people = D.rank(D.groupBy(D.query({ months: p.months }), 'pid'));
    const t = trend(p, {});
    main.innerHTML = header('桃竹區總業績', s.total ? `${p.label}門市第一名是${esc(D.storeName(stores[0].id))}，占區域 ${pct(stores[0].total / s.total)}。` : `${p.label}還沒有業績。`) + `<div class="page">${periodBar()}
      ${s.total ? totals(s, growths(p, {})) : emptyBox(`${p.label}還沒有登錄業績。`)}${t ? t.html : ''}
      ${s.total ? `<div class="two"><section><h2>門市排名</h2>${rankList(stores, D.storeName, id => '#stores/' + id)}</section>
      <section><h2>個人前 10 名</h2>${rankList(people.slice(0, 10), personName, id => '#people/' + id, id => storeTone(D.person(id).storeId))}<p><a href="#people">看全部夥伴</a></p></section></div>` : ''}</div>`;
    if (t) window.Chart.draw($('#chart'), t.data);
  }

  /* ---------- 設定 ---------- */
  function syncSection() {
    return `<section><h2>雲端同步</h2>${S.email ? `<p>${esc(S.email)}</p>` : ''}<p id="sync-line">${syncText()}</p>
      <div class="stack">${S.email ? '<button class="btn" data-act="sync-now">立即同步</button><button class="btn ghost" data-act="sign-out">登出</button>' : '<button class="btn" data-act="sign-in">登入</button>'}</div></section>`;
  }
  function pageSettings() {
    const { stores, people, settings, meta } = D.state;
    const count = Object.keys(D.state.records).length;
    const stale = !S.email && count && (!meta.lastBackup || (meta.changedAt > meta.lastBackup && Date.now() - meta.lastBackup > 14 * 864e5));
    const date = t => new Date(t).toLocaleDateString('zh-TW');
    const byStore = [...stores.map(s => [s.name, people.filter(p => p.storeId === s.id)]), ['未設定門市', people.filter(p => !D.store(p.storeId))]].filter(g => g[1].length);
    main.innerHTML = header('設定', stale ? '資料只存在這台裝置，記得備份一份到雲端硬碟或 LINE。' : '門市、夥伴和備份都在這裡管理。') + `<div class="page two">
      <div>${S.enabled ? syncSection() : ''}<section><h2>匯入與備份</h2>
        <p>目前有 ${fmt(count)} 筆每月業績。${meta.lastBackup ? `上次備份：${date(meta.lastBackup)}。` : '還沒有備份過。'}</p>
        <div class="stack"><button class="btn" data-act="backup">下載備份</button><button class="btn ghost" data-act="pick-backup">從備份還原</button><button class="btn ghost" data-act="pick-xlsx">匯入督導表格 Excel</button></div>
        <p class="hint">${S.email ? '登入後，資料會存在這台裝置和你的雲端帳號。從備份還原會一併取代雲端資料。' : '資料只存在這台裝置的瀏覽器，不會上傳。換手機時，先下載備份，再到新手機還原。'}匯入 Excel 只讀姓名、職別和張數，不讀薪資與評分。</p></section>
      <section><h2>門市</h2><ul class="manage">${stores.map(s => `<li><button data-act="edit-store" data-id="${s.id}"><b>${esc(s.name)}</b><small>${s.active ? '' : '已停用'}</small></button></li>`).join('')}</ul>
        <p><button class="btn" data-act="edit-store">新增門市</button></p></section>
      <section><h2>考核年度</h2><label class="field">年度起算月份<select id="year-start">${options([['12', '12月（上半年 12～5月，下半年 6～11月）'], ['1', '1月（上半年 1～6月，下半年 7～12月）']], String(settings.yearStart))}</select></label></section>
      ${canInstall() ? `<section><h2>安裝</h2><p>裝好後會有自己的圖示，離線也能登錄。</p><p>${installButton()}</p></section>` : ''}</div>
      <section><h2>夥伴</h2>${byStore.map(([name, list]) => `<h3>${esc(name)}</h3><ul class="manage">${list.map(p => `<li><button data-act="edit-person" data-id="${p.id}"><b>${esc(p.name)}</b><small>${[p.type || '職別未填', p.active ? '' : '已離職'].filter(Boolean).join('，')}</small></button></li>`).join('')}</ul>`).join('') || '<p class="hint">還沒有夥伴。</p>'}
        <p><button class="btn" data-act="edit-person">新增夥伴</button></p></section></div>`;
  }

  /* ---------- 對話框 ---------- */
  function openDialog(html) {
    dialog.innerHTML = `<form method="dialog">${html}</form>`;
    // 焦點先放標題，手機才不會一開就跳出鍵盤或捲到底部
    const title = dialog.querySelector('h2');
    title.tabIndex = -1;
    title.autofocus = true;
    dialog.showModal();
  }
  const dlgButtons = (act, label, extra = '') => `<menu>${extra}<button type="button" class="btn ghost" data-act="close">取消</button><button type="button" class="btn" data-act="${act}">${label}</button></menu>`;

  function editPerson(id, storeId) {
    const p = D.person(id) || { id: '', name: '', type: '正職', storeId: storeId || view.entryStore || '', active: true };
    openDialog(`<h2>${id ? '修改夥伴資料' : '新增夥伴'}</h2><input type="hidden" name="id" value="${p.id}">
      <label class="field">姓名<input name="name" value="${esc(p.name)}" autocomplete="off" maxlength="20"></label>
      <label class="field">職別<select name="type">${options([...(p.type ? [] : [['', '未填']]), ['正職', '正職'], ['兼職', '兼職']], p.type)}</select></label>
      <label class="field">目前門市<select name="store">${options(D.state.stores.filter(s => s.active || s.id === p.storeId).map(s => [s.id, s.name]), p.storeId)}</select></label>
      ${id ? `<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>在職（取消後不再出現在登錄名單，業績保留）</label>
      <p class="hint">調店只要改「目前門市」，過去的業績會留在原本的門市。</p>` : ''}<p class="error" role="alert"></p>
      ${dlgButtons('save-person', '儲存', id ? '<button type="button" class="danger" data-act="delete-person">刪除</button>' : '')}`);
  }
  function editStore(id) {
    const s = D.store(id) || { id: '', name: '', active: true };
    const used = id && (D.query({ sid: id }).length || D.state.people.some(p => p.storeId === id));
    openDialog(`<h2>${id ? '修改門市' : '新增門市'}</h2><input type="hidden" name="id" value="${s.id}">
      <label class="field">門市名稱<input name="name" value="${esc(s.name)}" autocomplete="off" maxlength="20"></label>
      ${id ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}>營業中（取消後不再出現在登錄選單，業績保留）</label>` : ''}<p class="error" role="alert"></p>
      ${dlgButtons('save-store', '儲存', id && !used ? '<button type="button" class="danger" data-act="delete-store">刪除</button>' : '')}`);
  }
  function addSupport() {
    const shown = new Set(entryRows().map(p => p.id));
    const list = D.state.people.filter(p => p.active && !shown.has(p.id));
    if (!list.length) return toast('沒有其他門市的夥伴可以加入。');
    openDialog(`<h2>加入支援夥伴</h2><p>這位夥伴在${monthLabel(view.entryYm)}的這筆業績會算進「${esc(D.storeName(view.entryStore))}」。</p>
      <label class="field">夥伴<select name="pid">${options(list.map(p => [p.id, `${p.name}（${storeTone(p.storeId)}）`]))}</select></label>${dlgButtons('save-support', '加入')}`);
  }
  function signInDialog() {
    openDialog(`<h2>登入雲端同步</h2><p>手機和電腦登入同一個帳號，就會看到同一份資料。</p>
      <label class="field">電子郵件<input name="email" type="email" autocomplete="username"></label>
      <label class="field">密碼<input name="password" type="password" autocomplete="current-password"></label>
      <p class="error" role="alert"></p>${dlgButtons('do-sign-in', '登入')}`);
  }
  function chooseDialog({ cloud, local }) {
    openDialog(`<h2>要保留哪一份資料？</h2><p>這台裝置有 ${local} 筆每月業績，雲端有 ${cloud} 筆，內容不同。選定後，另一份會被取代。</p>
      <p class="hint">不確定的話，先下載這台裝置的備份。</p>
      <menu><button type="button" class="plain" data-act="backup">下載備份</button><button type="button" class="btn ghost" data-act="keep" data-v="local">用這台的</button><button type="button" class="btn ghost" data-act="keep" data-v="cloud">用雲端的</button></menu>`);
  }
  // 雲端資料更新時重畫；正在輸入或開著對話框就等離開後再畫
  let stalePage = false;
  function refresh() {
    const el = document.activeElement;
    if (dialog.open || (el && main.contains(el) && el.matches('input, select'))) stalePage = true;
    else { stalePage = false; render(); }
  }
  function onSync(kind, info) {
    if (kind === 'choose') return chooseDialog(info);
    if (kind === 'data') {
      if (!D.query({ months: [view.ym] }).length) view.ym = D.latestMonth();
      undoState = null; // 復原會蓋掉剛同步進來的資料
      $('#toast').classList.remove('on');
      return refresh();
    }
    const line = $('#sync-line');
    if (line) line.innerHTML = document.body.dataset.tab === 'settings' ? syncText() : syncLine();
  }
  function formError(text) {
    dialog.querySelector('.error').textContent = text;
  }

  /* ---------- 儲存、復原、提示 ---------- */
  function commit(fn) {
    try {
      fn();
      return true;
    } catch (e) {
      toast('儲存失敗，裝置空間可能不足。請先到設定下載備份。');
      return false;
    }
  }
  function toast(text, undo) {
    clearTimeout(toastTimer);
    undoState = undo || null;
    $('#toast').innerHTML = `<span>${esc(text)}</span>${undo ? '<button data-act="undo">復原</button>' : ''}`;
    $('#toast').classList.add('on');
    toastTimer = setTimeout(() => $('#toast').classList.remove('on'), undo ? 8000 : 4000);
  }
  function change(fn, message) {
    const before = D.snapshot();
    if (!commit(() => { fn(D.state); D.save(); })) return;
    if (dialog.open) dialog.close();
    render();
    toast(message, before);
  }

  /* ---------- 檔案 ---------- */
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  function exportExcel() {
    const p = currentPeriod();
    const route = location.hash.slice(1).split('/');
    const filter = { months: p.months };
    let scope = '桃竹區';
    if (route[0] === 'people' && route[1]) { filter.pid = route[1]; scope = personName(route[1]); }
    else if (route[0] === 'stores' && route[1]) { filter.sid = route[1]; scope = D.storeName(route[1]); }
    else if (route[0] === 'people' && view.storeFilter) { filter.sid = view.storeFilter; scope = D.storeName(view.storeFilter); }
    let list = D.query(filter);
    const q = route[0] === 'people' && !route[1] ? view.search.trim() : '';
    if (q) list = list.filter(x => personName(x.pid).includes(q));
    if (!list.length) return toast(`${p.label}沒有業績可以匯出。`);
    const all = D.sum(list);
    const head = cells => ({ style: 'head', cells });
    const total = cells => ({ style: 'total', cells });
    const ratio = (v, w) => (w ? { v: v / w, style: 'percent' } : '');
    const stores = D.rank(D.groupBy(list, 'sid'));
    const people = D.rank(D.groupBy(list, 'pid'));
    const months = D.groupBy(list, 'ym').sort((a, b) => (a.id < b.id ? -1 : 1));
    const order = new Map(D.state.stores.map((s, i) => [s.id, i]));
    const detail = list.slice().sort((a, b) => a.ym.localeCompare(b.ym) || order.get(a.sid) - order.get(b.sid) || personName(a.pid).localeCompare(personName(b.pid), 'zh-TW'));
    const blob = window.Xlsx.write([
      { name: '門市', widths: [16, 10, 10, 12, 12, 12, 8], rows: [head(['門市', '新約', '續約', '大單總數', '新約占比', '續約占比', '排名']),
        ...stores.map(g => ({ cells: [D.storeName(g.id), g.n, g.r, g.total, ratio(g.n, g.total), ratio(g.r, g.total), g.rank] })),
        total(['合計', all.n, all.r, all.total, ratio(all.n, all.total), ratio(all.r, all.total)])] },
      { name: '個人', widths: [14, 8, 16, 10, 10, 12, 12, 8], rows: [head(['姓名', '職別', '目前門市', '新約', '續約', '大單總數', '月平均', '排名']),
        ...people.map(g => { const x = D.person(g.id); return { cells: [x.name, x.type, storeTone(x.storeId), g.n, g.r, g.total, D.round(g.total / g.months), g.rank] }; }),
        total(['合計', '', '', all.n, all.r, all.total])] },
      { name: '每月', widths: [14, 10, 10, 12], rows: [head(['月份', '新約', '續約', '大單總數']),
        ...months.map(g => ({ cells: [monthLabel(g.id), g.n, g.r, g.total] })), total(['合計', all.n, all.r, all.total])] },
      { name: '明細', widths: [14, 14, 16, 10, 10, 12], rows: [head(['月份', '姓名', '業績歸屬門市', '新約', '續約', '總張數']),
        ...detail.map(x => ({ cells: [monthLabel(x.ym), personName(x.pid), D.storeName(x.sid), x.n, x.r, D.round(x.n + x.r)] }))] }
    ]);
    download(blob, `業績報表_${scope}_${p.label}.xlsx`);
    toast('已匯出 Excel 報表。');
  }
  function backup() {
    const before = D.state.meta.lastBackup;
    D.state.meta.lastBackup = Date.now();
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    if (!commit(() => D.save(false))) D.state.meta.lastBackup = before;
    download(new Blob([D.snapshot()], { type: 'application/json' }), `業績小精靈備份_${stamp}.json`);
    render();
    toast('已下載備份檔，請另存到雲端硬碟或 LINE。');
  }
  async function restore(file) {
    let next;
    try {
      next = D.normalize(JSON.parse(await file.text()));
    } catch (e) {
      return toast('讀不到這個檔案，請選擇從業績小精靈下載的備份檔。');
    }
    pendingImport = next;
    openDialog(`<h2>從備份還原</h2><p>備份裡有 ${next.people.length} 位夥伴、${Object.keys(next.records).length} 筆每月業績。還原後會取代這台裝置目前的全部資料。</p>${dlgButtons('apply-import', '還原')}`);
  }
  async function importSheets(files) {
    const books = [];
    const failed = [];
    for (const f of files) {
      try {
        const b = D.parseWorkbook(await window.Xlsx.read(await f.arrayBuffer()));
        if (b.entries.length) books.push(b); else failed.push(f.name);
      } catch (e) {
        failed.push(f.name);
      }
    }
    if (!books.length) return toast('讀不到業績，請選擇督導表格的 .xlsx 檔。');
    const { next, info } = D.planImport(books);
    pendingImport = next;
    const months = Array.from(info.months).sort();
    const diff = m => D.round(m.sheet.total - m.own.total);
    openDialog(`<h2>確認匯入內容</h2>
      <p>${months.length ? `${monthLabel(months[0])}到${monthLabel(months[months.length - 1])}，新增 ${info.added} 筆業績、更新 ${info.updated} 筆，新增 ${info.people} 位夥伴。` : '業績和目前的資料完全相同，沒有需要更新的內容。'}</p>
      ${failed.length ? `<p class="error">讀不到：${failed.map(esc).join('、')}</p>` : ''}
      ${info.mismatches.length ? `<h3>${info.mismatches.length} 個月份的門市合計對不起來</h3><p class="hint">Excel 上方手動填的大單總數，和下方每位夥伴加起來不同。小精靈一律用夥伴加總，匯入後可以到登錄頁補上差額。</p>
      ${table(['門市月份', 'Excel 總數', '夥伴加總', '差額'], info.mismatches.map(m => [`${esc(m.store)} ${D.parts(m.ym)[1]}月`, fmt(m.sheet.total), fmt(m.own.total), `<b>${fmt(diff(m))}</b>`]))}` : ''}
      ${dlgButtons('apply-import', '匯入')}`);
  }

  /* ---------- 路由與事件 ---------- */
  function render() {
    const [tab, id] = (location.hash.slice(1) || 'entry').split('/');
    const known = TABS.some(t => t[0] === tab) ? tab : 'entry';
    document.body.dataset.tab = known;
    $('#nav').innerHTML = TABS.map(([k, t, d]) => `<a href="#${k}"${k === known ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${t}</a>`).join('');
    const pages = { entry: pageEntry, people: id ? pagePerson : pagePeople, stores: id ? pageStore : pageStores, region: pageRegion, settings: pageSettings };
    pages[known](id);
    $('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--tone').trim();
  }

  const actions = {
    mode(el) {
      if (el.dataset.v === 'range' && view.mode !== 'range') {
        const m = currentPeriod().months;
        view.from = m[0]; view.to = m[m.length - 1];
      } else if (view.mode === 'range') view.ym = view.to;
      view.mode = el.dataset.v;
      render();
    },
    step(el) {
      view.ym = D.shift(view.ym, el.dataset.v * { month: 1, half: 6, year: 12 }[view.mode]);
      render();
    },
    'entry-step'(el) { view.entryYm = D.shift(view.entryYm, +el.dataset.v); render(); },
    export: exportExcel,
    backup,
    'pick-xlsx'() { $('#pick-xlsx').click(); },
    'pick-backup'() { $('#pick-backup').click(); },
    close() { dialog.close(); },
    'sign-in': signInDialog,
    async 'do-sign-in'(el) {
      const f = dialog.querySelector('form').elements;
      if (!f.email.value.trim() || !f.password.value) return formError('請填電子郵件和密碼。');
      el.disabled = true;
      try {
        await S.signIn(f.email.value.trim(), f.password.value);
        dialog.close();
        render();
      } catch (e) {
        el.disabled = false;
        formError(e.status === 400 ? '電子郵件或密碼不對，或帳號還沒確認。' : '連不上雲端，請檢查網路後再試。');
      }
    },
    'sign-out'() {
      S.signOut();
      render();
      toast('已登出。資料仍留在這台裝置。');
    },
    'sync-now'() { S.run(); },
    keep(el) {
      dialog.close();
      S.choose(el.dataset.v);
    },
    'edit-person'(el) { editPerson(el.dataset.id, el.dataset.store); },
    'edit-store'(el) { editStore(el.dataset.id); },
    'add-support': addSupport,
    'save-support'() {
      view.extra.push(`${dialog.querySelector('[name=pid]').value}|${view.entryStore}|${view.entryYm}`);
      dialog.close();
      render();
    },
    'save-person'() {
      const f = dialog.querySelector('form').elements;
      const name = f.name.value.trim();
      if (!name) return formError('請填姓名。');
      if (!f.store.value) return formError('請先在設定新增門市。');
      if (D.state.people.some(p => p.id !== f.id.value && p.name === name && p.storeId === f.store.value)) return formError('這間門市已經有同名的夥伴。');
      const values = { name, type: f.type.value, storeId: f.store.value, active: f.active ? f.active.checked : true };
      change(s => {
        const p = D.person(f.id.value);
        if (p) Object.assign(p, values); else s.people.push({ id: 'p' + D.uid(), ...values });
      }, `已儲存${name}的資料。`);
    },
    'delete-person'() {
      const id = dialog.querySelector('[name=id]').value;
      const n = D.query({ pid: id }).length;
      const name = personName(id);
      openDialogAgain(`<h2>刪除${esc(name)}？</h2><input type="hidden" name="id" value="${id}">
        <p>${n ? `${n} 筆每月業績會一起刪除，門市和區域的歷史統計也會跟著減少。只是離職的話，請改為取消「在職」。` : '這位夥伴沒有業績紀錄。'}</p>
        <menu><button type="button" class="btn ghost" data-act="close">取消</button><button type="button" class="btn red" data-act="confirm-delete-person">刪除</button></menu>`);
    },
    'confirm-delete-person'() {
      const id = dialog.querySelector('[name=id]').value;
      const name = personName(id);
      change(s => {
        s.people = s.people.filter(p => p.id !== id);
        for (const k of Object.keys(s.records)) if (k.startsWith(id + '|')) delete s.records[k];
      }, `已刪除${name}。`);
    },
    'save-store'() {
      const f = dialog.querySelector('form').elements;
      const name = f.name.value.trim();
      if (!name) return formError('請填門市名稱。');
      if (D.state.stores.some(s => s.id !== f.id.value && s.name === name)) return formError('已經有同名的門市。');
      change(s => {
        const st = D.store(f.id.value);
        if (st) Object.assign(st, { name, active: f.active.checked }); else s.stores.push({ id: 's' + D.uid(), name, active: true });
      }, `已儲存${name}。`);
    },
    'delete-store'() {
      const id = dialog.querySelector('[name=id]').value;
      const name = D.storeName(id);
      change(s => { s.stores = s.stores.filter(x => x.id !== id); }, `已刪除${name}。`);
    },
    'apply-import'() {
      const before = D.snapshot();
      const next = pendingImport;
      if (!commit(() => D.replace(next))) return void D.replace(JSON.parse(before), false);
      pendingImport = null;
      view.ym = D.latestMonth();
      view.mode = 'month';
      view.storeFilter = '';
      dialog.close();
      if (location.hash === '#region') render(); else location.hash = '#region';
      toast('資料已更新。', before);
    },
    undo() {
      if (undoState) commit(() => D.replace(JSON.parse(undoState)));
      undoState = null;
      $('#toast').classList.remove('on');
      render();
    },
    async install() {
      if (!installPrompt) return installHelp();
      const prompt = installPrompt;
      installPrompt = null; // 瀏覽器規定每個安裝提示只能用一次
      prompt.prompt();
      await prompt.userChoice;
      refresh();
    }
  };
  function openDialogAgain(html) {
    dialog.close();
    openDialog(html);
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) actions[el.dataset.act](el);
  });
  document.addEventListener('submit', e => {
    // 在對話框按 Enter 等同按下主要按鈕
    e.preventDefault();
    const btn = dialog.querySelector('menu .btn:last-child');
    if (btn && !btn.classList.contains('red')) btn.click();
  });
  main.addEventListener('input', e => {
    if (e.target.matches('.slip input')) onEntryInput(e.target);
    if (e.target.id === 'search') {
      view.search = e.target.value;
      $('#people-list').innerHTML = peopleList(currentPeriod());
    }
  });
  // 按 Enter 跳到下一格，方便連續輸入
  main.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('.slip input')) return;
    const all = Array.from(main.querySelectorAll('.slip input'));
    const next = all[all.indexOf(e.target) + 1];
    if (next) { next.focus(); next.select(); } else e.target.blur();
  });
  main.addEventListener('change', e => {
    const { id, value } = e.target;
    if (id === 'entry-store') { view.entryStore = value; render(); }
    if (id === 'store-filter') { view.storeFilter = value; render(); }
    if (id === 'year-start') change(s => { s.settings.yearStart = Number(value); }, '已更新考核年度。');
    if (id === 'from' || id === 'to') {
      if (!D.isYm(value)) return void render();
      view[id] = value;
      if (view.from > view.to) view[id === 'from' ? 'to' : 'from'] = value;
      render();
    }
  });
  $('#pick-xlsx').addEventListener('change', async e => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (files.length) await importSheets(files);
  });
  $('#pick-backup').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await restore(file);
  });
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  dialog.addEventListener('close', () => { if (stalePage) setTimeout(refresh); });
  dialog.addEventListener('cancel', e => { if (S.status === 'choose') e.preventDefault(); });
  main.addEventListener('focusout', () => { if (stalePage) setTimeout(refresh); });
  let lastWidth = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === lastWidth) return; // 手機鍵盤彈出只改變高度，不重畫以免打斷輸入
    lastWidth = innerWidth;
    if (!dialog.open) render();
  });
  // 另一個分頁改了資料時同步，避免互相覆蓋
  window.addEventListener('storage', e => { if (e.key === 'dudu-sprite') { D.load(); render(); } });
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    if (!isMobile) refresh(); // 手機上按鈕一直都在，不必重畫
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    installPrompt = null;
    refresh();
    toast('安裝完成，之後從主畫面開啟「業績小精靈」。');
  });

  D.load();
  view.ym = D.latestMonth();
  render();
  if (D.loadError) toast('這台裝置的資料讀不出來，已保留原始內容。請從備份還原。');
  if (navigator.storage && navigator.storage.persist && Object.keys(D.state.records).length) navigator.storage.persist();
  S.start(onSync);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
