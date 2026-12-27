/* 資料層：儲存、統計、督導表格匯入。以「個人」為核心，每筆業績各自記錄歸屬門市。 */
(function () {
  'use strict';
  const KEY = 'dudu-sprite';
  const STORES = ['三重正義', '中壢門市', '中壢SOGO', '新竹巨城', '新竹遠百', '桃園南崁', '新北林口'];
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- 月份 ---------- */
  const pad = n => String(n).padStart(2, '0');
  const makeYm = (y, m) => `${y}-${pad(m)}`;
  const isYm = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const parts = ym => ym.split('-').map(Number);
  function shift(ym, n) {
    const [y, m] = parts(ym);
    const i = y * 12 + m - 1 + n;
    return makeYm(Math.floor(i / 12), i % 12 + 1);
  }
  function between(a, b) {
    const out = [];
    for (let ym = a; ym <= b; ym = shift(ym, 1)) out.push(ym);
    return out;
  }
  function thisMonth() {
    const d = new Date();
    return makeYm(d.getFullYear(), d.getMonth() + 1);
  }

  /* ---------- 狀態 ---------- */
  // records 的鍵為「人員|歸屬門市|月份」，所以調店或支援都不會動到舊業績
  function blank() {
    return {
      v: 1,
      settings: { yearStart: 12 },
      stores: STORES.map((name, i) => ({ id: 's' + (i + 1), name, active: true })),
      people: [],
      records: {},
      meta: { lastBackup: null, changedAt: null }
    };
  }

  /** 檢查並整理外部資料（本機儲存或備份檔），不合格式就丟出錯誤 */
  function normalize(raw) {
    if (!raw || raw.v !== 1 || !Array.isArray(raw.stores) || !Array.isArray(raw.people) || typeof raw.records !== 'object' || !raw.records) {
      throw new Error('這不是業績小精靈的備份檔');
    }
    const idOk = id => typeof id === 'string' && /^[\w-]+$/.test(id);
    const s = blank();
    s.settings.yearStart = raw.settings && raw.settings.yearStart === 1 ? 1 : 12;
    s.stores = raw.stores.filter(x => idOk(x.id)).map(x => ({ id: x.id, name: String(x.name), active: x.active !== false, o: Number(x.o) || 0 }));
    const storeIds = new Set(s.stores.map(x => x.id));
    s.people = raw.people.filter(x => idOk(x.id)).map(x => ({
      id: x.id, name: String(x.name), type: ['正職', '兼職'].includes(x.type) ? x.type : '',
      storeId: storeIds.has(x.storeId) ? x.storeId : '', active: x.active !== false, o: Number(x.o) || 0
    }));
    const personIds = new Set(s.people.map(x => x.id));
    for (const [key, r] of Object.entries(raw.records)) {
      const [pid, sid, ym] = key.split('|');
      if (personIds.has(pid) && storeIds.has(sid) && isYm(ym) && r && r.n >= 0 && r.r >= 0) {
        s.records[key] = { n: Number(r.n), r: Number(r.r), t: Number(r.t) || 0 };
      }
    }
    if (raw.meta) s.meta = { lastBackup: Number(raw.meta.lastBackup) || null, changedAt: Number(raw.meta.changedAt) || null };
    return s;
  }

  let state = blank();
  let loadError = null;
  function load() {
    const text = localStorage.getItem(KEY);
    if (!text) return;
    try {
      state = normalize(JSON.parse(text));
    } catch (e) {
      // 讀不懂時先留一份原始內容，避免後續儲存把它蓋掉
      localStorage.setItem(KEY + '-damaged-' + Date.now(), text);
      loadError = e;
    }
  }
  // 門市與夥伴各有固定的排序號 o，兩台裝置的順序才會一致
  function numberItems() {
    for (const list of [state.stores, state.people]) {
      let max = Math.max(0, ...list.map(x => x.o || 0));
      for (const x of list) if (!x.o) x.o = ++max;
    }
  }
  let onSave = () => {};
  function save(touch = true) {
    numberItems();
    if (touch) state.meta.changedAt = Date.now();
    localStorage.setItem(KEY, JSON.stringify(state));
    onSave();
  }

  /* 同步用：把狀態拆成一項一項，或從各項組回狀態 */
  function flatten() {
    numberItems();
    const out = { settings: { yearStart: state.settings.yearStart } };
    for (const { id, ...x } of state.stores) out['store|' + id] = x;
    for (const { id, ...x } of state.people) out['person|' + id] = x;
    for (const [k, r] of Object.entries(state.records)) out['rec|' + k] = { n: r.n, r: r.r };
    return out;
  }
  function unflatten(items) {
    const raw = { v: 1, settings: items.settings, stores: [], people: [], records: {}, meta: state.meta };
    for (const [k, x] of Object.entries(items)) {
      const i = k.indexOf('|');
      const id = k.slice(i + 1);
      if (k.startsWith('store|')) raw.stores.push({ ...x, id });
      else if (k.startsWith('person|')) raw.people.push({ ...x, id });
      else if (k.startsWith('rec|')) raw.records[id] = x;
    }
    for (const list of [raw.stores, raw.people]) list.sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : 1));
    state = normalize(raw);
    loadError = null;
    save(false);
  }
  const snapshot = () => JSON.stringify(state);
  function replace(next, touch = true) {
    state = next;
    save(touch);
  }

  const person = id => state.people.find(p => p.id === id);
  const store = id => state.stores.find(s => s.id === id);
  const storeName = id => (store(id) || { name: '未設定' }).name;
  const getRecord = (pid, sid, ym) => state.records[`${pid}|${sid}|${ym}`];
  function setRecord(pid, sid, ym, n, r) {
    const key = `${pid}|${sid}|${ym}`;
    if (n === null && r === null) delete state.records[key];
    else state.records[key] = { n: n || 0, r: r || 0, t: Date.now() };
    save();
  }
  function rows() {
    return Object.entries(state.records).map(([key, r]) => {
      const [pid, sid, ym] = key.split('|');
      return { pid, sid, ym, n: r.n, r: r.r };
    });
  }

  /* ---------- 期間 ---------- */
  // 考核年度從 12 月起算時，2026 年度為 2025/12～2026/11，下半年即 6～11 月
  function fiscal(ym) {
    const [y, m] = parts(ym);
    const start = state.settings.yearStart;
    const year = start === 12 && m === 12 ? y + 1 : y;
    return { year, half: (m - start + 12) % 12 < 6 ? 1 : 2, first: start === 12 ? makeYm(year - 1, 12) : makeYm(year, 1) };
  }
  function period(mode, ym, from, to) {
    const label = x => { const [y, m] = parts(x); return `${y}年${m}月`; };
    if (mode === 'range') return { mode, months: between(from, to), label: from === to ? label(from) : `${label(from)}～${label(to)}` };
    if (mode === 'month') return { mode, months: [ym], label: label(ym) };
    const f = fiscal(ym);
    if (mode === 'year') return { mode, months: between(f.first, shift(f.first, 11)), label: `${f.year}年度` };
    const a = f.half === 1 ? f.first : shift(f.first, 6);
    return { mode, months: between(a, shift(a, 5)), label: `${f.year}${f.half === 1 ? '上' : '下'}半年` };
  }

  /* ---------- 統計 ---------- */
  function sum(list) {
    let n = 0, r = 0;
    for (const x of list) { n += x.n; r += x.r; }
    return { n: round(n), r: round(r), total: round(n + r) };
  }
  function query({ months, sid, pid }) {
    const set = months && new Set(months);
    return rows().filter(x => (!set || set.has(x.ym)) && (!sid || x.sid === sid) && (!pid || x.pid === pid));
  }
  function groupBy(list, key) {
    const map = new Map();
    for (const x of list) {
      if (!map.has(x[key])) map.set(x[key], []);
      map.get(x[key]).push(x);
    }
    return Array.from(map, ([id, items]) => ({ id, ...sum(items), months: new Set(items.map(i => i.ym)).size }));
  }
  /** 由高到低排名，同分同名次 */
  function rank(groups) {
    const list = groups.slice().sort((a, b) => b.total - a.total || b.n - a.n);
    list.forEach((g, i) => { g.rank = i && list[i - 1].total === g.total ? list[i - 1].rank : i + 1; });
    return list;
  }
  function byMonth(months, filter) {
    const map = new Map(groupBy(query({ ...filter, months }), 'ym').map(g => [g.id, g]));
    return months.map(ym => ({ ym, has: map.has(ym), ...(map.get(ym) || { n: 0, r: 0, total: 0 }) }));
  }
  /** 只拿「本期已有資料的月份」和往前 back 個月的同一批月份比；對照資料不齊就回傳 null */
  function growth(months, back, filter) {
    const cur = byMonth(months, filter).filter(m => m.has);
    if (!cur.length) return null;
    const prev = byMonth(cur.map(m => shift(m.ym, -back)), filter);
    const base = sum(prev).total;
    if (prev.some(m => !m.has) || !base) return null;
    return (sum(cur).total - base) / base;
  }
  function latestMonth() {
    return rows().reduce((a, x) => (x.ym > a ? x.ym : a), '') || thisMonth();
  }

  /* ---------- 督導表格匯入 ---------- */
  const clean = s => String(s === undefined ? '' : s).trim();
  const stripParens = s => clean(s).replace(/[（(].*?[)）]/g, '').trim();

  /** 解析一份督導表格。只取姓名、職別、張數，不讀薪資與評分。 */
  function parseWorkbook(sheets) {
    const out = { entries: [], profiles: [], totals: [], stores: [] };
    for (const { name, rows } of sheets) {
      const at = (r, c) => (rows[r] || [])[c];
      if (clean(at(0, 0)) === '員工績效考核表') {
        if (/範例|空白/.test(name)) continue;
        const title = name.slice(name.lastIndexOf('-') + 1);
        // 分頁名稱與表內職別常有一邊沒更新，任一邊寫正職或店長就算正職
        const type = /正職|店長/.test(title + clean(at(3, 3))) ? '正職' : /兼職/.test(title + clean(at(3, 3))) ? '兼職' : '';
        out.profiles.push({ store: clean(at(2, 3)), name: stripParens(title), alt: stripParens(at(2, 5)), type });
        continue;
      }
      rows.forEach((row, r) => row && row.forEach((cell, c) => {
        if (!/^店別[：:]$/.test(clean(cell))) return;
        const title = clean(at(r, c + 1));
        const kind = /新約/.test(title) ? 'n' : /續約/.test(title) ? 'r' : 'total';
        const storeLabel = stripParens(title);
        const year = Number(at(r + 1, c));
        if (!storeLabel || !(year > 2000)) return;
        const cols = [];
        for (let k = c + 1; k <= c + 12; k++) {
          const m = /^(\d{1,2})月$/.exec(clean(at(r + 1, k)));
          if (!m) break;
          cols.push({ k, m: Number(m[1]) });
        }
        // 上半年表格若從 12 月排到 5 月，12 月屬於前一年
        const wraps = cols.length > 1 && cols[0].m === 12;
        const month = x => makeYm(wraps && x.m === 12 ? year - 1 : year, x.m);
        const num = v => (typeof v === 'number' && v >= 0 ? v : null);
        if (!out.stores.includes(storeLabel)) out.stores.push(storeLabel);
        if (kind === 'total') {
          for (const x of cols) out.totals.push({ store: storeLabel, ym: month(x), total: num(at(r + 2, x.k)), n: num(at(r + 3, x.k)), r: num(at(r + 4, x.k)) });
          return;
        }
        for (let i = r + 2; i < r + 13; i++) {
          const label = clean(at(i, c));
          if (/^店別/.test(label)) break;
          if (!label) continue;
          for (const x of cols) {
            const v = num(at(i, x.k));
            if (v !== null) out.entries.push({ nick: stripParens(label), visiting: /[（(]/.test(label), store: storeLabel, ym: month(x), kind, v });
          }
        }
      }));
    }
    return out;
  }

  /** 把解析結果套到一份副本，回傳新狀態與摘要，確認後才真正寫入 */
  function planImport(books) {
    const next = JSON.parse(snapshot());
    const info = { added: 0, updated: 0, people: 0, months: new Set(), mismatches: [] };
    const storeId = name => {
      let s = next.stores.find(x => x.name === name);
      if (!s) next.stores.push(s = { id: 's' + uid(), name, active: true });
      return s.id;
    };
    const recordKeys = new Set(Object.keys(next.records).map(k => k.slice(0, k.lastIndexOf('|'))));
    const sameName = (a, b) => a === b || (a.length > 1 && b.length > 1 && (a.endsWith(b) || b.endsWith(a)));

    // 先建立有考核分頁的夥伴（有全名），再處理月表上的名字，支援夥伴才對得回本人
    for (const b of books) {
      const nicks = new Set(b.entries.map(e => e.nick));
      const homes = new Set(b.stores.map(storeId));
      for (const p of b.profiles) {
        const matched = [p.name, p.alt].find(x => x && Array.from(nicks).some(k => sameName(x, k)));
        const name = matched || p.name;
        const sid = b.stores.includes(p.store) ? storeId(p.store) : storeId(b.stores[0] || p.store);
        const found = next.people.find(x => sameName(x.name, name) &&
          (homes.has(x.storeId) || Array.from(homes).some(h => recordKeys.has(`${x.id}|${h}`))));
        if (found) {
          if (name.length > found.name.length) found.name = name;
          if (!found.type) found.type = p.type;
        } else {
          next.people.push({ id: 'p' + uid(), name, type: p.type, storeId: sid, active: true });
          info.people++;
        }
      }
    }
    const cells = new Map();
    for (const b of books.slice().sort((x, y) => x.entries.some(e => e.visiting) - y.entries.some(e => e.visiting))) {
      const homes = new Set(b.stores.map(storeId));
      for (const e of b.entries.slice().sort((x, y) => x.visiting - y.visiting)) {
        const sid = storeId(e.store);
        const named = next.people.filter(x => sameName(x.name, e.nick));
        let p = named.find(x => x.storeId === sid) || named.find(x => homes.has(x.storeId)) ||
          named.find(x => recordKeys.has(`${x.id}|${sid}`)) || (e.visiting && named.length === 1 ? named[0] : null);
        if (!p) {
          next.people.push(p = { id: 'p' + uid(), name: e.nick, type: '', storeId: sid, active: true });
          info.people++;
        }
        const key = `${p.id}|${sid}|${e.ym}`;
        const cell = cells.get(key) || { n: 0, r: 0 };
        cell[e.kind] = e.v;
        cells.set(key, cell);
      }
    }
    const sums = new Map();
    for (const [key, cell] of cells) {
      const [, sid, ym] = key.split('|');
      const s = sums.get(`${sid}|${ym}`) || { n: 0, r: 0 };
      s.n += cell.n; s.r += cell.r;
      sums.set(`${sid}|${ym}`, s);
      const old = next.records[key];
      // 新約、續約都是 0 視為當月沒有業績，不建立紀錄，月平均才不會被拉低
      if (!cell.n && !cell.r && !old) continue;
      if (old) {
        if (old.n === cell.n && old.r === cell.r) continue;
        info.updated++;
      } else info.added++;
      info.months.add(ym);
      next.records[key] = { ...cell, t: Date.now() };
    }
    for (const b of books) for (const t of b.totals) {
      const s = sums.get(`${storeId(t.store)}|${t.ym}`) || { n: 0, r: 0 };
      const sheet = { n: t.n || 0, r: t.r || 0, total: t.total || 0 };
      const own = { n: round(s.n), r: round(s.r), total: round(s.n + s.r) };
      if (sheet.n !== own.n || sheet.r !== own.r || sheet.total !== own.total) info.mismatches.push({ store: t.store, ym: t.ym, sheet, own });
    }
    return { next, info };
  }

  window.Data = {
    get state() { return state; },
    get loadError() { return loadError; },
    set onSave(fn) { onSave = fn; },
    flatten, unflatten,
    load, save, snapshot, replace, normalize, blank, uid, round,
    isYm, parts, shift, between, thisMonth, fiscal, period, latestMonth,
    person, store, storeName, getRecord, setRecord, query, sum, groupBy, rank, byMonth, growth,
    parseWorkbook, planImport
  };
})();
