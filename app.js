/* Lakestate Leads — weekly call sheets + callback flags.
   All data lives in this browser (localStorage). Use Backup/Restore to move it. */
(function () {
  'use strict';

  const STORE_KEY = 'lakestate-leads-v1';
  const PAGE = 200;

  const STATUSES = {
    new:      { label: 'New',            short: 'New' },
    noanswer: { label: 'No answer',      short: 'No ans' },
    vm:       { label: 'Left voicemail', short: 'VM' },
    good:     { label: 'Good call',      short: 'Good' },
    notint:   { label: 'Not interested', short: 'Not int' },
    bad:      { label: 'Bad number',     short: 'Bad #' },
    dnc:      { label: 'Do not call',    short: 'DNC' },
  };
  const QUICK = ['noanswer', 'vm', 'notint', 'good'];
  const CLOSED = new Set(['notint', 'bad', 'dnc']);

  /* ---------- state ---------- */
  let db = load();
  const ui = { tab: 'sheet', q: '', week: '', status: '', flagOnly: false, limit: PAGE, sel: null, openId: null };

  function blank() { return { version: 1, leads: [], batches: [], tombstones: {} }; }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return blank();
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.leads)) return blank();
      d.batches = d.batches || [];
      d.leads.forEach((l, i) => { if (l.ord == null) l.ord = i; });
      return d;
    } catch (e) { console.error(e); return blank(); }
  }
  let saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(db, (k, v) => (k === '_hay' ? undefined : v))); }
      catch (e) {
        console.error(e);
        toast('Could not save — browser storage is full. Download a backup and delete old imports.');
      }
    };
    if (now) run(); else saveTimer = setTimeout(run, 250);
    syncSchedule();
  }
  window.addEventListener('beforeunload', () => save(true));

  const byId = new Map();
  const byPhone = new Map();
  function reindex() {
    byId.clear(); byPhone.clear();
    for (const l of db.leads) { byId.set(l.id, l); if (l.phone) byPhone.set(l.phone, l); }
  }
  reindex();

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowISO = () => new Date().toISOString();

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
  const telHref = (d) => 'tel:' + (d.length === 10 ? '+1' + d : d);

  function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function mondayOf(d = new Date()) { const x = startOfDay(d); const dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return x; }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function weekLabel(d) { const m = mondayOf(d); return `Week of ${MON[m.getMonth()]} ${m.getDate()}, ${m.getFullYear()}`; }
  function fmtTime(d) { let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return m ? `${h}:${String(m).padStart(2, '0')}${ap}` : `${h}${ap}`; }
  function fmtWhen(iso, withTime = true) {
    if (!iso) return '';
    const d = new Date(iso); const t0 = startOfDay(); const dd = startOfDay(d);
    const diff = Math.round((dd - t0) / 86400000);
    let day;
    if (diff === 0) day = 'Today';
    else if (diff === 1) day = 'Tomorrow';
    else if (diff === -1) day = 'Yesterday';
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
  function fromLocalInput(v) { return v ? new Date(v).toISOString() : null; }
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
  function cbBucket(l) {
    if (!l.callbackAt) return 'nodate';
    const t = new Date(l.callbackAt); const now = new Date(); const t0 = startOfDay(); const t1 = new Date(t0); t1.setDate(t1.getDate() + 1);
    if (t < now) return 'overdue';
    if (t < t1) return 'today';
    return 'upcoming';
  }

  let toastTimer;
  function toast(msg, action) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : '');
    t.hidden = false;
    if (action) $('button', t).onclick = () => { t.hidden = true; action.fn(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3500);
  }

  /* ---------- lead mutations ---------- */
  function touch(l) { l.updatedAt = nowISO(); }
  function logEvent(l, text) { (l.history = l.history || []).unshift({ t: nowISO(), text }); if (l.history.length > 60) l.history.length = 60; }

  function setStatus(l, status) {
    const prev = l.status;
    if (prev === status) return;
    l.status = status;
    if (status !== 'new') l.lastCalledAt = nowISO();
    logEvent(l, `Marked ${STATUSES[status].label}`);
    if (status === 'good' && !l.flagged) { flag(l, preset('tom').toISOString(), true); }
    if (CLOSED.has(status) && l.flagged) { l.flagged = false; logEvent(l, 'Callback cleared'); }
    touch(l); save(); render();
  }
  function flag(l, whenISO, silent) {
    l.flagged = true;
    l.callbackAt = whenISO || l.callbackAt || null;
    logEvent(l, 'Flagged for callback' + (l.callbackAt ? ` — ${fmtWhen(l.callbackAt)}` : ''));
    touch(l);
    if (!silent) { save(); render(); }
  }
  function unflag(l, reason) {
    l.flagged = false;
    logEvent(l, reason || 'Callback cleared');
    touch(l); save(); render();
  }
  function toggleFlag(l) {
    if (l.flagged) {
      const snap = { flagged: true, callbackAt: l.callbackAt };
      unflag(l, 'Flag removed');
      toast('Flag removed', { label: 'Undo', fn: () => { Object.assign(l, snap); l.history.shift(); save(); render(); } });
    } else {
      flag(l, preset('tom').toISOString());
      toast(`Flagged ${l.name || fmtPhone(l.phone)} — callback tomorrow 10am`, { label: 'Change time', fn: () => openDrawer(l.id, true) });
    }
  }

  /* ---------- filtering ---------- */
  function matches(l, q) {
    if (!q) return true;
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3 && l.phone && l.phone.includes(digits)) return true;
    const hay = (l._hay ||= [l.name, l.company, l.email, l.address, l.city, l.state, l.notes, l.sheetNotes, l.callbackNote,
      ...Object.values(l.extra || {})].join(' ').toLowerCase());
    return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  }
  function sheetLeads() {
    const q = ui.q.trim();
    return db.leads.filter((l) => {
      if (ui.week && !(l.batches || []).includes(ui.week)) return false;
      if (ui.status === 'todo') { if (l.status !== 'new') return false; }
      else if (ui.status && l.status !== ui.status) return false;
      if (ui.flagOnly && !l.flagged) return false;
      return matches(l, q);
    });
  }
  function callbackLeads() {
    return db.leads.filter((l) => l.flagged).sort((a, b) => {
      if (!a.callbackAt && !b.callbackAt) return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      if (!a.callbackAt) return 1; if (!b.callbackAt) return -1;
      return a.callbackAt.localeCompare(b.callbackAt);
    });
  }

  /* ---------- rendering ---------- */
  function render() {
    renderStats();
    renderCounts();
    if (ui.tab === 'sheet') renderSheet();
    if (ui.tab === 'callbacks') renderCallbacks();
    if (ui.tab === 'imports') renderImports();
    if (ui.openId) renderDrawer();
  }

  function renderCounts() {
    $('#cntSheet').textContent = db.leads.length.toLocaleString();
    const cbs = db.leads.filter((l) => l.flagged);
    const due = cbs.filter((l) => { const b = cbBucket(l); return b === 'overdue' || b === 'today'; }).length;
    const c = $('#cntCb'); c.textContent = due ? `${due} due` : cbs.length; c.classList.toggle('due', due > 0);
    $('#cntImp').textContent = db.batches.length;
    document.title = due ? `(${due}) Lakestate Leads` : 'Lakestate Leads';
  }

  function renderStats() {
    const total = db.leads.length;
    const t0 = startOfDay().toISOString();
    const today = db.leads.filter((l) => l.lastCalledAt && l.lastCalledAt >= t0).length;
    const goodToday = db.leads.filter((l) => (l.history || []).some((h) => h.t >= t0 && h.text === 'Marked Good call')).length;
    const latest = db.batches[db.batches.length - 1];
    let weekStat = '';
    if (latest) {
      const inWeek = db.leads.filter((l) => (l.batches || []).includes(latest.id));
      const done = inWeek.filter((l) => l.status !== 'new').length;
      const pct = inWeek.length ? Math.round((done / inWeek.length) * 100) : 0;
      weekStat = `<div class="stat"><div class="k">This sheet</div><div class="v">${pct}%</div>
        <div class="s">${done} of ${inWeek.length} worked · ${esc(latest.label)}</div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
    }
    const cbs = db.leads.filter((l) => l.flagged);
    const overdue = cbs.filter((l) => cbBucket(l) === 'overdue').length;
    const dueToday = cbs.filter((l) => cbBucket(l) === 'today').length;
    $('#stats').innerHTML = `
      ${weekStat}
      <div class="stat"><div class="k">Calls today</div><div class="v">${today}</div><div class="s">${total.toLocaleString()} leads total</div></div>
      <div class="stat good"><div class="k">Good calls today</div><div class="v">${goodToday}</div><div class="s">${db.leads.filter((l) => l.status === 'good').length} good all-time</div></div>
      <div class="stat hot"><div class="k">Callbacks due today</div><div class="v">${dueToday}</div><div class="s">${cbs.length} flagged total</div></div>
      <div class="stat ${overdue ? 'alert' : ''}"><div class="k">Overdue</div><div class="v">${overdue}</div><div class="s">${overdue ? 'Call these first' : 'All caught up'}</div></div>`;
    $('#subline').textContent = latest ? `Latest: ${latest.label}` : 'Weekly call sheets & callbacks';
  }

  function weekOptions() {
    const sel = $('#fWeek');
    const opts = ['<option value="">All weeks</option>']
      .concat(db.batches.slice().reverse().map((b) => `<option value="${esc(b.id)}">${esc(b.label)}</option>`));
    sel.innerHTML = opts.join('');
    if (ui.week && !db.batches.some((b) => b.id === ui.week)) ui.week = '';
    sel.value = ui.week;
  }

  function rowHTML(l, i, opts = {}) {
    const st = l.status || 'new';
    const quick = QUICK.map((s) => `<button type="button" class="q ${s} ${st === s ? 'on' : ''}" data-st="${s}" title="${STATUSES[s].label}">${s === 'good' ? '✓ ' : ''}${STATUSES[s].short}</button>`).join('');
    const sub = [l.company && l.name ? l.company : '', [l.city, l.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    const meta = [];
    if (st !== 'new' && !QUICK.includes(st)) meta.push(`<span class="chip ${st}">${STATUSES[st].label}</span>`);
    if (l.flagged) {
      const b = cbBucket(l);
      meta.push(`<span class="chip ${b === 'overdue' ? 'overdue' : b === 'today' ? 'today' : 'flag'}">⚑ ${l.callbackAt ? esc(fmtWhen(l.callbackAt)) : 'Call back'}</span>`);
    }
    if (opts.showWeek) { const b = db.batches.find((x) => x.id === l.batches?.[l.batches.length - 1]); if (b) meta.push(`<span class="chip">${esc(b.label.replace('Week of ', ''))}</span>`); }
    const note = l.callbackNote || l.notes || l.sheetNotes;
    if (note) meta.push(`<span class="note">${esc(note)}</span>`);
    return `<div class="row ${l.flagged ? 'flagged' : ''} ${CLOSED.has(st) ? 'done' : ''} ${ui.sel === l.id ? 'sel' : ''}" data-id="${esc(l.id)}">
      <div class="idx">${i + 1}</div>
      <div class="who"><b>${esc(l.name || l.company || 'Unknown')}</b><span>${esc(sub || (l.email || ''))}</span></div>
      <div>${l.phone ? `<a class="phone" href="${telHref(l.phone)}" data-call="1"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2"/></svg>${esc(fmtPhone(l.phone))}</a>` : '<span class="chip">No phone</span>'}</div>
      <div class="meta">${meta.join('')}</div>
      <div class="quick">${quick}<button type="button" class="flagbtn ${l.flagged ? 'on' : ''}" data-flag="1" title="${l.flagged ? 'Remove callback flag' : 'Flag to call back'} (F)"><svg viewBox="0 0 24 24"><path d="M5 21V4m0 0h11l-2 4 2 4H5"/></svg></button></div>
    </div>`;
  }

  function emptyState(title, body, withBtn) {
    return `<div class="empty"><svg viewBox="0 0 24 24"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 17v3h16v-3"/></svg>
      <h3>${title}</h3><p>${body}</p>${withBtn ? '<button class="btn primary" type="button" data-act="import">Import call sheet</button>' : ''}</div>`;
  }

  let currentList = [];
  function renderSheet() {
    weekOptions();
    const list = $('#sheetList');
    if (!db.leads.length) {
      currentList = [];
      list.innerHTML = emptyState('Import your first call sheet',
        'Drop a CSV or Excel file anywhere on this page (or tap Import). Columns like name, phone, company and notes are matched automatically. Each import becomes its own week.', true);
      return;
    }
    const leads = sheetLeads();
    currentList = leads;
    if (!leads.length) { list.innerHTML = emptyState('No leads match', 'Try clearing the search or filters.'); return; }
    const shown = leads.slice(0, ui.limit);
    list.innerHTML = shown.map((l, i) => rowHTML(l, i, { showWeek: !ui.week })).join('') +
      (leads.length > shown.length ? `<div class="more"><button class="btn" type="button" data-act="more">Show more (${(leads.length - shown.length).toLocaleString()} left)</button></div>` : '');
  }

  function renderCallbacks() {
    const list = $('#cbList');
    const leads = callbackLeads();
    currentList = leads;
    if (!leads.length) {
      list.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M5 21V4m0 0h11l-2 4 2 4H5"/></svg><h3>No callbacks yet</h3>
        <p>When a call goes well, hit <b>✓ Good</b> or the flag button on any lead. It lands here with a callback time so it doesn't slip through the cracks.</p></div>`;
      return;
    }
    const groups = { overdue: [], today: [], upcoming: [], nodate: [] };
    leads.forEach((l) => groups[cbBucket(l)].push(l));
    const names = { overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', nodate: 'No time set' };
    let html = ''; let i = 0;
    for (const k of Object.keys(groups)) {
      if (!groups[k].length) continue;
      html += `<div class="group-h ${k}">${names[k]} · ${groups[k].length}<span class="line"></span></div>`;
      html += groups[k].map((l) => rowHTML(l, i++, { showWeek: true })).join('');
    }
    list.innerHTML = html;
  }

  function renderImports() {
    const list = $('#impList');
    currentList = [];
    if (!db.batches.length) { list.innerHTML = emptyState('No imports yet', 'Each weekly call sheet you import shows up here.', true); return; }
    list.innerHTML = db.batches.slice().reverse().map((b) => {
      const leads = db.leads.filter((l) => (l.batches || []).includes(b.id));
      const worked = leads.filter((l) => l.status !== 'new').length;
      const good = leads.filter((l) => l.status === 'good').length;
      const flagged = leads.filter((l) => l.flagged).length;
      return `<div class="imp" data-batch="${esc(b.id)}">
        <div><b>${esc(b.label)}</b>
          <div class="s">${esc(b.fileName || '')} · imported ${esc(fmtStamp(b.importedAt))}</div>
          <div class="s">${leads.length} leads · ${worked} worked · ${good} good · ${flagged} flagged${b.dupes ? ` · ${b.dupes} repeat numbers` : ''}</div></div>
        <div class="acts">
          <button class="btn sm" type="button" data-act="open-batch">Work this sheet</button>
          <button class="btn sm" type="button" data-act="rename-batch">Rename</button>
          <button class="btn sm danger" type="button" data-act="delete-batch">Delete</button>
        </div></div>`;
    }).join('');
  }

  /* ---------- drawer ---------- */
  function openDrawer(id, focusCb) {
    ui.openId = id; ui.sel = id;
    renderDrawer();
    $('#drawer').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false');
    $('#scrim').hidden = false;
    if (focusCb) setTimeout(() => { const el = $('#cbWhen'); if (el) el.focus(); }, 220);
  }
  function closeDrawer() {
    ui.openId = null;
    $('#drawer').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true');
    $('#scrim').hidden = true;
    render();
  }
  function renderDrawer() {
    const l = byId.get(ui.openId);
    if (!l) { closeDrawer(); return; }
    const body = $('#drawerBody');
    // Don't clobber text the user is typing.
    const active = document.activeElement;
    if (active && body.contains(active) && (active.tagName === 'TEXTAREA' || active.type === 'text')) return;
    const st = l.status || 'new';
    const statusBtns = Object.keys(STATUSES).filter((s) => s !== 'new')
      .map((s) => `<button type="button" class="q ${s} ${st === s ? 'on' : ''}" data-st="${s}">${STATUSES[s].label}</button>`).join('');
    const kv = [['Company', l.company], ['Email', l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : ''], ['Address', esc([l.address, l.city, l.state, l.zip].filter(Boolean).join(', '))]]
      .concat(Object.entries(l.extra || {}).map(([k, v]) => [esc(k), esc(v)]))
      .filter(([, v]) => v)
      .map(([k, v]) => `<dt>${k === 'Company' ? 'Company' : k}</dt><dd>${k === 'Company' ? esc(v) : v}</dd>`).join('');
    const weeks = (l.batches || []).map((id) => db.batches.find((b) => b.id === id)).filter(Boolean).map((b) => `<span class="chip">${esc(b.label)}</span>`).join(' ');
    body.innerHTML = `
      <div class="d-head"><div><h2>${esc(l.name || l.company || 'Unknown')}</h2>${l.name && l.company ? `<div class="co">${esc(l.company)}</div>` : ''}</div>
        <button class="btn ghost icon" type="button" data-act="close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      ${l.phone ? `<a class="bigphone" href="${telHref(l.phone)}" data-call="1"><svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2"/></svg>${esc(fmtPhone(l.phone))}</a>` : ''}
      <div class="d-sec"><h4>How did the call go?</h4><div class="status-grid">${statusBtns}</div></div>

      <div class="d-sec"><h4>Callback</h4>
        <div class="cbbox ${l.flagged ? '' : 'off'}">
          ${l.flagged ? `
            <div class="cbrow"><input type="datetime-local" id="cbWhen" value="${toLocalInput(l.callbackAt)}">
              <button class="btn sm" type="button" data-act="cb-done">✓ Called back</button>
              <button class="btn sm ghost" type="button" data-act="cb-clear">Unflag</button></div>
            <div class="presets">
              <button class="q" type="button" data-preset="1h">In 1 hour</button>
              <button class="q" type="button" data-preset="pm">3pm</button>
              <button class="q" type="button" data-preset="tom">Tomorrow 10am</button>
              <button class="q" type="button" data-preset="mon">Next Monday</button>
              <button class="q" type="button" data-preset="wk">In 1 week</button>
              <button class="q" type="button" data-preset="2wk">In 2 weeks</button>
            </div>
            <div style="margin-top:10px"><textarea id="cbNote" rows="2" placeholder="What to bring up on the callback…">${esc(l.callbackNote || '')}</textarea></div>`
          : `<div class="cbrow"><span style="color:var(--muted);font-size:14px;flex:1">Not flagged.</span>
              <button class="btn sm flag-on" type="button" data-act="cb-flag">⚑ Flag to call back</button></div>`}
        </div></div>

      <div class="d-sec"><h4>Notes</h4><textarea id="leadNotes" rows="4" placeholder="Call notes…">${esc(l.notes || '')}</textarea>
        ${l.sheetNotes ? `<div class="note-box"><b>From call sheet:</b> ${esc(l.sheetNotes)}</div>` : ''}</div>

      ${kv ? `<div class="d-sec"><h4>Details</h4><dl class="kv">${kv}</dl></div>` : ''}
      ${weeks ? `<div class="d-sec"><h4>On call sheets</h4>${weeks}</div>` : ''}

      <div class="d-sec"><h4>History</h4>
        ${(l.history || []).length ? `<ul class="hist">${l.history.slice(0, 40).map((h) => `<li><time>${esc(fmtStamp(h.t))}</time><span>${esc(h.text)}</span></li>`).join('')}</ul>` : '<div style="color:var(--muted);font-size:14px">Nothing yet.</div>'}</div>

      <div class="d-foot"><button class="btn sm danger" type="button" data-act="delete-lead">Delete lead</button>
        <button class="btn sm" type="button" data-act="close">Done</button></div>`;
  }

  $('#drawer').addEventListener('click', (e) => {
    const l = byId.get(ui.openId); if (!l) return;
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.call) { markDialed(l); return; }
    if (t.dataset.st) { setStatus(l, t.dataset.st); if (t.dataset.st === 'good') toast('Good call — flagged for callback tomorrow 10am. Adjust below.'); return; }
    if (t.dataset.preset) { l.callbackAt = preset(t.dataset.preset).toISOString(); logEvent(l, `Callback set — ${fmtWhen(l.callbackAt)}`); touch(l); save(); render(); return; }
    const act = t.dataset.act;
    if (act === 'close') closeDrawer();
    else if (act === 'cb-flag') { flag(l, preset('tom').toISOString()); setTimeout(() => $('#cbWhen')?.focus(), 30); }
    else if (act === 'cb-clear') unflag(l, 'Flag removed');
    else if (act === 'cb-done') { unflag(l, 'Called back'); l.lastCalledAt = nowISO(); save(); toast('Nice — callback done.'); render(); }
    else if (act === 'delete-lead') confirmBox('Delete this lead?', `${esc(l.name || fmtPhone(l.phone))} will be removed for good.`, 'Delete', () => {
      db.leads = db.leads.filter((x) => x !== l); reindex(); save(); closeDrawer(); toast('Lead deleted');
    });
  });
  $('#drawer').addEventListener('change', (e) => {
    const l = byId.get(ui.openId); if (!l) return;
    if (e.target.id === 'cbWhen') { l.callbackAt = fromLocalInput(e.target.value); logEvent(l, l.callbackAt ? `Callback set — ${fmtWhen(l.callbackAt)}` : 'Callback time cleared'); touch(l); save(); renderCounts(); renderStats(); }
  });
  $('#drawer').addEventListener('input', (e) => {
    const l = byId.get(ui.openId); if (!l) return;
    if (e.target.id === 'leadNotes') { l.notes = e.target.value; l._hay = null; touch(l); save(); }
    if (e.target.id === 'cbNote') { l.callbackNote = e.target.value; l._hay = null; touch(l); save(); }
  });
  $('#drawer').addEventListener('focusout', (e) => {
    if (e.target.tagName === 'TEXTAREA') setTimeout(() => { if (!$('#drawer').contains(document.activeElement)) renderLists(); }, 0);
  });
  $('#scrim').addEventListener('click', closeDrawer);

  function renderLists() {
    if (ui.tab === 'sheet') renderSheet();
    if (ui.tab === 'callbacks') renderCallbacks();
  }

  function markDialed(l) {
    l.lastDialedAt = nowISO();
    logEvent(l, 'Dialed');
    touch(l); save();
  }

  /* ---------- list interactions ---------- */
  function onListClick(e) {
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'more') { ui.limit += PAGE; renderSheet(); return; }
    if (act && act.dataset.act === 'import') { $('#fileInput').click(); return; }
    const row = e.target.closest('.row'); if (!row) return;
    const l = byId.get(row.dataset.id); if (!l) return;
    ui.sel = l.id;
    if (e.target.closest('[data-call]')) { markDialed(l); return; }
    const st = e.target.closest('[data-st]');
    if (st) {
      const s = st.dataset.st;
      if (l.status === s) { setStatus(l, 'new'); return; }
      const wasFlagged = l.flagged;
      setStatus(l, s);
      if (s === 'good' && !wasFlagged) toast(`Good call! ${l.name || fmtPhone(l.phone)} flagged for callback tomorrow 10am`, { label: 'Set time', fn: () => openDrawer(l.id, true) });
      return;
    }
    if (e.target.closest('[data-flag]')) { toggleFlag(l); return; }
    openDrawer(l.id);
  }
  $('#sheetList').addEventListener('click', onListClick);
  $('#cbList').addEventListener('click', onListClick);

  $('#impList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    if (btn.dataset.act === 'import') { $('#fileInput').click(); return; }
    const id = btn.closest('[data-batch]')?.dataset.batch;
    const b = db.batches.find((x) => x.id === id); if (!b) return;
    if (btn.dataset.act === 'open-batch') { ui.week = b.id; ui.status = ''; ui.q = ''; $('#q').value = ''; $('#fStatus').value = ''; switchTab('sheet'); }
    if (btn.dataset.act === 'rename-batch') promptBox('Rename import', b.label, (v) => { if (v.trim()) { b.label = v.trim(); b.updatedAt = nowISO(); save(); render(); } });
    if (btn.dataset.act === 'delete-batch') {
      const only = db.leads.filter((l) => (l.batches || []).length === 1 && l.batches[0] === b.id);
      const keepers = only.filter((l) => l.flagged || l.status !== 'new' || l.notes).length;
      confirmBox(`Delete “${esc(b.label)}”?`,
        `Removes ${only.length} leads that only appear on this sheet.` + (keepers ? `<br><br><b>${keepers} of them have notes, a status or a callback flag</b> — those will be kept.` : ''),
        'Delete import', () => {
          const drop = new Set(only.filter((l) => !(l.flagged || l.status !== 'new' || l.notes)).map((l) => l.id));
          db.leads = db.leads.filter((l) => !drop.has(l.id));
          db.leads.forEach((l) => { if (l.batches) l.batches = l.batches.filter((x) => x !== b.id); });
          db.batches = db.batches.filter((x) => x !== b);
          if (ui.week === b.id) ui.week = '';
          reindex(); save(); render(); toast(`Deleted ${drop.size} leads`);
        });
    }
  });

  /* ---------- filters / tabs ---------- */
  $('#q').addEventListener('input', (e) => { ui.q = e.target.value; ui.limit = PAGE; renderSheet(); });
  $('#fWeek').addEventListener('change', (e) => { ui.week = e.target.value; ui.limit = PAGE; renderSheet(); });
  $('#fStatus').addEventListener('change', (e) => { ui.status = e.target.value; ui.limit = PAGE; renderSheet(); });
  $('#fFlag').addEventListener('change', (e) => { ui.flagOnly = e.target.checked; ui.limit = PAGE; renderSheet(); });

  function switchTab(tab) {
    ui.tab = tab;
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + tab; });
    render();
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

  /* ---------- menu ---------- */
  $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
  $('#menu').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    $('#menu').hidden = true;
    if (act === 'export-view') exportCSV(ui.tab === 'callbacks' ? callbackLeads() : sheetLeads(), 'lakestate-leads');
    if (act === 'export-callbacks') exportCSV(callbackLeads(), 'lakestate-callbacks');
    if (act === 'backup') download(`lakestate-leads-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db, (k, v) => (k === '_hay' ? undefined : v)), 'application/json');
    if (act === 'restore') $('#restoreInput').click();
    if (act === 'shortcuts') showShortcuts();
    if (act === 'sync') showSyncSetup();
    if (act === 'install') showInstall();
    if (act === 'wipe') confirmBox('Erase everything?', 'All leads, imports, flags and notes will be deleted' + (sync.cfg ? ' on every synced device' : ' in this browser') + '. Download a backup first if you might want them.', 'Erase all', () => {
      db = blank(); reindex(); save(true); ui.week = ''; render(); toast('All data erased');
    });
  });
  $('#importBtn').addEventListener('click', () => $('#fileInput').click());
  $('#syncPill').addEventListener('click', () => (sync.cfg && sync.state !== 'error' ? syncNow().then(() => toast(sync.state === 'synced' ? 'Synced' : syncStatusText())) : showSyncSetup()));

  async function download(name, text, type) {
    const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (dl) {
      try { await dl.save({ filename: name, data: new Blob([text], { type }) }); } catch (e) { console.warn(e); toast('Download was cancelled or blocked'); }
      return;
    }
    const blob = new Blob([text], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
  function exportCSV(leads, base) {
    if (!leads.length) { toast('Nothing to export'); return; }
    const extraKeys = [...new Set(leads.flatMap((l) => Object.keys(l.extra || {})))];
    const head = ['Name', 'Company', 'Phone', 'Email', 'Address', 'City', 'State', 'Zip', 'Status', 'Flagged', 'Callback', 'Callback note', 'Notes', 'Sheet notes', 'Weeks', 'Last called', ...extraKeys];
    const rows = leads.map((l) => [l.name, l.company, fmtPhone(l.phone), l.email, l.address, l.city, l.state, l.zip, STATUSES[l.status || 'new'].label,
      l.flagged ? 'Yes' : '', l.callbackAt ? new Date(l.callbackAt).toLocaleString() : '', l.callbackNote, l.notes, l.sheetNotes,
      (l.batches || []).map((id) => db.batches.find((b) => b.id === id)?.label).filter(Boolean).join('; '),
      l.lastCalledAt ? new Date(l.lastCalledAt).toLocaleString() : '', ...extraKeys.map((k) => (l.extra || {})[k])]);
    download(`${base}-${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
    toast(`Exported ${leads.length} leads`);
  }

  $('#restoreInput').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.leads)) throw new Error('Not a Lakestate Leads backup');
      confirmBox('Restore this backup?', `${d.leads.length} leads and ${(d.batches || []).length} imports. This replaces what's here now.`, 'Restore', () => {
        db = { version: 1, leads: d.leads, batches: d.batches || [], tombstones: db.tombstones || {} }; sync.base = new Set(); saveSyncMeta(); reindex(); save(true); render(); toast('Backup restored');
      });
    } catch (err) { toast('Could not read that file: ' + err.message); }
  });

  /* ---------- modal helpers ---------- */
  function openModal(html, cls = '') {
    const m = $('#modal'); m.className = 'modal ' + cls; m.innerHTML = html; $('#modalWrap').hidden = false;
    setTimeout(() => { const f = $('[autofocus]', m) || $('input,select,button', m); f && f.focus(); }, 20);
    return m;
  }
  function closeModal() { $('#modalWrap').hidden = true; $('#modal').innerHTML = ''; }
  $('#modalWrap').addEventListener('mousedown', (e) => { if (e.target.id === 'modalWrap') closeModal(); });
  function confirmBox(title, html, okLabel, onOk) {
    const m = openModal(`<h2>${title}</h2><p class="lead">${html}</p><div class="modal-foot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok autofocus>${esc(okLabel)}</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal; $('[data-ok]', m).onclick = () => { closeModal(); onOk(); };
  }
  function promptBox(title, value, onOk) {
    const m = openModal(`<h2>${esc(title)}</h2><div class="field" style="margin-top:12px"><input id="pv" value="${esc(value)}" autofocus></div><div class="modal-foot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok>Save</button></div>`, 'small');
    const go = () => { const v = $('#pv').value; closeModal(); onOk(v); };
    $('[data-x]', m).onclick = closeModal; $('[data-ok]', m).onclick = go; $('#pv').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  function showShortcuts() {
    const m = openModal(`<h2>Keyboard shortcuts</h2><p class="lead">Work a call sheet without touching the mouse.</p>
      <div class="keys">
        <kbd>J</kbd><span>Next lead</span><kbd>K</kbd><span>Previous lead</span>
        <kbd>Enter</kbd><span>Open lead details</span>
        <kbd>1</kbd><span>No answer</span><kbd>2</kbd><span>Left voicemail</span><kbd>3</kbd><span>Not interested</span>
        <kbd>4</kbd><span>Good call (auto-flags a callback)</span>
        <kbd>F</kbd><span>Flag / unflag for callback</span>
        <kbd>/</kbd><span>Search</span><kbd>Esc</kbd><span>Close panel</span>
        <kbd>G</kbd><span>Jump to Callbacks</span>
      </div><div class="modal-foot"><button class="btn primary" type="button" data-x>Got it</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
  }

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

  let importQueue = [];
  $('#fileInput').addEventListener('change', (e) => { const files = Array.from(e.target.files); e.target.value = ''; queueImports(files); });
  function queueImports(files) {
    importQueue = files.filter(Boolean);
    nextImport();
  }
  async function nextImport() {
    const file = importQueue.shift(); if (!file) return;
    try {
      const sheets = await readFile(file);
      showMapping(file, sheets, 0);
    } catch (err) {
      console.error(err); toast(`Couldn't read ${file.name}: ${err.message}`); nextImport();
    }
  }

  function showMapping(file, sheets, sheetIdx) {
    const rows = sheets[sheetIdx].rows;
    let h = findHeaderRow(rows);
    let headers, data;
    if (h >= 0) { headers = rows[h].map((c, i) => String(c).trim() || `Column ${i + 1}`); data = rows.slice(h + 1); }
    else { const w = Math.max(...rows.slice(0, 50).map((r) => r.length)); headers = Array.from({ length: w }, (_, i) => `Column ${i + 1}`); data = rows; }
    data = data.filter((r) => r.some((c) => String(c).trim()));
    const width = Math.max(headers.length, ...data.slice(0, 50).map((r) => r.length));
    while (headers.length < width) headers.push(`Column ${headers.length + 1}`);
    const map = guessMapping(headers, data.slice(0, 50));

    const latestLabels = new Set(db.batches.map((b) => b.label));
    let label = weekLabel(new Date());
    if (latestLabels.has(label)) { let n = 2; while (latestLabels.has(`${label} (${n})`)) n++; label = `${label} (${n})`; }

    const opt = (sel) => `<option value="">— skip —</option>` + headers.map((hd, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(hd)}</option>`).join('');
    const m = openModal(`
      <h2>Import call sheet</h2>
      <p class="lead">${esc(file.name)} · ${data.length.toLocaleString()} rows${sheets.length > 1 ? ` · sheet “${esc(sheets[sheetIdx].name)}”` : ''}. Check the columns below, then import.</p>
      <div class="map-grid">
        <div class="field" style="grid-column:1/-1"><label>Call sheet name</label><input id="impLabel" value="${esc(label)}"></div>
        ${sheets.length > 1 ? `<div class="field" style="grid-column:1/-1"><label>Worksheet</label><select id="impSheet">${sheets.map((s, i) => `<option value="${i}" ${i === sheetIdx ? 'selected' : ''}>${esc(s.name)} (${s.rows.length} rows)</option>`).join('')}</select></div>` : ''}
        ${FIELDS.map(([key, lbl]) => `<div class="field"><label>${lbl}${key === 'phone' ? ' *' : ''}</label><select data-map="${key}">${opt(map[key])}</select></div>`).join('')}
      </div>
      <div class="field"><label>Numbers already in your list</label>
        <div class="radio">
          <label><input type="radio" name="dupe" value="merge" checked> Add to this week, keep my status &amp; notes</label>
          <label><input type="radio" name="dupe" value="skip"> Skip them</label>
        </div></div>
      <div class="field" style="margin-top:12px"><label>Preview</label><div class="preview" id="impPreview"></div></div>
      <div class="note-box" id="impSummary"></div>
      <div class="modal-foot"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-ok>Import</button></div>`);

    const readMap = () => { const mm = {}; $$('[data-map]', m).forEach((s) => { if (s.value !== '') mm[s.dataset.map] = +s.value; }); return mm; };
    const refresh = () => {
      const mm = readMap();
      const recs = data.map((r) => toRecord(r, headers, mm));
      const withPhone = recs.filter((r) => r.phone);
      const seen = new Set(); let dup = 0, inFile = 0;
      withPhone.forEach((r) => { if (seen.has(r.phone)) inFile++; else { seen.add(r.phone); if (byPhone.has(r.phone)) dup++; } });
      const cols = ['name', 'company', 'phone', 'city', 'sheetNotes'];
      $('#impPreview', m).innerHTML = `<table><thead><tr>${['Name', 'Company', 'Phone', 'City', 'Notes'].map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>` +
        recs.slice(0, 8).map((r) => `<tr>${cols.map((c) => `<td>${esc(c === 'phone' ? fmtPhone(r.phone) : r[c])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
      $('#impSummary', m).innerHTML = mm.phone == null
        ? '<b>Pick the Phone column</b> to continue.'
        : `<b>${seen.size.toLocaleString()}</b> unique numbers` +
          (dup ? ` · <b>${dup}</b> already in your list` : '') +
          (inFile ? ` · ${inFile} repeated in this file (merged)` : '') +
          (recs.length - withPhone.length ? ` · ${recs.length - withPhone.length} rows with no phone (skipped)` : '');
      $('[data-ok]', m).disabled = mm.phone == null || !seen.size;
    };
    $$('[data-map]', m).forEach((s) => s.addEventListener('change', refresh));
    $('#impSheet', m)?.addEventListener('change', (e) => showMapping(file, sheets, +e.target.value));
    $('[data-x]', m).onclick = () => { closeModal(); nextImport(); };
    $('[data-ok]', m).onclick = () => {
      const res = doImport(file.name, $('#impLabel', m).value.trim() || label, data, headers, readMap(), $('input[name=dupe]:checked', m).value);
      closeModal();
      ui.week = res.batchId; ui.status = ''; ui.q = ''; ui.flagOnly = false; ui.limit = PAGE;
      $('#q').value = ''; $('#fStatus').value = ''; $('#fFlag').checked = false;
      switchTab('sheet');
      toast(`Imported ${res.added} new leads` + (res.merged ? ` · ${res.merged} repeats` : '') + (res.skipped ? ` · ${res.skipped} skipped` : ''));
      nextImport();
    };
    refresh();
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

  function doImport(fileName, label, data, headers, map, dupeMode) {
    const batch = { id: uid(), label, fileName, importedAt: nowISO(), count: 0, dupes: 0 };
    let added = 0, merged = 0, skipped = 0;
    const seenHere = new Set();
    let ord = db.leads.reduce((m, l) => Math.max(m, l.ord || 0), 0);
    for (const row of data) {
      const r = toRecord(row, headers, map);
      if (!r.phone) continue;
      const existing = byPhone.get(r.phone);
      if (existing) {
        if (seenHere.has(r.phone) || (existing.batches || []).includes(batch.id)) { mergeFields(existing, r); continue; }
        if (dupeMode === 'skip') { skipped++; continue; }
        mergeFields(existing, r);
        existing.batches = [...(existing.batches || []), batch.id];
        logEvent(existing, `Showed up again on ${label}`);
        touch(existing); existing._hay = null;
        merged++; batch.dupes++; seenHere.add(r.phone);
        continue;
      }
      const lead = { id: uid(), ord: ++ord, ...r, status: 'new', flagged: false, callbackAt: null, callbackNote: '', notes: '', batches: [batch.id],
        history: [{ t: nowISO(), text: `Imported from ${label}` }], createdAt: nowISO(), updatedAt: nowISO() };
      db.leads.push(lead); byId.set(lead.id, lead); byPhone.set(lead.phone, lead); seenHere.add(r.phone);
      added++;
    }
    batch.count = added + merged;
    db.batches.push(batch);
    save(true);
    return { batchId: batch.id, added, merged, skipped };
  }
  function mergeFields(l, r) {
    for (const k of ['name', 'company', 'email', 'address', 'city', 'state', 'zip']) if (!l[k] && r[k]) l[k] = r[k];
    if (r.sheetNotes && !(l.sheetNotes || '').includes(r.sheetNotes)) l.sheetNotes = l.sheetNotes ? `${l.sheetNotes} | ${r.sheetNotes}` : r.sheetNotes;
    l.extra = { ...(r.extra || {}), ...(l.extra || {}) };
  }

  /* drag & drop */
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('#drop').hidden = false; e.preventDefault(); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
    queueImports(Array.from(e.dataTransfer.files));
  });

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === 'Escape') {
      if (!$('#modalWrap').hidden) { closeModal(); return; }
      if (ui.openId) { closeDrawer(); return; }
      if (typing) document.activeElement.blur();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || !$('#modalWrap').hidden) return;
    if (e.key === '/') { e.preventDefault(); switchTab('sheet'); $('#q').focus(); return; }
    if (e.key === 'g') { switchTab('callbacks'); return; }
    if (e.key === '?') { showShortcuts(); return; }
    const list = currentList;
    if (!list.length) return;
    let idx = list.findIndex((l) => l.id === ui.sel);
    const cur = idx >= 0 ? list[idx] : null;
    const move = (d) => {
      idx = Math.max(0, Math.min(list.length - 1, (idx < 0 ? (d > 0 ? -1 : 0) : idx) + d));
      if (ui.tab === 'sheet' && idx >= ui.limit) { ui.limit += PAGE; }
      ui.sel = list[idx].id;
      if (ui.openId) ui.openId = ui.sel;
      render();
      document.querySelector(`.row[data-id="${CSS.escape(ui.sel)}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
    if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
    if (!cur) return;
    if (e.key === 'Enter') { openDrawer(cur.id); return; }
    if (e.key === 'f') { toggleFlag(cur); return; }
    const sk = { 1: 'noanswer', 2: 'vm', 3: 'notint', 4: 'good' }[e.key];
    if (sk) {
      const wasFlagged = cur.flagged;
      setStatus(cur, cur.status === sk ? 'new' : sk);
      if (sk === 'good' && !wasFlagged && cur.flagged) toast(`Good call! Flagged for callback tomorrow 10am`, { label: 'Set time', fn: () => openDrawer(cur.id, true) });
    }
  });

  // Refresh "due" counts every minute so overdue callbacks surface on their own.
  setInterval(() => { renderCounts(); renderStats(); if (ui.tab === 'callbacks' && !ui.openId) renderCallbacks(); }, 60000);
  // Keep tabs in sync if the app is open in two windows.
  window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { db = load(); reindex(); render(); } });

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
      if (!l.phone) continue;
      const o = byPh.get(l.phone);
      if (!o) { byPh.set(l.phone, l); continue; }
      const [keep, drop] = stamp(l) > stamp(o) ? [l, o] : [o, l];
      keep.batches = [...new Set([...(drop.batches || []), ...(keep.batches || [])])];
      tomb[drop.id] = now; byPh.set(l.phone, keep);
    }
    leads = leads.filter((l) => !tomb[l.id] || tomb[l.id] < stamp(l));
    // Forget tombstones after 120 days.
    const cutoff = new Date(Date.now() - 120 * 86400000).toISOString();
    for (const id of Object.keys(tomb)) if (tomb[id] < cutoff) delete tomb[id];
    leads.sort((a, b) => (a.ord || 0) - (b.ord || 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
    batches.sort((a, b) => (a.importedAt || '').localeCompare(b.importedAt || ''));
    return { version: 1, leads, batches, tombstones: tomb };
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
        db.leads = merged.leads; db.batches = merged.batches; db.tombstones = merged.tombstones;
        reindex();
        if (stable({ l: db.leads, b: db.batches }) !== before) render();
        const remoteSame = remote.data && stable({ l: remote.data.leads, b: remote.data.batches, t: remote.data.tombstones || {} }) === stable({ l: merged.leads, b: merged.batches, t: merged.tombstones });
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
    const el = $('#syncPill'); if (!el) return;
    const labels = { off: 'Set up sync', pending: 'Saving…', syncing: 'Syncing…', synced: 'Synced', offline: 'Offline', error: 'Sync problem' };
    el.className = 'sync ' + st;
    $('span', el).textContent = labels[st] || 'Sync';
    el.title = st === 'synced' && sync.lastAt ? `Last synced ${fmtWhen(sync.lastAt)}` : (sync.error || 'Phone ↔ computer sync');
    const m = $('#syncStatus'); if (m) m.textContent = syncStatusText();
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
      <div class="map-grid">
        <div class="field"><label>GitHub username</label><input id="sOwner" value="${esc(c.owner)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field"><label>Private repo</label><input id="sRepo" value="${esc(c.repo)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field" style="grid-column:1/-1"><label>Token</label><input id="sToken" type="password" value="${esc(c.token)}" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      </div>
      <p class="fine">Your leads are stored in <code>leads.json</code> in that private repo, which only you can see. The token stays on this device.</p>
      <div class="modal-foot">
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
      <div class="modal-foot"><button class="btn primary" type="button" data-x>Got it</button></div>`, 'small');
    $('[data-x]', m).onclick = closeModal;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));

  render();
})();
