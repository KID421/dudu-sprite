/* 雲端同步：先存本機，再和 Supabase 交換有變動的項目。離線時照常使用，連上後自動補同步。 */
(function () {
  'use strict';
  const D = window.Data;
  const { url, key } = window.SYNC_CONFIG;
  const enabled = Boolean(url && key);
  const SESSION = 'dudu-sprite-session';
  const META = 'dudu-sprite-sync';
  const PAGE = 1000;
  const OVERLAP = 2 * 60 * 1000; // 重抓最後兩分鐘，避免漏掉同時寫入的項目

  const readJson = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const writeJson = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  // 資料庫會重排 JSON 欄位，比對前固定順序
  const canon = o => JSON.stringify(o, Object.keys(o).sort());

  // idle｜syncing｜ok｜offline｜error｜signin｜choose
  let status = 'idle';
  let lastSync = null;
  let timer = 0;
  let running = false;
  let again = false;
  let listener = () => {};
  let choice = null;

  const session = () => readJson(SESSION);
  function setStatus(s) {
    status = s;
    listener('status');
  }

  class HttpError extends Error {
    constructor(code, body) {
      super((body && (body.error_code || body.code || body.message)) || 'HTTP ' + code);
      this.status = code;
    }
  }
  async function request(path, { token, ...options } = {}) {
    const res = await fetch(url.replace(/\/+$/, '') + path, {
      ...options,
      headers: { apikey: key, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers }
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { /* 非 JSON 的錯誤頁 */ }
    if (!res.ok) throw new HttpError(res.status, body);
    return body;
  }
  function keepSession(s) {
    writeJson(SESSION, { access: s.access_token, refresh: s.refresh_token, expires: Date.now() + s.expires_in * 1000, user: s.user.id, email: s.user.email });
  }
  async function token() {
    const s = session();
    if (s.expires - Date.now() > 60000) return s.access;
    try {
      keepSession(await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) }));
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) {
        localStorage.removeItem(SESSION); // 同步進度保留，同一帳號重新登入後接續
        e.signedOut = true;
      }
      throw e;
    }
    return session().access;
  }

  async function pull(access, user, cursor) {
    const since = cursor ? `&server_at=gt.${encodeURIComponent(new Date(Date.parse(cursor) - OVERLAP).toISOString())}` : '';
    const all = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await request(`/rest/v1/sprite_items?select=key,data,deleted,server_at&owner=eq.${user}${since}&order=server_at,key&limit=${PAGE}&offset=${offset}`, { token: access });
      all.push(...page);
      if (page.length < PAGE) return all;
    }
  }

  const flatNow = () => {
    const flat = D.flatten();
    return Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, canon(v)]));
  };
  function replaceState(flat) {
    D.unflatten(Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, JSON.parse(v)])));
    listener('data');
  }

  async function exchange() {
    const access = await token();
    const user = session().user;
    let meta = readJson(META);
    if (D.loadError || !meta || meta.user !== user) meta = { user, cursor: null, shadow: null };

    const changes = await pull(access, user, meta.cursor);
    if (!session() || session().user !== user) return;
    const cursor = changes.length ? changes[changes.length - 1].server_at : meta.cursor;
    const flat = flatNow();

    if (!meta.shadow) {
      const cloud = {};
      for (const c of changes) if (!c.deleted) cloud[c.key] = canon(c.data);
      const hasCloud = Object.keys(cloud).some(k => /^(person|rec)\|/.test(k));
      const hasLocal = Object.keys(flat).some(k => /^(person|rec)\|/.test(k));
      const same = canon(cloud) === canon(flat);
      if (hasCloud && hasLocal && !same && !choice) {
        const count = o => Object.keys(o).filter(k => k.startsWith('rec|')).length;
        setStatus('choose');
        listener('choose', { cloud: count(cloud), local: count(flat) });
        return;
      }
      if (hasCloud && choice !== 'local') replaceState(cloud);
      choice = null;
      meta.shadow = cloud;
    } else {
      let changed = false;
      for (const c of changes) {
        const remote = c.deleted ? undefined : canon(c.data);
        // 這台有尚未上傳的修改時保留這台的，其餘採用雲端
        const dirty = flat[c.key] !== meta.shadow[c.key];
        if (!dirty && flat[c.key] !== remote) {
          if (remote === undefined) delete flat[c.key]; else flat[c.key] = remote;
          changed = true;
        }
        if (remote === undefined) delete meta.shadow[c.key]; else meta.shadow[c.key] = remote;
      }
      if (changed) replaceState(flat);
    }
    meta.cursor = cursor;
    writeJson(META, meta);

    const mine = flatNow();
    const dirty = Array.from(new Set([...Object.keys(mine), ...Object.keys(meta.shadow)])).filter(k => mine[k] !== meta.shadow[k]);
    for (let i = 0; i < dirty.length; i += 500) {
      const part = dirty.slice(i, i + 500);
      await request('/rest/v1/sprite_items?on_conflict=owner,key', {
        method: 'POST', token: access,
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(part.map(k => ({ owner: user, key: k, data: mine[k] === undefined ? null : JSON.parse(mine[k]), deleted: mine[k] === undefined })))
      });
      for (const k of part) if (mine[k] === undefined) delete meta.shadow[k]; else meta.shadow[k] = mine[k];
      if (!session() || session().user !== user) return;
      writeJson(META, meta);
    }
    lastSync = Date.now();
    setStatus('ok');
  }

  async function run() {
    if (!enabled) return;
    if (!session()) return void setStatus(readJson(META) ? 'signin' : 'idle');
    if (status === 'choose' && !choice) return;
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    setStatus('syncing');
    try {
      // 同時開兩個分頁時輪流同步
      if (navigator.locks) await navigator.locks.request('dudu-sync', exchange); else await exchange();
      if (status === 'syncing') setStatus(session() ? 'ok' : 'idle');
    } catch (e) {
      if (e.signedOut || e.status === 401) setStatus('signin');
      else setStatus(e instanceof HttpError ? 'error' : 'offline');
    }
    running = false;
    if (again) { again = false; schedule(); }
  }
  function schedule() {
    if (!enabled || !session()) return;
    clearTimeout(timer);
    timer = setTimeout(run, 1200);
  }

  async function signIn(email, password) {
    keepSession(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }));
    status = 'idle';
    run();
  }
  /** 登出後資料仍留在這台裝置 */
  function signOut() {
    const s = session();
    localStorage.removeItem(SESSION);
    localStorage.removeItem(META);
    choice = null;
    lastSync = null;
    clearTimeout(timer);
    setStatus('idle');
    if (s) request('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
  }
  function choose(which) {
    choice = which;
    run();
  }

  function start(fn) {
    listener = fn;
    if (!enabled) return;
    D.onSave = schedule;
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
    setInterval(() => { if (!document.hidden) run(); }, 60000);
    run();
  }

  window.Sync = {
    enabled, start, run, signIn, signOut, choose,
    get status() { return status; },
    get lastSync() { return lastSync; },
    get email() { const s = enabled && session(); return s ? s.email : null; }
  };
})();
