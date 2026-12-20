/* Lakestate Leads — this week's calls, this week's texts, and hot leads.
   Data is kept on the device (localStorage) and synced through a private GitHub repo. */
(function () {
  'use strict';

  const STORE_KEY = 'lakestate-leads-v1';
  const PAGE = 150;

  const STATUSES = {
    new:      { label: 'To do' },
    noanswer: { label: 'No answer',      short: 'No ans', tone: 'warn' },
    vm:       { label: 'Voicemail',      short: 'VM',     tone: 'warn' },
    good:     { label: 'Good call',      short: '✓ Good', tone: 'good' },
    notint:   { label: 'Not interested', short: 'Not int', tone: 'bad' },
    bad:      { label: 'Bad number',     short: 'Bad #',  tone: 'bad' },
    dnc:      { label: 'Do not contact', short: 'DNC',    tone: 'bad' },
    sent:     { label: 'Texted',         short: 'Sent',   tone: 'warn' },
    replied:  { label: 'Replied',        short: 'Replied', tone: 'good' },
  };
  const QUICK = { call: ['noanswer', 'vm', 'notint', 'good'], text: ['sent', 'replied', 'notint'] };
  const ALL_ST = { call: ['noanswer', 'vm', 'good', 'notint', 'bad', 'dnc'], text: ['sent', 'replied', 'notint', 'bad', 'dnc'] };
  const CLOSED = new Set(['notint', 'bad', 'dnc']);
  const DEFAULT_TEMPLATE = 'Hi {first}, this is Graham with Lakestate. Do you have a minute this week to chat?';

  /* ---------- state ---------- */
  let db = load();
  const ui = {
    tab: 'call',
    week: { call: null, text: null },     // null = newest sheet
    f: { call: 'all', text: 'all' },
    q: { call: '', text: '', hot: '', client: '' },
    limit: { call: PAGE, text: PAGE },
    sel: null, openId: null, animate: true,
  };

  function blank() { return { version: 1, leads: [], batches: [], tombstones: {}, dnc: {} }; }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return blank();
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.leads)) return blank();
      d.batches = d.batches || [];
      d.tombstones = d.tombstones || {};
      d.dnc = d.dnc || {};
      d.leads.forEach((l, i) => { if (l.ord == null) l.ord = i; });
      return d;
    } catch (e) { console.error(e); return blank(); }
  }
  let saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(db, (k, v) => (k === '_hay' || k === '_prevStatus' ? undefined : v))); }
      catch (e) { console.error(e); toast('Could not save — this device is out of storage.'); }
    };
    if (now) run(); else saveTimer = setTimeout(run, 250);
    syncSchedule();
  }
  window.addEventListener('pagehide', () => save(true));

  const listOf = (l) => l.list || 'call';
  const kindOf = (b) => b.kind || 'call';
  const byId = new Map();
  const byPhone = new Map(); // "call:2185550101" -> lead
  function reindex() {
    byId.clear(); byPhone.clear();
    for (const l of db.leads) { byId.set(l.id, l); if (l.phone && listOf(l) !== 'manual') byPhone.set(listOf(l) + ':' + l.phone, l); }
  }
  reindex();

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowISO = () => new Date().toISOString();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function normPhone(v) {
    let d = String(v == null ? '' : v).replace(/\.0+$/, '').replace(/[^\d]/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    return d;
  }
  function fmtPhone(d) {
    if (!d) return '';
    if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    if (d.length === 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
    return d;
  }
  const e164 = (d) => (d.length === 10 ? '+1' + d : d);
  const telHref = (d) => 'tel:' + e164(d);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function smsHref(l, body) {
    const n = e164(l.phone || '');
    return body ? `sms:${n}${isIOS ? '&' : '?'}body=${encodeURIComponent(body)}` : `sms:${n}`;
  }
  function fillTemplate(t, l) {
    const first = (l.name || '').trim().split(/\s+/)[0] || 'there';
    return String(t || '').replace(/\{first\}/gi, first).replace(/\{name\}/gi, l.name || first).replace(/\{company\}/gi, l.company || '').replace(/\s+([,.!?])/g, '$1').trim();
  }

  function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function mondayOf(d = new Date()) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function weekLabel(d) { const m = mondayOf(d); return `Week of ${MON[m.getMonth()]} ${m.getDate()}, ${m.getFullYear()}`; }
  const shortWeek = (label) => String(label || '').replace(/^Week of /, '').replace(/, \d{4}/, '');
  function fmtTime(d) { let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return m ? `${h}:${String(m).padStart(2, '0')}${ap}` : `${h}${ap}`; }
  function fmtWhen(iso, withTime = true) {
    if (!iso) return '';
    const d = new Date(iso); const t0 = startOfDay(); const diff = Math.round((startOfDay(d) - t0) / 86400000);
    let day;
    if (diff === 0) day = 'Today'; else if (diff === 1) day = 'Tomorrow'; else if (diff === -1) day = 'Yesterday';
    else if (diff > 1 && diff < 7) day = DOW[d.getDay()];
    else day = `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}` + (d.getFullYear() !== t0.getFullYear() ? `, ${d.getFullYear()}` : '');
    return withTime ? `${day} ${fmtTime(d)}` : day;
  }
  function fmtStamp(iso) { const d = new Date(iso); return `${MON[d.getMonth()]} ${d.getDate()} · ${fmtTime(d)}`; }
  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso); const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
  function preset(kind) {
    const d = new Date();
    if (kind === '1h') { d.setMinutes(d.getMinutes() + 60, 0, 0); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15); return d; }
    if (kind === 'pm') { d.setHours(15, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; }
    if (kind === 'tom') { d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; }
    if (kind === 'mon') { const m = mondayOf(d); m.setDate(m.getDate() + 7); m.setHours(10, 0, 0, 0); return m; }
    if (kind === 'wk') { d.setDate(d.getDate() + 7); d.setHours(10, 0, 0, 0); return d; }
    if (kind === '2wk') { d.setDate(d.getDate() + 14); d.setHours(10, 0, 0, 0); return d; }
    return d;
  }
  function dueBucket(l) {
    if (!l.callbackAt) return 'nodate';
    const t = new Date(l.callbackAt); const t1 = startOfDay(); t1.setDate(t1.getDate() + 1);
    if (t < new Date()) return 'overdue';
    if (t < t1) return 'today';
    return 'upcoming';
  }

  let toastTimer;
  function toast(msg, action) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : '');
    t.hidden = true; void t.offsetWidth; t.hidden = false;
    if (action) $('button', t).onclick = () => { t.hidden = true; action.fn(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, action ? 6500 : 3200);
  }

  // A little burst of orange stars, for good calls and new hot leads.
  const STAR_SVG = '<svg viewBox="0 0 24 24"><path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z"/></svg>';
  function burst(el) {
    if (reduceMotion || !el || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    for (let i = 0; i < 9; i++) {
      const s = document.createElement('div'); s.className = 'spark'; s.innerHTML = STAR_SVG;
      s.style.left = x + 'px'; s.style.top = y + 'px'; document.body.appendChild(s);
      const a = (Math.PI * 2 * i) / 9 + Math.random() * 0.5; const dist = 40 + Math.random() * 46;
      s.animate([{ transform: 'translate(0,0) scale(.4) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) scale(${0.6 + Math.random() * 0.8}) rotate(${Math.random() * 180}deg)`, opacity: 0 }],
      { duration: 650 + Math.random() * 300, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => s.remove();
    }
  }
  function bump(id) { const el = $(id); if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }

  // Numbers that count up instead of jumping.
  function countTo(el, to) {
    const from = Number(el.dataset.v || 0); el.dataset.v = to;
    if (reduceMotion || from === to) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now(); const dur = 600;
    const step = (t) => { const p = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString(); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  /* ---------- lead changes ---------- */
  function touch(l) { l.updatedAt = nowISO(); l._hay = null; }
  function logEvent(l, text) { (l.history = l.history || []).unshift({ t: nowISO(), text }); if (l.history.length > 60) l.history.length = 60; }

  /* ---------- do-not list ----------
     db.dnc maps a 10-digit number to [time, 1] (on the list) or [time, 0] (taken off).
     Keeping the time on removals lets devices agree when they sync. */
  function onDnc(phone) { const e = phone && db.dnc[phone]; return !!(e && e[1] === 1); }
  function dncCount() { let n = 0; for (const k in db.dnc) if (db.dnc[k][1] === 1) n++; return n; }
  function dncSet(phones, on) {
    const t = nowISO(); let changed = 0;
    for (const p of phones) { if (!p || p.length !== 10) continue; if (onDnc(p) === !!on) continue; db.dnc[p] = [t, on ? 1 : 0]; changed++; }
    return changed;
  }
  function phonesIn(text) {
    const out = new Set();
    for (const m of String(text).matchAll(/(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g)) { const d = normPhone(m[0]); if (d.length === 10) out.add(d); }
    return out;
  }
  // People on Calls/Texts whose number is on the list: untouched ones go, worked ones stay.
  function sweepDnc() {
    let removed = 0, kept = 0;
    db.leads = db.leads.filter((l) => {
      if (!onDnc(l.phone) || l.client || listOf(l) === 'manual') return true;
      const untouched = !l.flagged && (l.status || 'new') === 'new' && !l.notes && !l.info;
      if (untouched) { removed++; return false; }
      kept++; return true;
    });
    if (removed) reindex();
    return { removed, kept };
  }

  function setStatus(l, status, srcEl) {
    if (l.status === status) status = 'new';
    l._prevStatus = l.status;
    l.status = status;
    if (status !== 'new') l.lastCalledAt = nowISO();
    logEvent(l, status === 'new' ? 'Moved back to To do' : `Marked ${STATUSES[status].label}`);
    if (status === 'good' && !l.flagged) { makeHot(l, srcEl, true); toast(`${l.name || fmtPhone(l.phone)} is now a hot lead — follow up tomorrow 10am`, { label: 'Change', fn: () => openSheet(l.id, true) }); }
    if (CLOSED.has(status) && l.flagged) { l.flagged = false; logEvent(l, 'Removed from hot leads'); }
    const was = l._prevStatus; l._prevStatus = undefined;
    if (l.phone && status === 'dnc') { if (dncSet([l.phone], true)) logEvent(l, 'Added to do-not list'); }
    else if (l.phone && was === 'dnc' && onDnc(l.phone)) { dncSet([l.phone], false); logEvent(l, 'Taken off do-not list'); }
    touch(l); save(); renderAll();
  }
  function makeHot(l, srcEl, silent) {
    l.flagged = true;
    if (!l.callbackAt || new Date(l.callbackAt) < new Date()) l.callbackAt = preset('tom').toISOString();
    logEvent(l, `Added to hot leads — follow up ${fmtWhen(l.callbackAt)}`);
    touch(l); burst(srcEl); bump('#cnt-hot');
    if (!silent) { save(); renderAll(); }
  }
  function toggleHot(l, srcEl) {
    if (l.flagged) {
      const snap = { flagged: true, callbackAt: l.callbackAt };
      l.flagged = false; logEvent(l, 'Removed from hot leads'); touch(l); save(); renderAll();
      toast('Removed from hot leads', { label: 'Undo', fn: () => { Object.assign(l, snap); l.history.shift(); touch(l); save(); renderAll(); } });
    } else {
      makeHot(l, srcEl);
      toast(`${l.name || fmtPhone(l.phone)} added to hot leads`, { label: 'Add info', fn: () => openSheet(l.id, true) });
    }
  }
  function markContacted(l) {
    l.lastDialedAt = nowISO();
    if (listOf(l) === 'text') {
      logEvent(l, 'Opened text message');
      if (l.status === 'new') { l.status = 'sent'; l.lastCalledAt = nowISO(); logEvent(l, 'Marked Texted'); }
      touch(l); save(); setTimeout(renderAll, 400);
    } else { logEvent(l, 'Dialed'); touch(l); save(); }
  }

  /* ---------- selecting what to show ---------- */
  function batchesOf(kind) { return db.batches.filter((b) => kindOf(b) === kind); }
  function currentBatch(kind) {
    const list = batchesOf(kind);
    if (!list.length) return null;
    if (ui.week[kind] === 'all') return null;
    return list.find((b) => b.id === ui.week[kind]) || list[list.length - 1];
  }
  function matches(l, q) {
    if (!q) return true;
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3 && l.phone && l.phone.includes(digits)) return true;
    const hay = (l._hay ||= [l.name, l.company, l.email, l.website, l.address, l.city, l.state, l.notes, l.info, l.sheetNotes, l.callbackNote,
      ...Object.values(l.extra || {})].join(' ').toLowerCase());
    return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  }
  function weekLeads(kind) {
    const b = currentBatch(kind);
    return db.leads.filter((l) => listOf(l) === kind && (!b || (l.batches || []).includes(b.id)));
  }
  function visibleLeads(kind) {
    const q = ui.q[kind].trim(); const f = ui.f[kind];
    return weekLeads(kind).filter((l) => (f === 'todo' ? (l.status || 'new') === 'new' : f === 'done' ? (l.status || 'new') !== 'new' : true) && matches(l, q));
  }
  function clientName(l) { return (l.company || l.name || '').trim(); }
  function clientLeads() {
    const q = ui.q.client.trim();
    return db.leads.filter((l) => l.client && matches(l, q)).sort((a, b) => clientName(a).localeCompare(clientName(b), undefined, { sensitivity: 'base' }));
  }
  function makeClient(l, srcEl) {
    const snap = { client: l.client, clientSince: l.clientSince, flagged: l.flagged, callbackAt: l.callbackAt };
    l.client = true; if (!l.clientSince) l.clientSince = nowISO();
    l.flagged = false; // won — no longer a hot lead
    logEvent(l, 'Became a client'); touch(l); burst(srcEl); bump('#cnt-client'); save(); renderAll();
    toast(`${l.company || l.name || fmtPhone(l.phone)} is now a client`, { label: 'Undo', fn: () => { Object.assign(l, snap); l.history.shift(); touch(l); save(); renderAll(); } });
  }
  function unmakeClient(l) {
    l.client = false; logEvent(l, 'Removed from clients'); touch(l); save(); renderAll();
    toast('Removed from clients', { label: 'Undo', fn: () => { l.client = true; l.history.shift(); touch(l); save(); renderAll(); } });
  }
  function hotLeads() {
    const q = ui.q.hot.trim();
    return db.leads.filter((l) => l.flagged && matches(l, q)).sort((a, b) => {
      if (!a.callbackAt && !b.callbackAt) return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      if (!a.callbackAt) return 1; if (!b.callbackAt) return -1;
      return a.callbackAt.localeCompare(b.callbackAt);
    });
  }

  /* ---------- rendering ---------- */
  const ICON = {
    phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2"/></svg>',
    chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 19V7m0 0l-5 5m5-5l5 5M5 4h14"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5L12 13l8.5-6.5"/></svg>',
    users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>',
  };
  const page = (kind) => $('#pg-' + kind);

  function renderAll() {
    renderCounts();
    renderPage(ui.tab);
    if (ui.openId) renderSheet();
    ui.animate = false;
  }

  function renderCounts() {
    for (const kind of ['call', 'text']) {
      const b = currentBatch(kind);
      const todo = b ? db.leads.filter((l) => listOf(l) === kind && (l.batches || []).includes(b.id) && (l.status || 'new') === 'new').length : 0;
      $('#cnt-' + kind).textContent = todo ? (todo > 99 ? '99+' : todo) : '';
    }
    const hot = db.leads.filter((l) => l.flagged);
    const due = hot.filter((l) => ['overdue', 'today'].includes(dueBucket(l))).length;
    $('#cnt-hot').textContent = due || (hot.length || '');
    const nc = db.leads.filter((l) => l.client).length;
    $('#cnt-client').textContent = '';
    $('#cnt-client').dataset.n = nc;
    document.title = due ? `(${due}) Lakestate Leads` : 'Lakestate Leads';
  }

  function renderPage(kind) {
    if (kind === 'hot') return renderHot();
    if (kind === 'client') return renderClients();
    const pg = page(kind);
    renderWeeks(kind);
    const all = weekLeads(kind);
    const b = currentBatch(kind);
    // stats
    const done = all.filter((l) => (l.status || 'new') !== 'new').length;
    const pos = all.filter((l) => l.status === (kind === 'call' ? 'good' : 'replied')).length;
    const hot = all.filter((l) => l.flagged).length;
    const st = $('[data-stats]', pg);
    if (all.length) {
      if (!st.firstChild) st.innerHTML = `<div><div class="k">${kind === 'call' ? 'Called' : 'Texted'}</div><div class="v"><span data-a></span><small style="font-size:14px;opacity:.7"> / <span data-t></span></small></div></div>
        <div><div class="k">${kind === 'call' ? 'Good calls' : 'Replies'}</div><div class="v" data-b></div></div>
        <div><div class="k">Hot</div><div class="v orange" data-c></div></div><div class="bar"><i></i></div>`;
      countTo($('[data-a]', st), done);
      $('[data-t]', st).textContent = all.length.toLocaleString();
      countTo($('[data-b]', st), pos);
      countTo($('[data-c]', st), hot);
      requestAnimationFrame(() => { $('.bar i', st).style.width = (all.length ? Math.round((done / all.length) * 100) : 0) + '%'; });
    } else st.innerHTML = '';
    // message template (texts)
    if (kind === 'text') renderTemplate(b);
    // list
    const list = $('[data-list]', pg);
    $('.tools', pg).hidden = !batchesOf(kind).length;
    if (!batchesOf(kind).length) {
      list.innerHTML = kind === 'call'
        ? emptyState(ICON.phone, 'No calls yet', 'Add this week\u2019s call sheet (CSV or Excel). Names, numbers and notes are picked up automatically.', 'Add call sheet')
        : emptyState(ICON.chat, 'No texts yet', 'Add this week\u2019s text list (CSV or Excel). Write your message once, then tap Text on each person to send it.', 'Add text list');
      return;
    }
    const leads = visibleLeads(kind);
    if (!leads.length) {
      list.innerHTML = `<div class="empty"><div class="ico">${ICON.star}</div><h3>${ui.f[kind] === 'todo' && !ui.q[kind] ? 'All done!' : 'Nothing here'}</h3><p>${ui.f[kind] === 'todo' && !ui.q[kind] ? 'Every number on this sheet has been worked. Nice.' : 'Try a different filter or search.'}</p></div>`;
      return;
    }
    const shown = leads.slice(0, ui.limit[kind]);
    list.innerHTML = shown.map((l, i) => rowHTML(l, i)).join('') +
      (leads.length > shown.length ? `<div class="more"><button class="ghost" type="button" data-act="more">Show ${Math.min(PAGE, leads.length - shown.length)} more</button></div>` : '');
  }

  function renderWeeks(kind) {
    const pg = page(kind); const list = batchesOf(kind).slice().reverse();
    const cur = currentBatch(kind);
    const wk = $('[data-weeks]', pg);
    wk.hidden = !list.length;
    if (!list.length) { wk.innerHTML = ''; return; }
    wk.innerHTML = `<button class="wk new" type="button" data-act="import">${ICON.plus}New week</button>` +
      list.map((b, i) => `<button class="wk ${cur && cur.id === b.id ? 'on' : ''}" type="button" data-week="${esc(b.id)}">${i === 0 ? 'This week · ' : ''}${esc(shortWeek(b.label))}</button>`).join('') +
      (list.length > 1 ? `<button class="wk ${!cur ? 'on' : ''}" type="button" data-week="all">All weeks</button>` : '');
    const on = $('.wk.on', wk); if (on && ui.animate) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  function renderTemplate(b) {
    const box = $('[data-tmpl]', page('text'));
    if (!b) { box.innerHTML = ''; return; }
    const ta = $('textarea', box);
    if (ta && ta.dataset.batch === b.id) { if (document.activeElement !== ta) ta.value = b.template ?? DEFAULT_TEMPLATE; return; }
    box.innerHTML = `<div class="h"><span>This week\u2019s message</span></div>
      <textarea data-batch="${esc(b.id)}" rows="3" aria-label="Message template">${esc(b.template ?? DEFAULT_TEMPLATE)}</textarea>
      <div class="hint">{first} becomes each person\u2019s first name. Tap <b>Text</b> on a person to open your messages with this filled in.</div>`;
  }

  function emptyState(icon, title, body, cta) {
    return `<div class="empty"><div class="ico">${icon}</div><h3>${title}</h3><p>${body}</p><button class="cta" type="button" data-act="import">${ICON.up}${cta}</button>
      <div style="margin-top:12px"><button class="ghost" type="button" data-act="add">Or add people by hand</button></div></div>`;
  }

  function statusChip(l) {
    const st = l.status || 'new';
    if (st === 'new' || QUICK[listOf(l)]?.includes(st)) return '';
    return `<span class="chip ${STATUSES[st].tone || ''}">${STATUSES[st].label}</span>`;
  }
  function hotChip(l) {
    if (!l.flagged) return '';
    const b = dueBucket(l);
    return `<span class="chip ${b === 'overdue' ? 'overdue' : b === 'today' ? 'today' : 'hot'}">${ICON.star.replace('<svg', '<svg style="width:11px;height:11px;fill:currentColor;stroke:none"')}${l.callbackAt ? esc(fmtWhen(l.callbackAt)) : 'Hot'}</span>`;
  }

  function rowHTML(l, i) {
    const kind = listOf(l); const st = l.status || 'new';
    const sub = [l.company && l.name ? l.company : '', [l.city, l.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    const action = !l.phone ? '<span class="chip">No number</span>'
      : kind === 'text'
        ? `<a class="act text" href="${esc(smsHref(l, fillTemplate(currentTemplate(l), l)))}" data-contact="1">${ICON.chat}Text</a>`
        : `<a class="act" href="${telHref(l.phone)}" data-contact="1">${ICON.phone}${esc(fmtPhone(l.phone))}</a>`;
    const meta = [l.client ? '<span class="chip client">Client</span>' : '', onDnc(l.phone) && l.status !== 'dnc' ? '<span class="chip dncchip">Do-not list</span>' : '', statusChip(l), hotChip(l)];
    if (kind === 'text' && l.phone) meta.push(`<span>${esc(fmtPhone(l.phone))}</span>`);
    const note = l.info || l.notes || l.callbackNote || l.sheetNotes;
    if (note) meta.push(`<span class="note">${esc(note)}</span>`);
    const quick = QUICK[kind].map((s) => `<button type="button" class="q ${s} ${st === s ? 'on' : ''}" data-st="${s}">${STATUSES[s].short}</button>`).join('');
    return `<div class="row ${ui.animate ? 'enter' : ''} ${st !== 'new' ? 'done' : ''} ${l.flagged ? 'hot' : ''} ${ui.sel === l.id ? 'sel' : ''}" data-id="${esc(l.id)}" style="--i:${i}">
      <div class="who"><b>${esc(l.name || l.company || 'Unknown')}</b><span>${esc(sub || l.email || '')}</span></div>
      <div>${action}</div>
      <div class="meta">${meta.filter(Boolean).join('')}</div>
      <div class="quick">${quick}<button type="button" class="star ${l.flagged ? 'on' : ''}" data-hot="1" aria-label="${l.flagged ? 'Remove from hot leads' : 'Make hot lead'}">${ICON.star}</button></div>
    </div>`;
  }
  function currentTemplate(l) {
    const b = db.batches.find((x) => x.id === (l.batches || [])[(l.batches || []).length - 1]);
    return (b && b.template) ?? DEFAULT_TEMPLATE;
  }

  function renderHot() {
    const pg = page('hot');
    const all = db.leads.filter((l) => l.flagged);
    const st = $('[data-stats]', pg);
    if (all.length) {
      if (!st.firstChild) st.innerHTML = `<div><div class="k">Hot leads</div><div class="v orange" data-a></div></div><div><div class="k">Due today</div><div class="v" data-b></div></div><div><div class="k">Overdue</div><div class="v" data-c></div></div>`;
      countTo($('[data-a]', st), all.length);
      countTo($('[data-b]', st), all.filter((l) => dueBucket(l) === 'today').length);
      const od = all.filter((l) => dueBucket(l) === 'overdue').length;
      countTo($('[data-c]', st), od); $('[data-c]', st).classList.toggle('red', od > 0);
    } else st.innerHTML = '';
    const list = $('[data-list]', pg);
    $('.tools', pg).hidden = !all.length;
    if (!all.length) {
      list.innerHTML = `<div class="empty"><div class="ico">${ICON.star}</div><h3>No hot leads yet</h3>
        <p>Add someone you\u2019re excited about, with everything you know about them. People you star on Calls or Texts show up here too.</p>
        <button class="cta" type="button" data-act="add-hot">${ICON.plus}Add a hot lead</button></div>`;
      return;
    }
    const leads = hotLeads();
    if (!leads.length) { list.innerHTML = '<div class="empty"><h3>No matches</h3><p>Try a different search.</p></div>'; return; }
    const groups = { overdue: [], today: [], upcoming: [], nodate: [] };
    leads.forEach((l) => groups[dueBucket(l)].push(l));
    const names = { overdue: 'Overdue', today: 'Today', upcoming: 'Coming up', nodate: 'No follow-up set' };
    let html = ''; let i = 0;
    for (const k of Object.keys(groups)) {
      if (!groups[k].length) continue;
      html += `<div class="group-h ${k}">${names[k]} · ${groups[k].length}<span class="ln"></span></div>`;
      html += groups[k].map((l) => hotCardHTML(l, i++)).join('');
    }
    list.innerHTML = html;
  }
  function renderClients() {
    const pg = page('client');
    const all = db.leads.filter((l) => l.client);
    const st = $('[data-stats]', pg);
    if (all.length) {
      const d = new Date(); const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
      if (!st.firstChild) st.innerHTML = `<div><div class="k">Clients</div><div class="v orange" data-a></div></div><div><div class="k">New this month</div><div class="v" data-b></div></div><div><div class="k">With email</div><div class="v" data-c></div></div>`;
      countTo($('[data-a]', st), all.length);
      countTo($('[data-b]', st), all.filter((l) => (l.clientSince || '') >= monthStart).length);
      countTo($('[data-c]', st), all.filter((l) => l.email).length);
    } else st.innerHTML = '';
    const list = $('[data-list]', pg);
    $('.tools', pg).hidden = !all.length;
    if (!all.length) {
      list.innerHTML = `<div class="empty"><div class="ico">${ICON.users}</div><h3>No clients yet</h3>
        <p>Keep every client’s contact info in one place. Add them here, or open any lead and switch on “Client” when they sign.</p>
        <button class="cta" type="button" data-act="add-client">${ICON.plus}Add a client</button></div>`;
      return;
    }
    const leads = clientLeads();
    if (!leads.length) { list.innerHTML = '<div class="empty"><h3>No matches</h3><p>Try a different search.</p></div>'; return; }
    let html = ''; let last = null; let i = 0;
    for (const l of leads) {
      const ch = (clientName(l)[0] || '#').toUpperCase(); const letter = /[A-Z]/.test(ch) ? ch : '#';
      if (letter !== last) { html += `<div class="group-h">${letter}<span class="ln"></span></div>`; last = letter; }
      html += clientCardHTML(l, i++);
    }
    list.innerHTML = html;
  }
  function webHref(w) { w = (w || '').trim(); return /^https?:\/\//i.test(w) ? w : 'https://' + w; }
  function clientCardHTML(l, i) {
    const title = l.company || l.name || 'Unnamed client';
    const sub = [l.company && l.name ? l.name : '', l.phone ? fmtPhone(l.phone) : ''].filter(Boolean).join(' · ');
    const info = l.info || l.notes;
    const since = l.clientSince ? `Client since ${MON[new Date(l.clientSince).getMonth()]} ${new Date(l.clientSince).getFullYear()}` : 'Client';
    return `<div class="hc client ${ui.animate ? 'enter' : ''} ${ui.sel === l.id ? 'sel' : ''}" data-id="${esc(l.id)}" style="--i:${i}">
      <div class="hc-top"><div class="who"><b>${esc(title)}</b><span>${esc(sub || l.email || '')}</span></div></div>
      ${l.email || l.website ? `<div class="cl-lines">${l.email ? `<span>${ICON.mail}${esc(l.email)}</span>` : ''}${l.website ? `<span>${ICON.globe}${esc(l.website.replace(/^https?:\/\//i, '').replace(/\/$/, ''))}</span>` : ''}</div>` : ''}
      ${info ? `<p class="info">${esc(info)}</p>` : ''}
      <div class="hc-acts">
        ${l.phone ? `<a class="act" href="${telHref(l.phone)}" data-contact="1">${ICON.phone}Call</a><a class="act text" href="${esc(smsHref(l))}" data-contact="1">${ICON.chat}Text</a>` : ''}
        ${l.email ? `<a class="act mail" href="mailto:${esc(l.email)}" data-mail="1">${ICON.mail}Email</a>` : ''}
        ${l.website ? `<a class="act web" href="${esc(webHref(l.website))}" target="_blank" rel="noopener" data-mail="1">${ICON.globe}Site</a>` : ''}
      </div>
      <div class="src">${esc(since)}</div>
    </div>`;
  }
  function sourceText(l) {
    const kind = listOf(l);
    if (kind === 'manual') return 'Added by you' + (l.createdAt ? ` · ${MON[new Date(l.createdAt).getMonth()]} ${new Date(l.createdAt).getDate()}` : '');
    const b = db.batches.find((x) => x.id === (l.batches || [])[(l.batches || []).length - 1]);
    return `From ${kind === 'text' ? 'texts' : 'calls'}${b ? ' · ' + shortWeek(b.label) : ''}`;
  }
  function hotCardHTML(l, i) {
    const info = l.info || l.callbackNote || l.notes || l.sheetNotes;
    return `<div class="hc ${ui.animate ? 'enter' : ''} ${ui.sel === l.id ? 'sel' : ''}" data-id="${esc(l.id)}" style="--i:${i}">
      <div class="hc-top"><div class="who"><b>${esc(l.name || l.company || 'Unnamed lead')}</b><span>${esc([l.name ? l.company : '', l.phone ? fmtPhone(l.phone) : ''].filter(Boolean).join(' · '))}</span></div>${hotChip(l) || ''}</div>
      ${info ? `<p class="info">${esc(info)}</p>` : ''}
      <div class="hc-acts">
        ${l.phone ? `<a class="act" href="${telHref(l.phone)}" data-contact="1">${ICON.phone}Call</a><a class="act text" href="${esc(smsHref(l))}" data-contact="1">${ICON.chat}Text</a>` : ''}
        <button class="ghost" type="button" data-act="followed">Followed up</button>
      </div>
      <div class="src">${esc(sourceText(l))}</div>
    </div>`;
  }

  /* ---------- lead sheet ---------- */
  function openSheet(id, focusFollow) {
    ui.openId = id; ui.sel = id;
    $('#toast').hidden = true;
    renderSheet(true);
    $('#sheet').classList.add('open'); $('#sheet').setAttribute('aria-hidden', 'false');
    $('#scrim').hidden = false;
    if (focusFollow) setTimeout(() => { const el = $('#fuWhen') || $('[data-field=info]'); el && el.focus(); }, 380);
  }
  function closeSheet() {
    const l = byId.get(ui.openId);
    // A new hot lead left completely empty is thrown away.
    if (l && (listOf(l) === 'manual' || l.id === ui.freshId) && !l.name && !l.phone && !l.company && !l.info && !l.notes && !l.email) {
      db.leads = db.leads.filter((x) => x !== l);
      // a week created just for this person goes too
      if (ui.freshBatch && !db.leads.some((x) => (x.batches || []).includes(ui.freshBatch))) db.batches = db.batches.filter((b) => b.id !== ui.freshBatch);
      reindex(); save();
    }
    ui.freshId = null; ui.freshBatch = null;
    ui.openId = null;
    $('#sheet').classList.remove('open'); $('#sheet').setAttribute('aria-hidden', 'true');
    $('#scrim').hidden = true;
    renderAll();
  }
  function renderSheet(force) {
    const l = byId.get(ui.openId);
    if (!l) { closeSheet(); return; }
    const body = $('#sheetBody');
    const a = document.activeElement;
    if (!force && a && body.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return; // don't clobber typing
    const kind = listOf(l); const st = l.status || 'new';
    const extra = Object.entries(l.extra || {}).filter(([, v]) => v);
    const addr = [l.address, l.city, l.state, l.zip].filter(Boolean).join(', ');
    const weeks = (l.batches || []).map((id) => db.batches.find((b) => b.id === id)).filter(Boolean);
    body.innerHTML = `
      <div class="s-head"><div><h2>${esc(l.name || l.company || (l.client ? 'New client' : kind === 'manual' ? 'New hot lead' : 'Unknown'))}</h2>${l.name && l.company ? `<div class="co">${esc(l.company)}</div>` : ''}</div>
        <button class="x" type="button" data-act="close" aria-label="Close">${ICON.x}</button></div>
      ${l.phone ? `<div class="s-acts"><a class="act" href="${telHref(l.phone)}" data-contact="1">${ICON.phone}Call</a>
        <a class="act text" href="${esc(smsHref(l, kind === 'text' && !l.client ? fillTemplate(currentTemplate(l), l) : ''))}" data-contact="1">${ICON.chat}Text</a>${l.email ? `<a class="act mail" href="mailto:${esc(l.email)}" data-mail="1">${ICON.mail}Email</a>` : ''}</div>` : (l.email ? `<div class="s-acts"><a class="act mail" href="mailto:${esc(l.email)}" data-mail="1">${ICON.mail}Email</a></div>` : '')}

      ${onDnc(l.phone) ? `<div class="dncwarn">This number is on your do-not list.</div>` : ''}
      <div class="sec"><div class="clientbox ${l.client ? 'on' : ''}"><div class="hotrow"><span>${ICON.users.replace('<svg', '<svg style="width:18px;height:18px;vertical-align:-3px"')} Client${l.client && l.clientSince ? ` <small>since ${esc(fmtStamp(l.clientSince).split(' · ')[0].split(',')[0])}</small>` : ''}</span>
          <button class="sw ${l.client ? 'on' : ''}" type="button" data-act="client" role="switch" aria-checked="${!!l.client}" aria-label="Client"></button></div></div></div>

      ${l.client ? '' : `<div class="sec"><div class="hotbox ${l.flagged ? 'on' : ''}">
        <div class="hotrow"><span>${ICON.star.replace('<svg', '<svg style="color:var(--star);fill:var(--star);stroke:none;vertical-align:-3px"')} Hot lead</span>
          <button class="sw ${l.flagged ? 'on' : ''}" type="button" data-act="hot" role="switch" aria-checked="${!!l.flagged}" aria-label="Hot lead"></button></div>
        ${l.flagged ? `<div class="fu"><input type="datetime-local" id="fuWhen" value="${toLocalInput(l.callbackAt)}" aria-label="Follow up">
          <div class="presets">${[['1h', 'In 1 hour'], ['pm', '3pm'], ['tom', 'Tomorrow'], ['mon', 'Next Monday'], ['wk', '1 week'], ['2wk', '2 weeks']].map(([k, t]) => `<button type="button" data-preset="${k}">${t}</button>`).join('')}</div></div>` : ''}
      </div></div>`}

      ${kind !== 'manual' && !l.client ? `<div class="sec"><h4>${kind === 'text' ? 'How did the text go?' : 'How did the call go?'}</h4>
        <div class="stgrid">${ALL_ST[kind].map((s) => `<button type="button" class="q ${s} ${st === s ? 'on' : ''}" data-st="${s}">${STATUSES[s].label}</button>`).join('')}</div></div>` : ''}

      <div class="sec"><h4>${l.client ? 'Client info' : 'About them'}</h4>
        <div class="fld"><textarea data-field="info" rows="3" placeholder="${l.client ? 'What you do for them, their plan and price, renewal date, logins…' : 'What they need, budget, timing, family, anything worth remembering…'}">${esc(l.info || '')}</textarea></div>
        <div class="fld"><label>Name</label><input data-field="name" value="${esc(l.name || '')}" autocomplete="off"></div>
        <div class="fld"><label>Phone</label><input data-field="phone" type="tel" inputmode="tel" value="${esc(fmtPhone(l.phone || ''))}" autocomplete="off"></div>
        <div class="fld"><label>Company</label><input data-field="company" value="${esc(l.company || '')}" autocomplete="off"></div>
        <div class="fld"><label>Email</label><input data-field="email" type="email" inputmode="email" value="${esc(l.email || '')}" autocomplete="off" autocapitalize="off"></div>
        ${l.client ? `<div class="fld"><label>Website</label><input data-field="website" type="url" inputmode="url" value="${esc(l.website || '')}" autocomplete="off" autocapitalize="off" placeholder="theirbusiness.com"></div>
        <div class="fld"><label>Address</label><input data-field="address" value="${esc([l.address, l.city, l.state, l.zip].filter(Boolean).join(', '))}" autocomplete="off"></div>` : ''}
        <div class="fld"><label>Notes</label><textarea data-field="notes" rows="3" placeholder="Call notes…">${esc(l.notes || '')}</textarea></div>
        ${l.sheetNotes ? `<div class="from"><b>From the sheet:</b> ${esc(l.sheetNotes)}</div>` : ''}
      </div>

      ${(addr && !l.client) || extra.length ? `<div class="sec"><h4>Details</h4><dl class="kv">${addr && !l.client ? `<dt>Address</dt><dd>${esc(addr)}</dd>` : ''}${extra.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
      ${weeks.length ? `<div class="sec"><h4>On sheets</h4>${weeks.map((b) => `<span class="chip" style="margin:0 4px 4px 0">${kindOf(b) === 'text' ? 'Texts' : 'Calls'} · ${esc(shortWeek(b.label))}</span>`).join('')}</div>` : ''}
      <div class="sec"><h4>History</h4>${(l.history || []).length ? `<ul class="hist">${l.history.slice(0, 30).map((h) => `<li><time>${esc(fmtStamp(h.t))}</time><span>${esc(h.text)}</span></li>`).join('')}</ul>` : '<div style="color:var(--muted);font-size:14px">Nothing yet.</div>'}</div>
      <div class="s-foot"><button class="ghost danger" type="button" data-act="delete">Delete</button><button class="btn primary" type="button" data-act="close">Done</button></div>`;
  }

  const sheet = $('#sheet');
  sheet.addEventListener('click', (e) => {
    const l = byId.get(ui.openId); if (!l) return;
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.contact) { markContacted(l); return; }
    if (t.dataset.mail) return;
    if (t.dataset.st) { setStatus(l, t.dataset.st, t); return; }
    if (t.dataset.preset) { l.callbackAt = preset(t.dataset.preset).toISOString(); logEvent(l, `Follow-up set — ${fmtWhen(l.callbackAt)}`); touch(l); save(); renderAll(); return; }
    const act = t.dataset.act;
    if (act === 'close') closeSheet();
    else if (act === 'client') { if (l.client) unmakeClient(l); else makeClient(l, t); }
    else if (act === 'hot') { if (l.flagged) { l.flagged = false; logEvent(l, 'Removed from hot leads'); touch(l); save(); renderAll(); } else makeHot(l, t); }
    else if (act === 'delete') confirmBox('Delete this lead?', `${esc(l.name || fmtPhone(l.phone) || 'This lead')} will be removed from every device.`, 'Delete', () => {
      db.leads = db.leads.filter((x) => x !== l); reindex(); save(); ui.openId = null; closeSheet(); toast('Lead deleted');
    });
  });
  sheet.addEventListener('input', (e) => {
    const l = byId.get(ui.openId); const f = e.target.dataset.field; if (!l || !f) return;
    if (f === 'phone') l.phone = normPhone(e.target.value);
    else if (f === 'address') { l.address = e.target.value; l.city = ''; l.state = ''; l.zip = ''; }
    else l[f] = e.target.value;
    touch(l); save();
    if (f === 'name') { const h = $('.s-head h2', sheet); if (h) h.textContent = l.name || l.company || (l.client ? 'New client' : 'New hot lead'); }
  });
  sheet.addEventListener('change', (e) => {
    const l = byId.get(ui.openId); if (!l) return;
    if (e.target.id === 'fuWhen') { l.callbackAt = fromLocalInput(e.target.value); logEvent(l, l.callbackAt ? `Follow-up set — ${fmtWhen(l.callbackAt)}` : 'Follow-up cleared'); touch(l); save(); renderCounts(); }
    if (e.target.dataset.field === 'phone') { e.target.value = fmtPhone(l.phone); reindex(); }
  });
  sheet.addEventListener('focusout', () => setTimeout(() => { if (!sheet.contains(document.activeElement)) renderPage(ui.tab); }, 0));
  $('#scrim').addEventListener('click', closeSheet);

  function addHotLead() {
    const l = { id: uid(), ord: Date.now(), list: 'manual', name: '', phone: '', company: '', email: '', info: '', notes: '', status: 'new', flagged: true,
      callbackAt: preset('tom').toISOString(), batches: [], history: [{ t: nowISO(), text: 'Added as a hot lead' }], createdAt: nowISO(), updatedAt: nowISO() };
    db.leads.push(l); reindex(); save();
    openSheet(l.id);
    setTimeout(() => { const el = $('[data-field=name]', sheet); el && el.focus(); }, 380);
  }

  function addClient() {
    const l = { id: uid(), ord: Date.now(), list: 'manual', name: '', phone: '', company: '', email: '', website: '', info: '', notes: '', status: 'new', flagged: false,
      client: true, clientSince: nowISO(), callbackAt: null, batches: [], history: [{ t: nowISO(), text: 'Added as a client' }], createdAt: nowISO(), updatedAt: nowISO() };
    db.leads.push(l); reindex(); save();
    openSheet(l.id);
    setTimeout(() => { const el = $('[data-field=company]', sheet); el && el.focus(); }, 380);
  }

  /* ---------- adding calls & texts by hand ---------- */
  // The week new people go on: the one being viewed, else this week's sheet, else a new one.
  function targetBatch(kind) {
    const cur = ui.week[kind] !== 'all' ? currentBatch(kind) : null;
    if (cur) return { b: cur, created: false };
    const label = weekLabel(new Date());
    const same = batchesOf(kind).filter((b) => b.label === label).pop();
    if (same) return { b: same, created: false };
    const b = { id: uid(), kind, label, fileName: 'Added by hand', importedAt: nowISO(), updatedAt: nowISO(), count: 0, dupes: 0 };
    if (kind === 'text') b.template = (batchesOf('text').slice(-1)[0] || {}).template ?? DEFAULT_TEMPLATE;
    db.batches.push(b);
    return { b, created: true };
  }
  function nextOrd() { return db.leads.reduce((mx, l) => Math.max(mx, l.ord || 0), 0) + 1; }

  function showAddMenu(kind) {
    const word = kind === 'text' ? 'text' : 'call';
    const cur = ui.week[kind] !== 'all' ? currentBatch(kind) : null;
    const m = openModal(`<h2>Add ${word}s</h2><p class="lead">They go on ${esc(cur ? cur.label : weekLabel(new Date()))}.</p>
      <div class="setlist">
        <button type="button" data-a="one">Add one person<small>Type a name and number</small></button>
        <button type="button" data-a="paste">Paste a list<small>One person per line, e.g. \u201cTom Anderson 218-555-0101\u201d</small></button>
        <button type="button" data-a="file">Upload a sheet<small>CSV or Excel file</small></button>
      </div><div class="mfoot"><button class="btn" type="button" data-x>Cancel</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      closeModal();
      if (a === 'one') addOne(kind);
      if (a === 'paste') showPaste(kind);
      if (a === 'file') { importKind = kind; $('#fileInput').click(); }
    });
  }

  function addOne(kind) {
    const { b, created } = targetBatch(kind);
    const l = { id: uid(), ord: nextOrd(), list: kind, name: '', phone: '', company: '', email: '', info: '', notes: '', status: 'new', flagged: false, callbackAt: null,
      batches: [b.id], history: [{ t: nowISO(), text: `Added by hand to ${b.label}` }], createdAt: nowISO(), updatedAt: nowISO() };
    db.leads.push(l); reindex();
    ui.week[kind] = b.id; ui.freshId = l.id; ui.freshBatch = created ? b.id : null; ui.animate = true;
    save(); renderAll(); openSheet(l.id);
    setTimeout(() => { const el = $('[data-field=name]', sheet); el && el.focus(); }, 380);
  }

  // "Tom Anderson, Anderson Docks 218-555-0101" -> name, company, phone
  function parseLine(line) {
    const m = line.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
    if (!m) return null;
    const phone = normPhone(m[0]);
    const rest = (line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length))
      .split(/\t|,|;|\s[-\u2013|]\s/).map((x) => x.trim()).filter(Boolean);
    return { phone, name: rest[0] || '', company: rest[1] || '', sheetNotes: rest.slice(2).join(', ') };
  }
  function showPaste(kind) {
    const m = openModal(`<h2>Paste ${kind === 'text' ? 'texts' : 'calls'}</h2>
      <p class="lead">One person per line. Put the name first, then the number. A company after a comma works too.</p>
      <div class="field"><textarea id="pasteBox" rows="8" placeholder="Tom Anderson, Anderson Docks 218-555-0101&#10;Lisa Berg 218.555.0102&#10;(218) 555-0103"></textarea></div>
      <div class="note-box" id="pasteSum">Paste or type your list above.</div>
      <div class="mfoot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok disabled>Add</button></div>`);
    const box = $('#pasteBox', m);
    const read = () => box.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((x) => ({ x, r: parseLine(x) }));
    box.addEventListener('input', () => {
      const rows = read(); const ok = rows.filter((r) => r.r); const bad = rows.length - ok.length;
      $('#pasteSum', m).innerHTML = rows.length
        ? `<b>${ok.length}</b> ${ok.length === 1 ? 'person' : 'people'} found` + (bad ? ` · ${bad} line${bad === 1 ? '' : 's'} without a phone number (skipped)` : '')
        : 'Paste or type your list above.';
      $('[data-ok]', m).disabled = !ok.length;
    });
    $('[data-x]', m).onclick = closeModal;
    $('[data-ok]', m).onclick = () => {
      const recs = read().filter((r) => r.r).map((r) => r.r);
      const { b } = targetBatch(kind);
      let added = 0, again = 0, blocked = 0; const seen = new Set();
      for (const r of recs) {
        if (seen.has(r.phone)) continue; seen.add(r.phone);
        if (onDnc(r.phone)) { blocked++; continue; }
        const ex = byPhone.get(kind + ':' + r.phone);
        if (ex) {
          mergeFields(ex, { ...r, extra: {} });
          if (!(ex.batches || []).includes(b.id)) {
            ex.batches = [...(ex.batches || []), b.id]; ex.ord = nextOrd();
            if (!ex.flagged && !CLOSED.has(ex.status)) ex.status = 'new';
            logEvent(ex, `On ${b.label} again`); again++;
          }
          touch(ex); continue;
        }
        const l = { id: uid(), ord: nextOrd(), list: kind, ...r, email: '', info: '', notes: '', extra: {}, status: 'new', flagged: false, callbackAt: null,
          batches: [b.id], history: [{ t: nowISO(), text: `Added by hand to ${b.label}` }], createdAt: nowISO(), updatedAt: nowISO() };
        db.leads.push(l); byId.set(l.id, l); byPhone.set(kind + ':' + l.phone, l); added++;
      }
      b.count = db.leads.filter((l) => (l.batches || []).includes(b.id)).length; b.updatedAt = nowISO();
      db.leads.sort((a, c) => (a.ord || 0) - (c.ord || 0));
      closeModal();
      ui.week[kind] = b.id; ui.f[kind] = 'all'; ui.animate = true;
      $$('[data-f]', page(kind)).forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
      save(); renderAll();
      toast(`Added ${added} ${kind === 'text' ? 'text' : 'call'}${added === 1 ? '' : 's'}` + (again ? ` · ${again} already on an earlier week` : '') + (blocked ? ` · ${blocked} on your do-not list left out` : ''));
    };
    setTimeout(() => box.focus(), 50);
  }

  /* ---------- page interactions ---------- */
  function onPageClick(e) {
    const kind = e.currentTarget.dataset.kind;
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'import') { importKind = kind; $('#fileInput').click(); return; }
      if (a === 'more') { ui.limit[kind] += PAGE; renderPage(kind); return; }
      if (a === 'add-hot') { addHotLead(); return; }
      if (a === 'add-client') { addClient(); return; }
      if (a === 'add') { showAddMenu(kind); return; }
    }
    const wk = e.target.closest('[data-week]');
    if (wk) { ui.week[kind] = wk.dataset.week; ui.limit[kind] = PAGE; ui.animate = true; renderAll(); return; }
    const seg = e.target.closest('[data-f]');
    if (seg) { ui.f[kind] = seg.dataset.f; $$('[data-f]', e.currentTarget).forEach((b) => b.classList.toggle('on', b === seg)); ui.limit[kind] = PAGE; ui.animate = true; renderAll(); return; }
    const card = e.target.closest('[data-id]'); if (!card) return;
    const l = byId.get(card.dataset.id); if (!l) return;
    ui.sel = l.id;
    if (e.target.closest('[data-contact]')) { markContacted(l); return; }
    if (e.target.closest('[data-mail]')) return;
    const st = e.target.closest('[data-st]'); if (st) { setStatus(l, st.dataset.st, st); return; }
    const hb = e.target.closest('[data-hot]');
    if (hb) { hb.classList.add('pop'); toggleHot(l, hb); return; }
    if (act && act.dataset.act === 'followed') {
      logEvent(l, 'Followed up'); l.lastCalledAt = nowISO(); touch(l); save();
      confirmBox('Followed up — what next?', `${esc(l.name || fmtPhone(l.phone))}`, 'Follow up again next week', () => {
        l.callbackAt = preset('wk').toISOString(); logEvent(l, `Follow-up set — ${fmtWhen(l.callbackAt)}`); touch(l); save(); renderAll(); toast('Next follow-up in a week');
      }, { label: 'No longer hot', fn: () => { l.flagged = false; logEvent(l, 'Removed from hot leads'); touch(l); save(); renderAll(); } });
      return;
    }
    openSheet(l.id);
  }
  $$('.page').forEach((pg) => {
    pg.addEventListener('click', onPageClick);
    const q = $('[data-q]', pg);
    q.addEventListener('input', () => { ui.q[pg.dataset.kind] = q.value; if (ui.limit[pg.dataset.kind]) ui.limit[pg.dataset.kind] = PAGE; renderPage(pg.dataset.kind); });
  });
  // Weekly text message template
  page('text').addEventListener('input', (e) => {
    if (!e.target.matches('[data-tmpl] textarea')) return;
    const b = db.batches.find((x) => x.id === e.target.dataset.batch); if (!b) return;
    b.template = e.target.value; b.updatedAt = nowISO(); save();
  });
  page('text').addEventListener('focusout', (e) => { if (e.target.matches('[data-tmpl] textarea')) renderPage('text'); });

  function switchTab(tab) {
    if (ui.tab === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    ui.tab = tab; ui.animate = true;
    $$('.tab').forEach((t) => { t.classList.toggle('on', t.dataset.tab === tab); t.setAttribute('aria-selected', t.dataset.tab === tab); });
    $$('.page').forEach((p) => { p.hidden = p.dataset.kind !== tab; });
    window.scrollTo({ top: 0 });
    renderAll();
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

  /* ---------- modal helpers ---------- */
  function openModal(html, cls = '') {
    // A fresh element each time, so handlers from an earlier dialog can't fire again.
    const old = $('#modal'); const m = old.cloneNode(false); old.replaceWith(m);
    m.className = 'modal ' + cls; m.innerHTML = html; $('#modalWrap').hidden = false;
    return m;
  }
  function closeModal() { $('#modalWrap').hidden = true; $('#modal').innerHTML = ''; }
  $('#modalWrap').addEventListener('mousedown', (e) => { if (e.target.id === 'modalWrap') closeModal(); });
  function confirmBox(title, html, okLabel, onOk, alt) {
    const m = openModal(`<h2>${title}</h2><p class="lead">${html}</p><div class="mfoot"><button class="btn" type="button" data-x>Cancel</button>${alt ? `<button class="btn" type="button" data-alt>${esc(alt.label)}</button>` : ''}<button class="btn primary" type="button" data-ok>${esc(okLabel)}</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal; $('[data-ok]', m).onclick = () => { closeModal(); onOk(); };
    if (alt) $('[data-alt]', m).onclick = () => { closeModal(); alt.fn(); };
  }
  function promptBox(title, value, onOk) {
    const m = openModal(`<h2>${esc(title)}</h2><div class="field" style="margin-top:12px"><input id="pv" value="${esc(value)}"></div><div class="mfoot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok>Save</button></div>`, 'small');
    const go = () => { const v = $('#pv').value; closeModal(); onOk(v); };
    $('[data-x]', m).onclick = closeModal; $('[data-ok]', m).onclick = go; $('#pv').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('#pv').focus(), 30);
  }

  /* ---------- settings (tap the logo) ---------- */
  function showSettings() {
    const kind = ui.tab;
    const m = openModal(`<h2>Settings</h2><p class="lead" id="syncStatus">${esc(syncStatusText())}</p>
      <div class="setlist">
        <button type="button" data-s="sync">Phone ↔ computer sync<small>${sync.cfg ? 'Connected — tap to change' : 'Keep the same list on every device'}</small></button>
        <button type="button" data-s="install">Install as an app<small>Home screen icon, full-screen, works offline</small></button>
        <button type="button" data-s="dnc">Do-not list<small>${dncCount() ? dncCount().toLocaleString() + ' numbers \u2014 never added to Calls or Texts' : 'Numbers that never go on Calls or Texts'}</small></button>
        ${(kind === 'call' || kind === 'text') && currentBatch(kind) ? `<button type="button" data-s="rename">Rename this week<small>${esc(currentBatch(kind).label)}</small></button>
        <button type="button" data-s="delweek">Delete this week\u2019s sheet<small>Keeps anyone with notes, a status or a hot star</small></button>` : ''}
        <button type="button" data-s="export">Export ${kind === 'client' ? 'clients' : kind === 'hot' ? 'hot leads' : kind === 'text' ? 'this week\u2019s texts' : 'this week\u2019s calls'} (CSV)<small>Open in Excel or Google Sheets</small></button>
        <button type="button" data-s="backup">Download a backup<small>Everything, as one file</small></button>
        <button type="button" data-s="restore">Restore from a backup</button>
        <button type="button" data-s="wipe" class="danger">Erase everything</button>
      </div>
      <div class="mfoot"><button class="btn primary" type="button" data-x>Close</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
    m.addEventListener('click', (e) => {
      const s = e.target.closest('[data-s]')?.dataset.s; if (!s) return;
      if (s === 'sync') showSyncSetup();
      if (s === 'install') { closeModal(); showInstall(); }
      if (s === 'dnc') showDnc();
      if (s === 'rename') { const b = currentBatch(kind); promptBox('Rename this week', b.label, (v) => { if (v.trim()) { b.label = v.trim(); b.updatedAt = nowISO(); save(); renderAll(); } }); }
      if (s === 'delweek') deleteWeek(currentBatch(kind));
      if (s === 'export') { closeModal(); exportCSV(kind === 'client' ? clientLeads() : kind === 'hot' ? hotLeads() : weekLeads(kind), kind === 'client' ? 'clients' : kind === 'hot' ? 'hot-leads' : kind === 'text' ? 'texts' : 'calls'); }
      if (s === 'backup') { closeModal(); download(`lakestate-leads-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db, (k, v) => (k === '_hay' ? undefined : v)), 'application/json'); }
      if (s === 'restore') { closeModal(); $('#restoreInput').click(); }
      if (s === 'wipe') confirmBox('Erase everything?', 'All calls, texts, hot leads, clients and notes will be deleted (your do-not list is kept)' + (sync.cfg ? ' on every synced device' : ' on this device') + '. Download a backup first if you might want them.', 'Erase all', () => {
        db = { ...blank(), tombstones: db.tombstones || {}, dnc: db.dnc || {} }; reindex(); save(true); ui.week = { call: null, text: null }; ui.animate = true; renderAll(); toast('Everything erased');
      });
    });
  }
  $('#logoBtn').addEventListener('click', showSettings);

  function showDnc(msg) {
    const n = dncCount();
    const m = openModal(`<h2>Do-not list</h2>
      <p class="lead"><b>${n.toLocaleString()}</b> number${n === 1 ? '' : 's'}. They\u2019re left out of every sheet you import or paste, and anyone you mark \u201cDo not contact\u201d is added automatically.</p>
      ${msg ? `<p class="okmsg">${msg}</p>` : ''}
      <div class="field"><textarea id="dncBox" rows="5" placeholder="Paste numbers here, one per line or mixed in with other text"></textarea></div>
      <div class="dncbtns">
        <button class="btn primary" type="button" data-d="add">Add these numbers</button>
        <button class="btn" type="button" data-d="file">Upload a file</button>
      </div>
      <div class="dncbtns">
        <button class="btn" type="button" data-d="check">Check or remove a number</button>
        ${n ? '<button class="btn" type="button" data-d="dl">Download the list</button>' : ''}
      </div>
      <div class="mfoot"><button class="btn primary" type="button" data-x>Done</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
    const addPhones = (set) => {
      const added = dncSet([...set], true);
      const sw = sweepDnc();
      save(true); renderAll();
      showDnc(`Added <b>${added.toLocaleString()}</b> new number${added === 1 ? '' : 's'}` + (set.size - added ? ` (${(set.size - added).toLocaleString()} were already on it)` : '') + '.' +
        (sw.removed ? ` Took <b>${sw.removed}</b> untouched ${sw.removed === 1 ? 'person' : 'people'} off your sheets.` : '') +
        (sw.kept ? ` ${sw.kept} you\u2019d already worked ${sw.kept === 1 ? 'stays' : 'stay'}, marked \u201cDo-not list\u201d.` : ''));
    };
    m.addEventListener('click', (e) => {
      const d = e.target.closest('[data-d]')?.dataset.d; if (!d) return;
      if (d === 'add') { const set = phonesIn($('#dncBox').value); if (!set.size) { toast('No phone numbers found in that text'); return; } addPhones(set); }
      if (d === 'file') {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.txt,.csv,.tsv,.xlsx,.xls,.xlsm,.ods';
        inp.onchange = async () => {
          const f = inp.files[0]; if (!f) return;
          try {
            let text;
            if (/\.(xlsx|xls|xlsm|ods)$/i.test(f.name)) { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); text = wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n'); }
            else text = await f.text();
            const set = phonesIn(text); if (!set.size) { toast('No phone numbers found in that file'); return; }
            addPhones(set);
          } catch (err) { toast('Could not read that file: ' + err.message); }
        };
        inp.click();
      }
      if (d === 'dl') download(`lakestate-do-not-list-${new Date().toISOString().slice(0, 10)}.txt`, Object.keys(db.dnc).filter(onDnc).sort().map(fmtPhone).join('\r\n'), 'text/plain');
      if (d === 'check') promptBox('Check a number', '', (v) => {
        const p = normPhone(v); if (p.length !== 10) { toast('Type a 10-digit number'); return; }
        if (!onDnc(p)) { showDnc(`${esc(fmtPhone(p))} is <b>not</b> on your do-not list.`); return; }
        confirmBox('On your do-not list', `${esc(fmtPhone(p))} is on the list. Take it off?`, 'Take it off', () => { dncSet([p], false); save(true); renderAll(); showDnc(`Took ${esc(fmtPhone(p))} off the list.`); }, { label: 'Keep it', fn: () => showDnc() });
      });
    });
  }

  function deleteWeek(b) {
    if (!b) return;
    const only = db.leads.filter((l) => (l.batches || []).length === 1 && l.batches[0] === b.id);
    const keep = only.filter((l) => l.client || l.flagged || (l.status || 'new') !== 'new' || l.notes || l.info);
    confirmBox(`Delete \u201c${esc(b.label)}\u201d?`, `Removes ${only.length - keep.length} untouched ${kindOf(b) === 'text' ? 'texts' : 'calls'} from this sheet.` + (keep.length ? ` ${keep.length} people you\u2019ve worked are kept.` : ''), 'Delete sheet', () => {
      const keepIds = new Set(keep.map((l) => l.id));
      db.leads = db.leads.filter((l) => !(only.includes(l) && !keepIds.has(l.id)));
      db.leads.forEach((l) => { if (l.batches) l.batches = l.batches.filter((x) => x !== b.id); });
      db.batches = db.batches.filter((x) => x !== b);
      ui.week[kindOf(b)] = null; ui.animate = true;
      reindex(); save(); renderAll(); toast('Sheet deleted');
    });
  }

  async function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
  function exportCSV(leads, base) {
    if (!leads.length) { toast('Nothing to export'); return; }
    const extraKeys = [...new Set(leads.flatMap((l) => Object.keys(l.extra || {})))];
    const head = ['Name', 'Company', 'Phone', 'Email', 'Website', 'Address', 'City', 'State', 'Zip', 'List', 'Status', 'Client', 'Client since', 'Hot', 'Follow up', 'About them', 'Notes', 'Sheet notes', 'Sheets', ...extraKeys];
    const rows = leads.map((l) => [l.name, l.company, fmtPhone(l.phone), l.email, l.website, l.address, l.city, l.state, l.zip, listOf(l), STATUSES[l.status || 'new'].label,
      l.client ? 'Yes' : '', l.clientSince ? new Date(l.clientSince).toLocaleDateString() : '',
      l.flagged ? 'Yes' : '', l.callbackAt ? new Date(l.callbackAt).toLocaleString() : '', l.info, l.notes, l.sheetNotes,
      (l.batches || []).map((id) => db.batches.find((b) => b.id === id)?.label).filter(Boolean).join('; '), ...extraKeys.map((k) => (l.extra || {})[k])]);
    download(`lakestate-${base}-${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
    toast(`Exported ${leads.length}`);
  }
  $('#restoreInput').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.leads)) throw new Error('Not a Lakestate Leads backup');
      confirmBox('Restore this backup?', `${d.leads.length} people and ${(d.batches || []).length} sheets will be merged into this device${sync.cfg ? ' and synced' : ''}.`, 'Restore', () => {
        const ids = new Set(d.leads.map((l) => l.id)); const bids = new Set((d.batches || []).map((b) => b.id));
        db.leads = [...db.leads.filter((l) => !ids.has(l.id)), ...d.leads.map((l) => ({ ...l, updatedAt: nowISO() }))];
        db.batches = [...db.batches.filter((b) => !bids.has(b.id)), ...(d.batches || []).map((b) => ({ ...b, updatedAt: nowISO() }))];
        for (const id of [...ids, ...bids]) delete db.tombstones[id];
        for (const [p, e] of Object.entries(d.dnc || {})) { const o = db.dnc[p]; if (!o || e[0] > o[0]) db.dnc[p] = e; }
        reindex(); save(true); ui.animate = true; renderAll(); toast('Backup restored');
      });
    } catch (err) { toast('Could not read that file: ' + err.message); }
  });
  /* ---------- import ---------- */
  const FIELDS = [
    ['phone', 'Phone', /^(phone|phone ?(number|#|1)?|primary phone|tel(ephone)?|cell|cell ?phone|mobile|mobile ?phone|number|contact ?(number|phone)|work ?phone|business ?phone|direct|ph|ph ?#)$/i, /(phone|cell|mobile|tel\b)/i],
    ['first', 'First name', /^(first|first ?name|fname|given ?name)$/i, null],
    ['last', 'Last name', /^(last|last ?name|lname|surname|family ?name)$/i, null],
    ['name', 'Full name', /^(name|full ?name|contact|contact ?name|owner|owner ?name|lead|lead ?name|customer|client|person)$/i, /(name|contact)/i],
    ['company', 'Company', /^(company|company ?name|business|business ?name|organization|organisation|org|account|account ?name|firm|employer)$/i, /(company|business|org)/i],
    ['email', 'Email', /^(e-?mail|e-?mail ?address|email1)$/i, /mail/i],
    ['address', 'Address', /^(address|street|street ?address|address ?1|addr|mailing ?address|property ?address)$/i, /(address|street)/i],
    ['city', 'City', /^(city|town)$/i, null],
    ['state', 'State', /^(state|st|province|region)$/i, null],
    ['zip', 'Zip', /^(zip|zip ?code|postal|postal ?code|postcode)$/i, null],
    ['sheetNotes', 'Notes', /^(notes?|comments?|remarks?|description|details|info)$/i, /(note|comment)/i],
  ];

  async function readFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true, raw: false });
    const sheets = wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false, blankrows: false }) }))
      .filter((s) => s.rows.length);
    if (!sheets.length) throw new Error('That file looks empty');
    // Pick the sheet with the most phone-looking cells.
    sheets.forEach((s) => { s.score = s.rows.slice(0, 200).flat().filter((c) => { const d = normPhone(c); return d.length === 10; }).length + s.rows.length / 1000; });
    sheets.sort((a, b) => b.score - a.score);
    return sheets;
  }

  function findHeaderRow(rows) {
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const cells = rows[i].map((c) => String(c).trim());
      const filled = cells.filter(Boolean);
      if (filled.length < 2) continue;
      const hits = cells.filter((c) => FIELDS.some(([, , ex, loose]) => ex.test(c) || (loose && loose.test(c) && c.length < 30))).length;
      const phoneish = cells.filter((c) => normPhone(c).length >= 10).length;
      if (hits >= 1 && phoneish === 0) return i;
    }
    return -1;
  }

  function guessMapping(headers, sample) {
    const map = {};
    const used = new Set();
    for (const [key, , exact] of FIELDS) {
      const i = headers.findIndex((h, idx) => !used.has(idx) && exact.test(String(h).trim()));
      if (i >= 0) { map[key] = i; used.add(i); }
    }
    for (const [key, , , loose] of FIELDS) {
      if (map[key] != null || !loose) continue;
      const i = headers.findIndex((h, idx) => !used.has(idx) && loose.test(String(h)));
      if (i >= 0) { map[key] = i; used.add(i); }
    }
    if (map.phone == null) {
      // Find the column with the most phone-looking values.
      let best = -1, bestN = 0;
      headers.forEach((_, idx) => {
        if (used.has(idx)) return;
        const n = sample.filter((r) => { const d = normPhone(r[idx]); return d.length === 10 || d.length === 7; }).length;
        if (n > bestN) { bestN = n; best = idx; }
      });
      if (best >= 0 && bestN >= Math.max(1, sample.length * 0.4)) { map.phone = best; used.add(best); }
    }
    if (map.name == null && map.first == null && map.company == null) {
      // First mostly-text column becomes the name.
      const i = headers.findIndex((_, idx) => !used.has(idx) && sample.filter((r) => /[a-z]{2,}/i.test(r[idx] || '') && !/@/.test(r[idx])).length >= sample.length * 0.6);
      if (i >= 0) { map.name = i; used.add(i); }
    }
    return map;
  }


  function toRecord(row, headers, map) {
    const get = (k) => (map[k] != null ? String(row[map[k]] == null ? '' : row[map[k]]).trim() : '');
    const name = get('name') || [get('first'), get('last')].filter(Boolean).join(' ');
    const usedIdx = new Set(Object.values(map));
    const extra = {};
    headers.forEach((h, i) => { if (!usedIdx.has(i)) { const v = String(row[i] == null ? '' : row[i]).trim(); if (v) extra[h] = v; } });
    return { name, company: get('company'), phone: normPhone(get('phone')), phoneRaw: get('phone'), email: get('email'), address: get('address'),
      city: get('city'), state: get('state'), zip: get('zip'), sheetNotes: get('sheetNotes'), extra };
  }

  function mergeFields(l, r) {
    for (const k of ['name', 'company', 'email', 'address', 'city', 'state', 'zip']) if (!l[k] && r[k]) l[k] = r[k];
    if (r.sheetNotes && !(l.sheetNotes || '').includes(r.sheetNotes)) l.sheetNotes = l.sheetNotes ? `${l.sheetNotes} | ${r.sheetNotes}` : r.sheetNotes;
    l.extra = { ...(r.extra || {}), ...(l.extra || {}) };
  }


  let importKind = 'call';
  let importQueue = [];
  $('#fileInput').addEventListener('change', (e) => { const files = Array.from(e.target.files); e.target.value = ''; queueImports(files); });
  function queueImports(files) { importQueue = files.filter(Boolean); nextImport(); }
  async function nextImport() {
    const file = importQueue.shift(); if (!file) return;
    try { showMapping(file, await readFile(file), 0); }
    catch (err) { console.error(err); toast(`Couldn't read ${file.name}: ${err.message}`); nextImport(); }
  }

  function showMapping(file, sheets, sheetIdx) {
    const kind = importKind;
    const rows = sheets[sheetIdx].rows;
    const h = findHeaderRow(rows);
    let headers, data;
    if (h >= 0) { headers = rows[h].map((c, i) => String(c).trim() || `Column ${i + 1}`); data = rows.slice(h + 1); }
    else { const w = Math.max(...rows.slice(0, 50).map((r) => r.length)); headers = Array.from({ length: w }, (_, i) => `Column ${i + 1}`); data = rows; }
    data = data.filter((r) => r.some((c) => String(c).trim()));
    const width = Math.max(headers.length, ...data.slice(0, 50).map((r) => r.length));
    while (headers.length < width) headers.push(`Column ${headers.length + 1}`);
    const map = guessMapping(headers, data.slice(0, 50));

    const used = new Set(batchesOf(kind).map((b) => b.label));
    let label = weekLabel(new Date());
    if (used.has(label)) { let n = 2; while (used.has(`${label} (${n})`)) n++; label = `${label} (${n})`; }
    const prevTemplate = (batchesOf('text').slice(-1)[0] || {}).template ?? DEFAULT_TEMPLATE;

    const opt = (sel) => `<option value="">— skip —</option>` + headers.map((hd, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(hd)}</option>`).join('');
    const m = openModal(`
      <h2>Add ${kind === 'text' ? 'text list' : 'call sheet'}</h2>
      <p class="lead">${esc(file.name)} · ${data.length.toLocaleString()} rows${sheets.length > 1 ? ` · tab \u201c${esc(sheets[sheetIdx].name)}\u201d` : ''}. Check the columns, then add it.</p>
      <div class="mgrid">
        <div class="field" style="grid-column:1/-1"><label>Week</label><input id="impLabel" value="${esc(label)}"></div>
        ${kind === 'text' ? `<div class="field" style="grid-column:1/-1"><label>Message for this week ({first} = first name)</label><textarea id="impTmpl" rows="3">${esc(prevTemplate)}</textarea></div>` : ''}
        ${sheets.length > 1 ? `<div class="field" style="grid-column:1/-1"><label>Tab</label><select id="impSheet">${sheets.map((s, i) => `<option value="${i}" ${i === sheetIdx ? 'selected' : ''}>${esc(s.name)} (${s.rows.length} rows)</option>`).join('')}</select></div>` : ''}
        ${FIELDS.map(([key, lbl]) => `<div class="field"><label>${lbl}${key === 'phone' ? ' *' : ''}</label><select data-map="${key}">${opt(map[key])}</select></div>`).join('')}
      </div>
      <div class="field"><label>Numbers already on an earlier ${kind === 'text' ? 'text list' : 'call sheet'}</label>
        <div class="radio"><label><input type="radio" name="dupe" value="merge" checked> Add them to this week (keeps their notes)</label>
          <label><input type="radio" name="dupe" value="skip"> Skip them</label></div></div>
      <div class="field" style="margin-top:12px"><label>Preview</label><div class="preview" id="impPreview"></div></div>
      <div class="note-box" id="impSummary"></div>
      <div class="mfoot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok>Add</button></div>`);

    const readMap = () => { const mm = {}; $$('[data-map]', m).forEach((s) => { if (s.value !== '') mm[s.dataset.map] = +s.value; }); return mm; };
    const refresh = () => {
      const mm = readMap();
      const recs = data.map((r) => toRecord(r, headers, mm));
      const withPhone = recs.filter((r) => r.phone);
      const seen = new Set(); let dup = 0, inFile = 0, dn = 0;
      withPhone.forEach((r) => { if (seen.has(r.phone)) inFile++; else { seen.add(r.phone); if (onDnc(r.phone)) dn++; else if (byPhone.has(kind + ':' + r.phone)) dup++; } });
      const cols = ['name', 'company', 'phone', 'city', 'sheetNotes'];
      $('#impPreview', m).innerHTML = `<table><thead><tr>${['Name', 'Company', 'Phone', 'City', 'Notes'].map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>` +
        recs.slice(0, 8).map((r) => `<tr>${cols.map((c) => `<td>${esc(c === 'phone' ? fmtPhone(r.phone) : r[c])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
      $('#impSummary', m).innerHTML = mm.phone == null ? '<b>Pick the Phone column</b> to continue.'
        : `<b>${(seen.size - dn).toLocaleString()}</b> numbers` + (dn ? ` · <b>${dn}</b> on your do-not list (left out)` : '') + (dup ? ` · <b>${dup}</b> seen before` : '') + (inFile ? ` · ${inFile} repeats in this file (combined)` : '') +
          (recs.length - withPhone.length ? ` · ${recs.length - withPhone.length} rows without a number (skipped)` : '');
      $('[data-ok]', m).disabled = mm.phone == null || !seen.size;
    };
    $$('[data-map]', m).forEach((s) => s.addEventListener('change', refresh));
    $('#impSheet', m)?.addEventListener('change', (e) => showMapping(file, sheets, +e.target.value));
    $('[data-x]', m).onclick = () => { closeModal(); nextImport(); };
    $('[data-ok]', m).onclick = () => {
      const tmpl = kind === 'text' ? $('#impTmpl', m).value : undefined;
      const wkLabel = $('#impLabel', m).value.trim() || label;
      const res = doImport(kind, file.name, wkLabel, data, headers, readMap(), $('input[name=dupe]:checked', m).value, tmpl);
      closeModal();
      ui.week[kind] = res.batchId; ui.f[kind] = 'all'; ui.q[kind] = ''; ui.limit[kind] = PAGE;
      const pg = page(kind); $('[data-q]', pg).value = ''; $$('[data-f]', pg).forEach((b) => b.classList.toggle('on', b.dataset.f === 'all'));
      ui.tab = null; switchTab(kind);
      toast(`Added ${res.added + res.merged} ${kind === 'text' ? 'texts' : 'calls'} for ${shortWeek(wkLabel)}` + (res.blocked ? ` · ${res.blocked} on your do-not list left out` : '') + (res.skipped ? ` · ${res.skipped} skipped` : ''));
      nextImport();
    };
    refresh();
  }

  function doImport(kind, fileName, label, data, headers, map, dupeMode, template) {
    const batch = { id: uid(), kind, label, fileName, importedAt: nowISO(), updatedAt: nowISO(), count: 0, dupes: 0 };
    if (kind === 'text') batch.template = template ?? DEFAULT_TEMPLATE;
    let added = 0, merged = 0, skipped = 0, blocked = 0;
    const seenHere = new Set();
    const clientPhones = new Set(db.leads.filter((l) => l.client && l.phone).map((l) => l.phone));
    let ord = db.leads.reduce((mx, l) => Math.max(mx, l.ord || 0), 0);
    for (const row of data) {
      const r = toRecord(row, headers, map);
      if (!r.phone) continue;
      if (onDnc(r.phone)) { blocked++; continue; } // on the do-not list
      if (clientPhones.has(r.phone)) { skipped++; continue; } // already a client
      const existing = byPhone.get(kind + ':' + r.phone);
      if (existing) {
        if (seenHere.has(r.phone)) { mergeFields(existing, r); continue; }
        if (dupeMode === 'skip') { skipped++; continue; }
        mergeFields(existing, r);
        existing.batches = [...(existing.batches || []), batch.id];
        existing.ord = ++ord;
        if (!existing.flagged && !CLOSED.has(existing.status)) existing.status = 'new'; // fresh week, fresh attempt
        logEvent(existing, `On ${label} again`);
        touch(existing); merged++; batch.dupes++; seenHere.add(r.phone);
        continue;
      }
      const lead = { id: uid(), ord: ++ord, list: kind, ...r, status: 'new', flagged: false, callbackAt: null, callbackNote: '', notes: '', info: '', batches: [batch.id],
        history: [{ t: nowISO(), text: `Added from ${label}` }], createdAt: nowISO(), updatedAt: nowISO() };
      db.leads.push(lead); byId.set(lead.id, lead); byPhone.set(kind + ':' + lead.phone, lead); seenHere.add(r.phone);
      added++;
    }
    batch.count = added + merged;
    db.batches.push(batch);
    db.leads.sort((a, b) => (a.ord || 0) - (b.ord || 0));
    save(true);
    return { batchId: batch.id, added, merged, skipped, blocked };
  }

  /* drag & drop a sheet onto the Calls or Texts page */
  let dragDepth = 0;
  const canDrop = () => ui.tab === 'call' || ui.tab === 'text';
  window.addEventListener('dragenter', (e) => { if (canDrop() && e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('#drop').hidden = false; e.preventDefault(); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
    if (!canDrop()) return;
    importKind = ui.tab; queueImports(Array.from(e.dataTransfer.files));
  });

  /* keyboard: j/k move, 1-4 statuses, h hot, enter open, / search */
  document.addEventListener('pointerdown', () => document.body.classList.remove('kbd'));
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === 'Escape') {
      if (!$('#modalWrap').hidden) { closeModal(); return; }
      if (ui.openId) { closeSheet(); return; }
      if (typing) document.activeElement.blur();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || !$('#modalWrap').hidden || ui.openId) return;
    document.body.classList.add('kbd');
    if (e.key === '/') { e.preventDefault(); $('[data-q]', page(ui.tab)).focus(); return; }
    const list = ui.tab === 'client' ? clientLeads() : ui.tab === 'hot' ? hotLeads() : visibleLeads(ui.tab).slice(0, ui.limit[ui.tab]);
    if (!list.length) return;
    let idx = list.findIndex((l) => l.id === ui.sel);
    const cur = idx >= 0 ? list[idx] : null;
    const move = (d) => {
      idx = Math.max(0, Math.min(list.length - 1, (idx < 0 ? (d > 0 ? -1 : 0) : idx) + d));
      ui.sel = list[idx].id; renderPage(ui.tab);
      document.querySelector(`[data-id="${CSS.escape(ui.sel)}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
    if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
    if (!cur) return;
    if (e.key === 'Enter') { openSheet(cur.id); return; }
    if (e.key === 'h' || e.key === 'f') { toggleHot(cur, document.querySelector(`[data-id="${CSS.escape(cur.id)}"] [data-hot]`)); return; }
    const kind = listOf(cur); const sk = (QUICK[kind] || [])[Number(e.key) - 1];
    if (sk) setStatus(cur, sk, document.querySelector(`[data-id="${CSS.escape(cur.id)}"] [data-st="${sk}"]`));
  });

  /* ---------- sync via a private GitHub repo ----------
     The whole list lives in one JSON file (leads.json) in a private repo of yours.
     Each device keeps a local copy and merges with the file: the newest edit to each
     lead wins, and deletions are remembered as tombstones so they don't come back. */
  const SYNC_KEY = 'lakestate-sync-gh-v1';
  const sync = { cfg: null, base: new Set(), busy: false, again: false, timer: null, state: 'off', lastAt: null, error: '' };
  (function loadSyncCfg() {
    try {
      const m = JSON.parse(localStorage.getItem(SYNC_KEY)) || {};
      sync.cfg = m.cfg && m.cfg.token ? m.cfg : null;
      sync.base = new Set(m.base || []);
      sync.lastAt = m.lastAt || null;
    } catch (e) { /* none yet */ }
  })();
  function saveSyncMeta() {
    try { localStorage.setItem(SYNC_KEY, JSON.stringify({ cfg: sync.cfg, base: [...sync.base], lastAt: sync.lastAt })); } catch (e) { /* ignore */ }
  }

  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => k !== '_hay' && v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64.replace(/\s/g, '')); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async function gh(path, opts = {}) {
    const { owner, repo, token } = sync.cfg;
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`, {
      ...opts, cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
    return res;
  }
  function ghError(res, body) {
    if (res.status === 401) return 'GitHub rejected the token. Check it hasn\u2019t expired.';
    if (res.status === 403) return (body && /rate limit/i.test(body.message || '')) ? 'GitHub rate limit hit — will retry shortly.' : 'The token can\u2019t write to that repo. Give it Contents: Read and write.';
    if (res.status === 404) return 'Repo not found, or the token doesn\u2019t have access to it.';
    return `GitHub error ${res.status}${body && body.message ? ': ' + body.message : ''}`;
  }

  async function fetchRemote() {
    const path = `/contents/${encodeURIComponent(sync.cfg.path || 'leads.json')}`;
    const res = await gh(path);
    if (res.status === 404) {
      // Either the file doesn't exist yet (fine) or the repo is wrong.
      const r2 = await gh('');
      if (!r2.ok) throw new Error(ghError(r2, await r2.json().catch(() => null)));
      return { sha: null, data: null };
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(ghError(res, body));
    let text;
    if (body.content && body.encoding === 'base64') text = b64decode(body.content);
    else {
      const raw = await gh(path, { headers: { Accept: 'application/vnd.github.raw' } });
      if (!raw.ok) throw new Error(ghError(raw, null));
      text = await raw.text();
    }
    let data = null;
    try { data = JSON.parse(text); } catch (e) { throw new Error('leads.json in the repo isn\u2019t valid JSON.'); }
    return { sha: body.sha, data };
  }

  const stamp = (x) => x.updatedAt || x.importedAt || x.createdAt || '';
  function mergeAll(remote) {
    const r = remote || { leads: [], batches: [], tombstones: {} };
    const tomb = { ...(r.tombstones || {}) };
    const now = nowISO();
    const localIds = new Set([...db.leads.map((l) => l.id), ...db.batches.map((b) => b.id)]);
    for (const id of sync.base) if (!localIds.has(id) && !tomb[id]) tomb[id] = now; // deleted on this device
    const pick = (localArr, remoteArr) => {
      const out = new Map();
      for (const x of remoteArr || []) out.set(x.id, x);
      for (const x of localArr) { const o = out.get(x.id); if (!o || stamp(x) >= stamp(o)) out.set(x.id, x); }
      for (const [id, x] of out) if (tomb[id] && tomb[id] >= stamp(x)) out.delete(id);
      return [...out.values()];
    };
    let leads = pick(db.leads, r.leads);
    const batches = pick(db.batches, r.batches);
    // Same number imported on two devices before syncing: keep one lead.
    const byPh = new Map();
    for (const l of leads) {
      if (!l.phone || listOf(l) === 'manual') continue;
      const key = listOf(l) + ':' + l.phone;
      const o = byPh.get(key);
      if (!o) { byPh.set(key, l); continue; }
      const [keep, drop] = stamp(l) > stamp(o) ? [l, o] : [o, l];
      keep.batches = [...new Set([...(drop.batches || []), ...(keep.batches || [])])];
      if (drop.client && !keep.client) { keep.client = true; keep.clientSince = drop.clientSince; }
      tomb[drop.id] = now; byPh.set(key, keep);
    }
    leads = leads.filter((l) => !tomb[l.id] || tomb[l.id] < stamp(l));
    // Forget tombstones after 120 days.
    const cutoff = new Date(Date.now() - 120 * 86400000).toISOString();
    for (const id of Object.keys(tomb)) if (tomb[id] < cutoff) delete tomb[id];
    leads.sort((a, b) => (a.ord || 0) - (b.ord || 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
    batches.sort((a, b) => (a.importedAt || '').localeCompare(b.importedAt || ''));
    const dnc = { ...(r.dnc || {}) };
    for (const [p, e] of Object.entries(db.dnc || {})) { const o = dnc[p]; if (!o || e[0] >= o[0]) dnc[p] = e; }
    return { version: 1, leads, batches, tombstones: tomb, dnc };
  }

  function syncSchedule(delay = 2500) {
    if (!sync.cfg) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(syncNow, delay);
    if (sync.state === 'synced') setSyncState('pending');
  }

  async function syncNow() {
    if (!sync.cfg) return;
    if (sync.busy) { sync.again = true; return; }
    if (!navigator.onLine) { setSyncState('offline'); return; }
    sync.busy = true; sync.again = false; clearTimeout(sync.timer);
    setSyncState('syncing');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await fetchRemote();
        const merged = mergeAll(remote.data);
        const before = stable({ l: db.leads, b: db.batches });
        const dncBefore = dncCount();
        db.leads = merged.leads; db.batches = merged.batches; db.tombstones = merged.tombstones; db.dnc = merged.dnc;
        if (dncCount() !== dncBefore) sweepDnc();
        reindex();
        if (stable({ l: db.leads, b: db.batches }) !== before || dncCount() !== dncBefore) renderAll();
        const remoteSame = remote.data && stable({ l: remote.data.leads, b: remote.data.batches, t: remote.data.tombstones || {}, d: remote.data.dnc || {} }) === stable({ l: merged.leads, b: merged.batches, t: merged.tombstones, d: merged.dnc });
        if (!remoteSame) {
          const payload = JSON.stringify({ ...merged, savedAt: nowISO() }, (k, v) => (k === '_hay' ? undefined : v));
          const res = await gh(`/contents/${encodeURIComponent(sync.cfg.path || 'leads.json')}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: `Sync ${new Date().toLocaleString()}`, content: b64encode(payload), ...(remote.sha ? { sha: remote.sha } : {}) }),
          });
          if (res.status === 409 || res.status === 422) { await new Promise((r) => setTimeout(r, 400 + Math.random() * 800)); continue; } // someone else saved first
          if (!res.ok) throw new Error(ghError(res, await res.json().catch(() => null)));
        }
        sync.base = new Set([...merged.leads.map((l) => l.id), ...merged.batches.map((b) => b.id)]);
        sync.lastAt = nowISO(); sync.error = '';
        saveSyncMeta();
        try { localStorage.setItem(STORE_KEY, JSON.stringify(db, (k, v) => (k === '_hay' ? undefined : v))); } catch (e) { /* cache */ }
        setSyncState('synced');
        return;
      }
      throw new Error('Another device kept saving at the same moment — will retry.');
    } catch (e) {
      console.warn(e);
      sync.error = e.message || String(e);
      setSyncState(navigator.onLine ? 'error' : 'offline');
      clearTimeout(sync.timer); sync.timer = setTimeout(syncNow, 30000);
    } finally {
      sync.busy = false;
      if (sync.again) syncSchedule(500);
    }
  }

  function setSyncState(st) {
    sync.state = st;
    const m = $('#syncStatus'); if (m) m.textContent = syncStatusText();
    if (st === 'error' && sync.error && sync.error !== sync.shownError) { sync.shownError = sync.error; toast('Sync problem — tap the logo to fix it'); }
    if (st === 'synced') sync.shownError = '';
  }
  function syncStatusText() {
    if (!sync.cfg) return 'Not set up on this device.';
    if (sync.state === 'error') return 'Problem: ' + sync.error;
    if (sync.state === 'offline') return 'Offline — changes are saved on this device and will sync when you\u2019re back online.';
    if (sync.state === 'syncing') return 'Syncing now…';
    return `Connected to ${sync.cfg.owner}/${sync.cfg.repo}` + (sync.lastAt ? ` · last synced ${fmtWhen(sync.lastAt)}` : '');
  }

  function showSyncSetup() {
    const c = sync.cfg || { owner: '', repo: 'lakestate-leads-data', token: '' };
    const m = openModal(`
      <h2>Phone ↔ computer sync</h2>
      <p class="lead" id="syncStatus">${esc(syncStatusText())}</p>
      ${sync.cfg ? '' : `<ol class="steps">
        <li>On GitHub, create a <b>private</b> repo named <b>lakestate-leads-data</b> (<a href="https://github.com/new" target="_blank" rel="noopener">github.com/new</a>).</li>
        <li>Create a token at <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Settings → Fine-grained tokens</a>: Repository access → <i>Only select repositories</i> → that repo. Permissions → <b>Contents: Read and write</b>. Pick a long expiration.</li>
        <li>Paste it below. Do the same on your phone and computer (same repo, same or separate tokens).</li>
      </ol>`}
      <div class="mgrid">
        <div class="field"><label>GitHub username</label><input id="sOwner" value="${esc(c.owner)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field"><label>Private repo</label><input id="sRepo" value="${esc(c.repo)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field" style="grid-column:1/-1"><label>Token</label><input id="sToken" type="password" value="${esc(c.token)}" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      </div>
      <p class="fine">Your leads are stored in <code>leads.json</code> in that private repo, which only you can see. The token stays on this device.</p>
      <div class="mfoot">
        ${sync.cfg ? '<button class="btn danger" type="button" data-off>Disconnect this device</button>' : ''}
        <button class="btn" type="button" data-x>Close</button>
        <button class="btn primary" type="button" data-ok>${sync.cfg ? 'Save & sync now' : 'Connect'}</button>
      </div>`);
    $('[data-x]', m).onclick = closeModal;
    $('[data-off]', m)?.addEventListener('click', () => {
      sync.cfg = null; sync.base = new Set(); sync.lastAt = null; saveSyncMeta(); setSyncState('off'); closeModal();
      toast('Sync turned off on this device. Your leads are still here.');
    });
    $('[data-ok]', m).onclick = async () => {
      const owner = $('#sOwner', m).value.trim().replace(/^@/, '');
      const repo = $('#sRepo', m).value.trim().replace(/^.*\//, '');
      const token = $('#sToken', m).value.trim();
      if (!owner || !repo || !token) { $('#syncStatus', m).textContent = 'Fill in all three fields.'; return; }
      const fresh = !sync.cfg || sync.cfg.owner !== owner || sync.cfg.repo !== repo;
      sync.cfg = { owner, repo, token, path: 'leads.json' };
      if (fresh) sync.base = new Set(); // new destination: merge everything, delete nothing
      saveSyncMeta();
      $('[data-ok]', m).disabled = true;
      await syncNow();
      $('[data-ok]', m).disabled = false;
      if (sync.state === 'synced') { closeModal(); toast(`Synced — ${db.leads.length} leads in your account`); }
      else $('#syncStatus', m).textContent = syncStatusText();
    };
  }

  // Sync when the app opens, comes back to the foreground, reconnects, and every minute while open.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSchedule(300); else if (sync.cfg && sync.timer) syncNow(); });
  window.addEventListener('online', () => syncSchedule(300));
  window.addEventListener('offline', () => sync.cfg && setSyncState('offline'));
  setInterval(() => { if (document.visibilityState === 'visible' && !sync.busy) syncNow(); }, 60000);
  setSyncState(sync.cfg ? 'pending' : 'off');
  if (sync.cfg) syncSchedule(200);

  /* ---------- install as an app ---------- */
  let installEvt = null;
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
  window.addEventListener('appinstalled', () => { installEvt = null; toast('Installed — find Lakestate Leads on your home screen'); });
  function showInstall() {
    if (standalone()) { toast('You\u2019re already using the installed app.'); return; }
    if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; }); return; }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const m = openModal(`<h2>Install the app</h2>
      ${ios ? `<ol class="steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
        : `<ol class="steps"><li><b>Android (Chrome):</b> tap the ⋮ menu → <b>Install app</b> (or <i>Add to Home screen</i>).</li>
           <li><b>Computer (Chrome or Edge):</b> click the install icon at the right end of the address bar, or ⋮ → <b>Install Lakestate Leads</b>.</li>
           <li><b>Mac Safari:</b> File → <b>Add to Dock</b>.</li></ol>`}
      <p class="fine">It opens full-screen with its own icon and works offline. Set up sync on each device to share the same list.</p>
      <div class="mfoot"><button class="btn primary" type="button" data-x>Got it</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
  }

  /* ---------- sky ---------- */
  (function makeStars() {
    const box = $('#stars'); if (!box) return;
    let html = '';
    const n = window.innerWidth < 600 ? 45 : 90;
    for (let i = 0; i < n; i++) {
      const big = Math.random() < 0.12;
      html += `<i class="${big ? 'big' : ''}" style="left:${(Math.random() * 100).toFixed(2)}%;top:${(Math.pow(Math.random(), 1.4) * 100).toFixed(2)}%;--d:${(2.5 + Math.random() * 4).toFixed(1)}s;--dl:${(-Math.random() * 6).toFixed(1)}s"></i>`;
    }
    box.innerHTML = html;
  })();

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));

  // Keep due counts fresh, and follow edits made in another tab.
  setInterval(() => { renderCounts(); if (ui.tab === 'hot' && !ui.openId) renderHot(); }, 60000);
  window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { db = load(); reindex(); renderAll(); } });

  renderAll();
})();
