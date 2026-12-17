(function () {
  'use strict';
  var SUPA = 'https://gknhqzlkwepvlivqqfom.supabase.co';
  var ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imdrbmhxemxrd2VwdmxpdnFxZm9tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTkwMjgsImV4cCI6MjExMTk3NTAyOH0.g181OUIkBnY_mxcN7kBB-lBjTQNEjIr2GjBsfpOFxwQ';
  var KEY = 'gv-mind-session';
  var CATS = ['Rules', 'Company', 'Products', 'Agents', 'Customers', 'Sales', 'Contacts', 'Status', 'Other'];
  var $ = function (id) { return document.getElementById(id); };
  var session = null, notes = [], editingId = null, history = [], factorId = null;

  function show(id, on) { $(id).classList.toggle('hide', !on); }
  function view(name) { ['v-login', 'v-code', 'v-app'].forEach(function (v) { show(v, v === name); }); show('signout', name !== 'v-login'); }
  function err(id, msg) { var e = $(id); e.textContent = msg || ''; e.classList.toggle('hide', !msg); }
  function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function save(s) {
    session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || (Math.floor(Date.now() / 1000) + (s.expires_in || 3600)) } : null;
    try { if (session) localStorage.setItem(KEY, JSON.stringify(session)); else localStorage.removeItem(KEY); } catch (e) {}
  }
  function claim(token, name) {
    try { var p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(p + '==='.slice((p.length + 3) % 4)))[name]; } catch (e) { return null; }
  }
  async function raw(path, opts) {
    opts = opts || {};
    var h = Object.assign({ apikey: ANON, 'Content-Type': 'application/json' }, opts.headers || {});
    return fetch(SUPA + path, Object.assign({}, opts, { headers: h }));
  }
  async function refresh() {
    if (!session) return false;
    var r = await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }) });
    if (!r.ok) { save(null); return false; }
    save(await r.json()); return true;
  }
  async function authed(path, opts) {
    if (!session) throw new Error('signed out');
    if (session.expires_at - 60 < Date.now() / 1000 && !(await refresh())) throw new Error('signed out');
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: 'Bearer ' + session.access_token }, opts.headers || {});
    var r = await raw(path, opts);
    if (r.status === 401 && (await refresh())) { opts.headers.Authorization = 'Bearer ' + session.access_token; r = await raw(path, opts); }
    return r;
  }

  async function afterAuth() {
    if (claim(session.access_token, 'aal') !== 'aal2') {
      var u = await authed('/auth/v1/user');
      var user = await u.json();
      var f = (user.factors || []).filter(function (x) { return x.factor_type === 'totp' && x.status === 'verified'; })[0];
      if (!f) { err('e-login', 'This account has no two-factor set up. Set it up at gavalter.store/admin first.'); save(null); return view('v-login'); }
      factorId = f.id; return view('v-code');
    }
    var uid = claim(session.access_token, 'sub');
    var r = await authed('/rest/v1/admin_users?select=active&user_id=eq.' + uid);
    var rows = r.ok ? await r.json() : [];
    if (!rows.length || !rows[0].active) { save(null); err('e-login', 'This account is not authorised.'); return view('v-login'); }
    view('v-app'); await loadNotes(); await checkStatus();
  }

  $('f-login').addEventListener('submit', async function (e) {
    e.preventDefault(); err('e-login'); var b = $('b-login'); b.disabled = true;
    try {
      var r = await raw('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: $('em').value.trim(), password: $('pw').value }) });
      if (!r.ok) { err('e-login', 'Incorrect email or password.'); return; }
      save(await r.json()); $('pw').value = ''; await afterAuth();
    } catch (x) { err('e-login', 'Could not sign in. Check your connection.'); } finally { b.disabled = false; }
  });
  $('f-code').addEventListener('submit', async function (e) {
    e.preventDefault(); err('e-code');
    try {
      var c = await authed('/auth/v1/factors/' + factorId + '/challenge', { method: 'POST', body: '{}' });
      var ch = await c.json();
      var v = await authed('/auth/v1/factors/' + factorId + '/verify', { method: 'POST', body: JSON.stringify({ challenge_id: ch.id, code: $('cd').value.trim() }) });
      if (!v.ok) { err('e-code', 'That code is not correct. Wait for a new code and try again.'); return; }
      save(await v.json()); $('cd').value = ''; await afterAuth();
    } catch (x) { err('e-code', 'Could not verify. Try again.'); }
  });
  $('signout').addEventListener('click', async function () {
    try { if (session) await authed('/auth/v1/logout', { method: 'POST', body: '{}' }); } catch (e) {}
    save(null); notes = []; history = []; $('chat').textContent = ''; view('v-login');
  });

  // ---------- Notes ----------
  function fillCats() {
    var sel = $('cat'), ns = $('n-cat'); sel.length = 1; ns.length = 0;
    CATS.forEach(function (c) { sel.add(new Option(c, c)); ns.add(new Option(c, c)); });
  }
  async function loadNotes() {
    var r = await authed('/rest/v1/mind_notes?select=*&order=pinned.desc,category.asc,title.asc');
    notes = r.ok ? await r.json() : []; render();
  }
  function render() {
    var q = $('q').value.trim().toLowerCase(), cat = $('cat').value, list = $('list'); list.textContent = '';
    var shown = notes.filter(function (n) { return (!cat || n.category === cat) && (!q || (n.title + ' ' + n.body).toLowerCase().indexOf(q) > -1); });
    if (!shown.length) { var p = document.createElement('p'); p.className = 'note'; p.textContent = notes.length ? 'No notes match.' : 'No notes yet. Tap + Add.'; list.appendChild(p); return; }
    shown.forEach(function (n) {
      var c = document.createElement('div'); c.className = 'card';
      var t = document.createElement('span'); t.className = 'tag'; t.textContent = n.category + (n.pinned ? ' \u2605' : '');
      var h = document.createElement('b'); h.textContent = n.title;
      var b = document.createElement('div'); b.className = 'body'; b.textContent = n.body;
      var row = document.createElement('div'); row.className = 'row';
      var ed = document.createElement('button'); ed.className = 'ghost'; ed.textContent = 'Edit'; ed.onclick = function () { openForm(n); };
      var dl = document.createElement('button'); dl.className = 'danger'; dl.textContent = 'Delete'; dl.onclick = function () { del(n); };
      row.appendChild(ed); row.appendChild(dl);
      c.appendChild(t); c.appendChild(h); c.appendChild(b); c.appendChild(row); list.appendChild(c);
    });
  }
  function openForm(n) {
    editingId = n ? n.id : null; $('form-h').textContent = n ? 'Edit note' : 'New note';
    $('n-cat').value = n ? n.category : 'Other'; $('n-title').value = n ? n.title : ''; $('n-body').value = n ? n.body : ''; $('n-pin').checked = !!(n && n.pinned);
    err('e-note'); show('form', true); $('n-title').focus();
  }
  $('add').onclick = function () { openForm(null); };
  $('n-cancel').onclick = function () { show('form', false); };
  $('n-save').onclick = async function () {
    var t = $('n-title').value.trim(), b = $('n-body').value.trim();
    if (!t || !b) return err('e-note', 'Add a title and a note.');
    var data = { category: $('n-cat').value, title: t, body: b, pinned: $('n-pin').checked, updated_at: new Date().toISOString() };
    var r = editingId
      ? await authed('/rest/v1/mind_notes?id=eq.' + editingId, { method: 'PATCH', body: JSON.stringify(data) })
      : await authed('/rest/v1/mind_notes', { method: 'POST', body: JSON.stringify(data) });
    if (!r.ok) return err('e-note', 'Could not save. Sign in again and retry.');
    show('form', false); await loadNotes();
  };
  async function del(n) {
    if (!confirm('Delete "' + n.title + '"?')) return;
    var r = await authed('/rest/v1/mind_notes?id=eq.' + n.id, { method: 'DELETE' });
    if (r.ok) await loadNotes();
  }
  $('q').addEventListener('input', render); $('cat').addEventListener('change', render);

  // ---------- Tabs ----------
  function tab(name) {
    show('p-notes', name === 'notes'); show('p-ask', name === 'ask');
    $('t-notes').classList.toggle('on', name === 'notes'); $('t-ask').classList.toggle('on', name === 'ask');
  }
  $('t-notes').onclick = function () { tab('notes'); }; $('t-ask').onclick = function () { tab('ask'); };

  // ---------- Ask the Mind ----------
  var enabled = false;
  async function checkStatus() {
    try {
      var r = await fetch('/api/mind-chat'); var d = await r.json(); enabled = !!d.enabled;
    } catch (e) { enabled = false; }
    var s = $('status');
    s.textContent = enabled ? '' : 'The assistant is switched off for now (no AI key has been added). Your notes still work. When the key is added, you can chat here.';
    s.classList.toggle('hide', enabled);
  }
  function bubble(cls, text) { var d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text; $('chat').appendChild(d); d.scrollIntoView({ block: 'end' }); return d; }
  ['Summarise where GAVALTER stands right now', 'Draft a WhatsApp message to a manufacturer about the HP-WP127', 'Draft a reply to a customer asking for the price'].forEach(function (t) {
    var b = document.createElement('button'); b.textContent = t; b.onclick = function () { $('ask').value = t; }; $('chips').appendChild(b);
  });
  $('send').onclick = async function () {
    var text = $('ask').value.trim(); if (!text) return;
    if (!enabled) { bubble('a', 'The assistant is switched off for now. Add the AI key to turn it on.'); return; }
    $('ask').value = ''; history.push({ role: 'user', content: text }); bubble('u', text);
    var wait = bubble('a', '...'); $('send').disabled = true;
    try {
      if (session.expires_at - 60 < Date.now() / 1000) await refresh();
      var r = await fetch('/api/mind-chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ messages: history }) });
      var d = await r.json();
      if (!r.ok || !d.reply) { wait.textContent = d.message || 'Something went wrong. Try again.'; history.pop(); }
      else { wait.textContent = d.reply; history.push({ role: 'assistant', content: d.reply }); }
    } catch (e) { wait.textContent = 'Could not reach the assistant.'; history.pop(); }
    $('send').disabled = false;
  };

  // ---------- Start ----------
  fillCats(); tab('notes');
  session = load();
  if (session) { afterAuth().catch(function () { view('v-login'); }); } else { view('v-login'); }
})();
