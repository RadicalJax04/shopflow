/* Shopflow account page: create an account, confirm the email with a six-digit code, sign in, forgot password,
   and, once signed in, your courses and the people in your shop. */
(function () {
  var d = document;
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var q = new URLSearchParams(location.search);
  var VIEWS = ['out', 'code', 'forgot', 'reset', 'in'];
  var pending = '';   // the email a code was sent to

  /* Where to go after signing in. Only this site's own pages and the course servers on this computer are allowed,
     so a crafted link cannot send a visitor somewhere else. */
  function safeNext() {
    var n = q.get('next') || '';
    if (/^[a-z0-9-]+\.html(\?[a-z0-9=&-]*)?(#[a-z0-9-]*)?$/i.test(n)) return n;
    if (/^http:\/\/localhost:85[5-9]0\/$/.test(n)) return n;
    return '';
  }
  var next = safeNext();

  function api(path, body) {
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (data) { return { ok: r.ok, status: r.status, data: data }; }); });
  }
  function view(name) {
    VIEWS.forEach(function (v) { $('#v-' + v).hidden = v !== name; });
    if (name !== 'out') $('#acct-for').hidden = true;
    $$('[data-email]').forEach(function (el) { el.textContent = pending; });
    var first = $('#v-' + name + ' input:not([type=hidden])');
    if (first && name !== 'out') first.focus();
  }
  function el(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ---- signed in: courses and shop ---- */
  function paintIn(me) {
    $$('[data-me]').forEach(function (x) { x.textContent = me.email; });
    $('#acct-lead').textContent = 'Everything this account can open is listed below.';
    var ul = $('#my-courses'); ul.textContent = '';
    me.courses.forEach(function (c) {
      var li = el('li'), box = el('div'), line = el('span');
      box.appendChild(el('b', null, c.title));
      if (c.access) {
        line.appendChild(d.createTextNode(c.via === 'free' ? 'Free. ' : c.via === 'yours' ? 'Your shop has this. ' : 'Shared with you by ' + c.via + '. '));
        var a = el('a', 'more', 'Open the course'); a.href = c.url; line.appendChild(a);
      } else {
        line.appendChild(d.createTextNode(c.priceText + ' for your whole shop. '));
        var b = el('a', 'more', 'See the course'); b.href = 'resources.html#courses'; line.appendChild(b);
      }
      box.appendChild(line); li.appendChild(box); ul.appendChild(li);
    });
    var vn = $('#via-note');
    vn.hidden = !me.memberOf.length;
    if (me.memberOf.length) vn.textContent = 'You were added to a shop by ' + me.memberOf.join(' and ') + ', so you can open the courses that shop bought.';
    paintShop(me);
  }
  function paintShop(me) {
    var box = $('#shop-box');
    box.hidden = !me.shop || !me.shop.owned.length;
    if (box.hidden) return;
    $('#shop-max').textContent = me.shop.max;
    var ul = $('#shop-members'); ul.textContent = '';
    if (!me.shop.members.length) { var li0 = el('li'), b0 = el('div'); b0.appendChild(el('span', 'muted', 'Nobody added yet.')); li0.appendChild(b0); ul.appendChild(li0); }
    me.shop.members.forEach(function (m) {
      var li = el('li'), box2 = el('div', 'member');
      var left = el('span'); left.appendChild(el('b', null, m.email)); left.appendChild(el('span', 'muted', m.joined ? 'Has an account and can open your courses.' : 'Has not created an account yet. Their invitation has been sent.'));
      var rm = el('button', 'linkish', 'Remove'); rm.type = 'button';
      rm.addEventListener('click', function () { api('/api/shop/remove', { email: m.email }).then(function (r) { if (r.ok) paintShop(r.data); }); });
      box2.appendChild(left); box2.appendChild(rm); li.appendChild(box2); ul.appendChild(li);
    });
    var full = me.shop.members.length >= me.shop.max;
    $('#shop-add').hidden = full;
    var note = $('#shop-note'); note.className = 'note'; note.textContent = full ? 'Your list is full. Remove someone to add another person.' : (me.shop.max - me.shop.members.length) + ' of ' + me.shop.max + ' places left.';
  }
  $('#shop-add').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = this.elements.email, note = $('#shop-note');
    api('/api/shop/add', { email: input.value }).then(function (r) {
      if (!r.ok) { note.className = 'note err'; note.textContent = r.data.error || 'That did not work.'; input.focus(); return; }
      input.value = ''; paintShop(r.data);
    });
  });

  /* ---- start: which view? ---- */
  function refresh() {
    return fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).catch(function () { return { email: null }; }).then(function (me) {
      if (me.email && next) { location.replace(next); return; }
      if (me.email) { view('in'); paintIn(me); return; }
      view('out');
      if (q.get('for')) { $('#acct-for-item').textContent = q.get('for'); $('#acct-for').hidden = false; }
      else if (next) { $('#acct-for-item').textContent = 'that page'; $('#acct-for').hidden = false; }
    });
  }
  refresh();

  /* ---- forms ---- */
  function wire(form, path, working, check, done) {
    var note = $('.note', form), btn = $('button[type=submit]', form);
    function fail(field, msg) {
      note.className = 'note err'; note.textContent = msg;
      var i = field && form.elements[field];
      if (i) { i.classList.add('bad'); i.focus(); }
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      $$('input', form).forEach(function (i) { i.classList.remove('bad'); });
      var body = {}; new FormData(form).forEach(function (v, k) { body[k] = v; });
      if (pending && !body.email) body.email = pending;
      var slip = check(body);
      if (slip) { fail(slip[0], slip[1]); return; }
      note.className = 'note'; note.textContent = working; btn.disabled = true;
      api(path, body).then(function (r) {
        btn.disabled = false; note.textContent = '';
        if (r.data.needsCode) { pending = r.data.email; form.reset(); view('code'); return; }
        if (!r.ok) { fail(r.data.field, r.data.error || 'That did not work. Try again.'); return; }
        form.reset(); done(r.data, body);
      }).catch(function () { btn.disabled = false; fail(null, 'The site is not answering. Try again in a moment.'); });
    });
  }
  var emailOk = function (b) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(b.email || '').trim()); };
  var pwSlip = function (b) { return String(b.password || '').length < 8 ? ['password', 'Use at least 8 characters for your password.'] : b.password !== b.confirm ? ['confirm', 'The two passwords do not match.'] : null; };
  var codeSlip = function (b) { return String(b.code || '').replace(/\D/g, '').length !== 6 ? ['code', 'Type the six digits from the email.'] : null; };
  function signedIn() { if (next) { location.href = next; return; } pending = ''; refresh(); }

  wire($('#signup'), '/api/signup', 'Creating your account...', function (b) { return !emailOk(b) ? ['email', 'Enter a valid email address.'] : pwSlip(b); }, signedIn);
  wire($('#login'), '/api/login', 'Signing you in...', function (b) { return !emailOk(b) ? ['email', 'Enter a valid email address.'] : !b.password ? ['password', 'Enter your password.'] : null; }, signedIn);
  wire($('#v-code'), '/api/verify', 'Checking the code...', codeSlip, signedIn);
  wire($('#v-forgot'), '/api/forgot', 'Sending the code...', function (b) { return !emailOk(b) ? ['email', 'Enter a valid email address.'] : null; }, function (data) { pending = data.email; view('reset'); });
  wire($('#v-reset'), '/api/reset', 'Saving your new password...', function (b) { return codeSlip(b) || pwSlip(b); }, signedIn);

  $('#to-forgot').addEventListener('click', function () { var e = $('#login').elements.email.value; view('forgot'); if (e) $('#v-forgot').elements.email.value = e; });
  $$('[data-back]').forEach(function (b) { b.addEventListener('click', function () { pending = ''; view('out'); }); });
  $$('[data-resend]').forEach(function (b) {
    b.addEventListener('click', function () {
      var note = $('.note', b.closest('form'));
      api('/api/resend', { email: pending, kind: b.dataset.resend }).then(function (r) {
        note.className = r.ok ? 'note live' : 'note err';
        note.textContent = r.ok ? 'A new code is on its way. The old one no longer works.' : (r.data.error || 'That did not work.');
      });
    });
  });
  $('#logout').addEventListener('click', function () { api('/api/logout').then(function () { location.href = 'account.html'; }); });
})();
