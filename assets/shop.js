/* Shopflow courses on the resources page: prices, who already has what, and the prototype purchase.
   A button marked data-product="indepth" (or machinist, inspector, all) is a Purchase button until the signed-in
   account's shop has that course, and an "Open the course" button afterwards. */
(function () {
  var d = document;
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var me = { email: null, courses: [] };
  var dlg = d.getElementById('buycourse');

  function api(path, body) {
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (data) { return { ok: r.ok, data: data }; }); });
  }
  function course(id) { return me.courses.filter(function (c) { return c.id === id; })[0]; }

  function paint() {
    $$('[data-product]').forEach(function (b) {
      var id = b.dataset.product, c = course(id);
      var has = id === 'all' ? Boolean(me.bundle && me.bundle.owned) : Boolean(c && c.access);
      b.dataset.has = has ? '1' : '';
      b.firstChild.textContent = has ? (id === 'all' ? 'Your shop has every course ' : 'Open the course ') : 'Start free ';
      b.classList.toggle('ghost', has && id === 'all');
      var tag = d.querySelector('[data-owned="' + id + '"]'); if (tag) tag.hidden = !has;
    });
    /* once the bundle is owned, single-course prices no longer apply */
    var note = d.getElementById('locked-note');
    var locked = new URLSearchParams(location.search).get('locked');
    if (note && locked && course(locked) && !course(locked).access) { note.hidden = false; note.querySelector('b').textContent = course(locked).title; }
  }

  function refresh() {
    return fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).catch(function () { return me; }).then(function (m) { me = m; paint(); return m; });
  }

  $$('[data-product]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.dataset.product, c = course(id);
      if (!me.email) { location.href = 'account.html?next=' + encodeURIComponent('resources.html#courses') + '&for=' + encodeURIComponent(b.dataset.title); return; }
      if (b.dataset.has) { if (id === 'all') location.href = 'account.html'; else location.href = c.url; return; }
      dlg.dataset.product = id;
      /* one id per checkout: if Purchase is pressed twice, the server records it once */
      dlg.dataset.ref = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      dlg.querySelector('[data-item]').textContent = b.dataset.title;
      dlg.querySelector('[data-price]').textContent = b.dataset.price;
      var n = dlg.querySelector('.note'); n.className = 'note'; n.textContent = '';
      dlg.querySelector('button[type=submit]').hidden = false;
      dlg.querySelector('[data-after]').hidden = true;
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    });
  });

  if (dlg) dlg.querySelector('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = dlg.querySelector('.note'), id = dlg.dataset.product;
    api('/api/purchase', { product: id, ref: dlg.dataset.ref }).then(function (r) {
      if (!r.ok) { n.className = 'note err'; n.textContent = r.data.error || 'That did not work.'; return; }
      me = r.data; paint();
      n.className = 'note live'; n.textContent = 'Done. Your shop now has this. Prototype: no payment was taken.';
      dlg.querySelector('button[type=submit]').hidden = true;
      var after = dlg.querySelector('[data-after]'); after.hidden = false;
      var open = after.querySelector('[data-open-course]'), c = course(id);
      open.hidden = id === 'all'; if (c) open.href = c.url;
    });
  });

  refresh();
})();
