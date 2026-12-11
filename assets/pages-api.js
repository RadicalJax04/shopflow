/* Shopflow on GitHub Pages: answers the site's /api/* calls in the browser, by talking to Supabase directly.
   The local site (website/server.js) answers the same calls on a server. Here there is no server, so this file
   stands in for it: account.js, shop.js and site.js are the same files as on the local site and call fetch('/api/...')
   exactly as they do there; this replaces window.fetch for paths starting /api/ and gives the same answers in the same
   shapes. Everything a person reads or changes goes to Supabase with their own session, so the database's row level
   security decides what they may see and do. The one thing the browser cannot do itself, record a prototype purchase,
   goes to the Supabase Edge Function "prototype-purchase".
   Email links (confirm address, reset password) come back to account.html?type=...&code=...; this file finishes them
   with exchangeCodeForSession and then reloads the page with ?link=... just like the server's /auth/callback did.
   Needs assets/sb-client.js loaded first. */
(function () {
  var MAX_ADDED_USERS = 5;
  var UNREACHABLE = "We couldn't reach the account service. Try again in a moment.";
  var PREVIEW = 'This is a preview of the site. That part is not open yet.';
  var RESETTING = 'sf-resetting';   // sessionStorage flag: signed in from a reset link, must choose a new password
  var COURSES = ['basics', 'indepth', 'machinist', 'inspector'];   // order on the account page
  var courseUrl = function (id) { return 'course/index.html?c=' + id; };
  var FALLBACK_PRODUCTS = [
    { id: 'basics', kind: 'course', title: 'ISO 13485 Basics', price_cents: 0 },
    { id: 'indepth', kind: 'course', title: 'ISO 13485 In Depth', price_cents: 0 },
    { id: 'machinist', kind: 'course', title: 'ISO 13485 for Machinists and Operators', price_cents: 0 },
    { id: 'inspector', kind: 'course', title: 'ISO 13485 for Inspectors', price_cents: 0 },
    { id: 'all', kind: 'bundle', title: 'All courses', price_cents: 4999 }
  ];
  var realFetch = window.fetch.bind(window);
  var here = function (page) { return new URL(page, location.href).href; };

  function Plain(status, message, extra) { this.status = status; this.message = message; this.extra = extra || {}; }
  var cleanEmail = function (s) { return String(s || '').trim().toLowerCase(); };
  var validEmail = function (s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200; };
  var money = function (c) { return '$' + (c / 100).toFixed(2); };
  function flag(on) { try { if (on) sessionStorage.setItem(RESETTING, '1'); else sessionStorage.removeItem(RESETTING); } catch (e) { /* fine */ } }
  function resetting() { try { return sessionStorage.getItem(RESETTING) === '1'; } catch (e) { return false; } }

  // A Supabase error, put in the same plain words the local server uses.
  function authProblem(err, fallback) {
    var code = (err && err.code) || '', status = (err && err.status) || 0;
    if (status === 429 || /rate_limit/.test(code)) return new Plain(429, 'Too many emails or tries in a short time. Wait a few minutes and try again.');
    if (code === 'weak_password') return new Plain(400, 'That password is too easy to guess. Use at least 10 characters with letters and numbers.', { field: 'password' });
    if (code === 'same_password') return new Plain(400, 'That is your current password. Choose a different one.', { field: 'password' });
    if (code === 'user_already_exists' || code === 'email_exists') return new Plain(409, 'An account with this email already exists. Sign in instead.', { field: 'email' });
    if (code === 'email_address_invalid') return new Plain(400, 'Enter a valid email address.', { field: 'email' });
    if (!status || status >= 500) return new Plain(502, UNREACHABLE);
    return new Plain(400, fallback);
  }
  function passwordProblem(password, confirm) {
    password = String(password || '');
    if (password.length < 10) return { field: 'password', error: 'Use at least 10 characters for your password.' };
    if (password.length > 72) return { field: 'password', error: 'That password is too long. Use 72 characters or fewer.' };
    if (!/[a-z]/i.test(password) || !/[0-9]/.test(password)) return { field: 'password', error: 'Use both letters and numbers in your password.' };
    if (password !== String(confirm || '')) return { field: 'confirm', error: 'The two passwords do not match.' };
    return null;
  }
  // Rows from a table read, or a plain error.
  function rows(res) {
    if (!res.error) return res.data || [];
    var st = res.status || 0;
    if (!st || st >= 500) throw new Plain(502, UNREACHABLE);
    if (st === 401) throw new Plain(401, 'Sign in again.');
    throw new Plain(400, 'Something went wrong reading your account. Try again.');
  }

  // ---- what is sold, and who may open what (same shapes as the local server's /api/me) ------------------------
  function products(sb) {
    return sb.from('products').select('id,kind,title,price_cents').eq('active', true)
      .then(function (r) { return !r.error && r.data && r.data.length ? r.data : FALLBACK_PRODUCTS; }, function () { return FALLBACK_PRODUCTS; });
  }
  function catalog(list) {
    var byId = {}; list.forEach(function (p) { byId[p.id] = p; });
    var courses = COURSES.filter(function (id) { return byId[id]; }).map(function (id) {
      var p = byId[id];
      return { id: id, title: p.title, url: courseUrl(id), price: p.price_cents, priceText: p.price_cents ? money(p.price_cents) : 'Free' };
    });
    var b = byId.all || FALLBACK_PRODUCTS[4];
    return { byId: byId, courses: courses, bundle: { id: 'all', title: b.title, price: b.price_cents, priceText: money(b.price_cents) } };
  }
  function signedOut(sb) {
    return products(sb).then(function (list) {
      var c = catalog(list);
      return { email: null, courses: c.courses.map(function (x) { return { id: x.id, title: x.title, price: x.price, priceText: x.priceText, access: false }; }), bundle: Object.assign({}, c.bundle, { owned: false }), prototype: true };
    });
  }
  function describe(sb, user) {
    return Promise.all([
      products(sb),
      sb.rpc('my_access').then(rows),
      sb.from('shops').select('id,name,owner_id').then(rows)
    ]).then(function (got) {
      var c = catalog(got[0]), access = got[1], shops = got[2];
      var shopName = {}; shops.forEach(function (x) { shopName[x.id] = x.name || 'the shop that added you'; });
      var via = {}; access.forEach(function (a) { via[a.product_id] = a.via === 'free' || a.via === 'yours' ? a.via : (shopName[a.via] || 'the shop that added you'); });
      var mine = shops.filter(function (x) { return x.owner_id === user.id; })[0] || null;
      var shopP = !mine ? Promise.resolve(null) : Promise.all([
        sb.from('shop_members').select('email,added_at').eq('shop_id', mine.id).order('added_at', { ascending: true }).then(rows),
        sb.from('purchases').select('product_id').eq('shop_id', mine.id).eq('status', 'paid').then(rows)
      ]).then(function (r) {
        var owned = []; r[1].forEach(function (p) { if (owned.indexOf(p.product_id) < 0) owned.push(p.product_id); });
        return { id: mine.id, owned: owned, max: MAX_ADDED_USERS, members: r[0].map(function (m) { return { email: m.email, joined: null }; }) };
      });
      return shopP.then(function (shop) {
        var out = {
          email: cleanEmail(user.email),
          courses: c.courses.map(function (x) { return Object.assign({}, x, { access: Boolean(via[x.id]), via: via[x.id] || null }); }),
          bundle: Object.assign({}, c.bundle, { owned: Boolean(via.all) }),
          shop: shop,
          memberOf: shops.filter(function (x) { return x.owner_id !== user.id; }).map(function (x) { return x.name || 'a shop'; }),
          prototype: true
        };
        if (resetting()) out.resetting = true;
        return out;
      });
    });
  }
  // The signed-in person (checked with Supabase, so a stale stored session counts as signed out), or null.
  function currentUser(sb) {
    return sb.auth.getSession().then(function (r) {
      if (!r.data || !r.data.session) return null;
      return sb.auth.getUser().then(function (u) {
        if (u.error && (!u.error.status || u.error.status >= 500)) throw new Plain(502, UNREACHABLE);
        return u.data && u.data.user ? u.data.user : null;
      });
    });
  }

  // ---- the email link coming back (account.html?type=signup|recovery&code=...) -----------------------------------
  var q = new URLSearchParams(location.search);
  var landing = null;   // while set, /api/me waits: the page is about to reload with ?link=...
  if (/account\.html$/.test(location.pathname) && (q.get('code') || q.get('error') || q.get('error_description') || /error_description/.test(location.hash))) {
    var type = q.get('type') === 'recovery' ? 'recovery' : 'signup';
    var go = function (link) { location.replace('account.html?link=' + link); return new Promise(function () {}); };
    landing = window.SF_SB.then(function (sb) {
      if (!q.get('code')) return go(type === 'recovery' ? 'reset-expired' : 'expired');
      return sb.auth.exchangeCodeForSession(q.get('code')).then(function (r) {
        if (!r.error && r.data && r.data.session) { flag(type === 'recovery'); return go(type === 'recovery' ? 'reset' : 'welcome'); }
        // No verifier in this browser (the link was opened elsewhere): the address is confirmed either way.
        var noVerifier = r.error && /verifier/i.test((r.error.message || '') + ' ' + (r.error.name || ''));
        if (noVerifier) return go(type === 'recovery' ? 'reset-other-browser' : 'confirmed');
        return go(type === 'recovery' ? 'reset-expired' : 'expired');
      });
    }).catch(function () { return go(type === 'recovery' ? 'reset-expired' : 'expired'); });
  }

  // ---- the /api/* routes ---------------------------------------------------------------------------------------
  var buying = Promise.resolve();   // one purchase at a time from this page
  function needUser(sb, msg) { return currentUser(sb).then(function (u) { if (!u) throw new Plain(401, msg || 'Sign in first.'); return u; }); }

  var routes = {
    'GET /api/me': function (sb) {
      return (landing || Promise.resolve()).then(function () { return currentUser(sb); })
        .then(function (u) { return u ? describe(sb, u) : signedOut(sb); });
    },
    'GET /api/access': function (sb, b, url) {
      var product = String(url.searchParams.get('product') || '');
      if (!/^[a-z0-9-]{2,40}$/.test(product)) throw new Plain(400, 'Which product?', { access: false });
      return needUser(sb).then(function () {
        return sb.rpc('has_access', { p_product: product }).then(function (r) {
          if (r.error) throw new Plain(502, UNREACHABLE, { access: false });
          return { access: r.data === true };
        });
      });
    },
    // Downloads (CertMinder): a short-lived link to a file in the private bucket course-content/<product>/<file>.
    // Signed with the visitor's own session, so the bucket rule (has_access) decides.
    'GET /api/download': function (sb, b, url) {
      var product = String(url.searchParams.get('product') || '');
      var file = String(url.searchParams.get('file') || '');
      if (!/^[a-z0-9-]{2,40}$/.test(product) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(file)) throw new Plain(400, 'Which file?');
      return needUser(sb).then(function () {
        return sb.storage.from('course-content').createSignedUrl(product + '/' + file, 300, { download: file }).then(function (r) {
          if (r.error || !r.data || !r.data.signedUrl) {
            var st = (r.error && (r.error.statusCode || r.error.status)) || 0;
            if (st && Number(st) < 500) throw new Plain(404, 'That download is not available yet.');
            throw new Plain(502, UNREACHABLE);
          }
          return { url: r.data.signedUrl };
        });
      });
    },
    'POST /api/signup': function (sb, b) {
      var email = cleanEmail(b.email);
      if (!validEmail(email)) throw new Plain(400, 'Enter a valid email address.', { field: 'email' });
      var bad = passwordProblem(b.password, b.confirm);
      if (bad) throw new Plain(400, bad.error, { field: bad.field });
      return sb.auth.signUp({ email: email, password: String(b.password), options: { emailRedirectTo: here('account.html?type=signup') } }).then(function (r) {
        if (r.error) throw authProblem(r.error, 'We could not create that account. Try again.');
        return { needsConfirm: true, email: email };
      });
    },
    'POST /api/resend': function (sb, b) {
      var email = cleanEmail(b.email);
      if (!validEmail(email)) throw new Plain(400, 'Enter a valid email address.', { field: 'email' });
      var p = b.kind === 'reset'
        ? sb.auth.resetPasswordForEmail(email, { redirectTo: here('account.html?type=recovery') })
        : sb.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: here('account.html?type=signup') } });
      return p.then(function (r) {
        // Same reply whether or not the address has an account, so the form cannot be used to find accounts.
        if (r.error && (r.error.status === 429 || !r.error.status || r.error.status >= 500)) throw authProblem(r.error, '');
        return { ok: true };
      });
    },
    'POST /api/login': function (sb, b) {
      var email = cleanEmail(b.email), password = String(b.password || '');
      if (!validEmail(email) || !password) throw new Plain(401, 'That email or password is not right.');
      return sb.auth.signInWithPassword({ email: email, password: password }).then(function (r) {
        if (r.error) {
          var code = r.error.code || '', st = r.error.status || 0;
          if (code === 'email_not_confirmed') throw new Plain(403, 'Confirm your email first: click the link in the email we sent you.', { needsConfirm: true, email: email });
          if (st === 429) throw new Plain(429, 'Too many tries. Wait a few minutes and try again.');
          if (!st || st >= 500) throw new Plain(502, UNREACHABLE);
          throw new Plain(401, 'That email or password is not right.');
        }
        flag(false);
        return { email: cleanEmail(r.data.user && r.data.user.email) };
      });
    },
    'POST /api/logout': function (sb) {
      flag(false);
      return sb.auth.signOut({ scope: 'local' }).then(function () { return { ok: true }; }, function () { return { ok: true }; });
    },
    'POST /api/forgot': function (sb, b) {
      var email = cleanEmail(b.email);
      if (!validEmail(email)) throw new Plain(400, 'Enter a valid email address.', { field: 'email' });
      return sb.auth.resetPasswordForEmail(email, { redirectTo: here('account.html?type=recovery') }).then(function (r) {
        if (r.error && (r.error.status === 429 || !r.error.status || r.error.status >= 500)) throw authProblem(r.error, '');
        return { ok: true, email: email };   // same reply either way
      });
    },
    'POST /api/reset': function (sb, b) {
      return needUser(sb, 'That reset link has run out. Ask for a new one.').then(function (u) {
        var bad = passwordProblem(b.password, b.confirm);
        if (bad) throw new Plain(400, bad.error, { field: bad.field });
        return sb.auth.updateUser({ password: String(b.password) }).then(function (r) {
          if (r.error) {
            var code = r.error.code || '';
            if (code === 'reauthentication_needed' || /current.?password/i.test(code + ' ' + (r.error.message || ''))) {
              throw new Plain(409, "Choosing a new password from a reset link is switched off on our side at the moment. Your old password still works.");
            }
            throw authProblem(r.error, 'We could not save that password. Try again.');
          }
          flag(false);
          // anyone signed in elsewhere with the old password is signed out
          return sb.auth.signOut({ scope: 'others' }).catch(function () {}).then(function () { return { email: cleanEmail(u.email) }; });
        });
      });
    },
    'POST /api/purchase': function (sb, b) {
      var job = buying.catch(function () {}).then(function () {
        return needUser(sb).then(function (u) {
          return sb.functions.invoke('prototype-purchase', { body: { product: String(b.product || ''), ref: String(b.ref || '') } }).then(function (r) {
            if (r.error) {
              var ctx = r.error.context;   // the function's own Response, when it answered with an error
              if (ctx && typeof ctx.json === 'function') {
                return ctx.json().catch(function () { return {}; }).then(function (d) {
                  throw new Plain(ctx.status || 400, d.error || 'We could not record that purchase. Nothing was charged. Try again.');
                });
              }
              throw new Plain(502, UNREACHABLE);
            }
            return describe(sb, u);
          });
        });
      });
      buying = job;
      return job;
    },
    'POST /api/shop/add': function (sb, b) {
      return needUser(sb).then(function (u) {
        var who = cleanEmail(b.email), me = cleanEmail(u.email);
        return sb.from('shops').select('id').eq('owner_id', u.id).then(rows).then(function (list) {
          var mine = list[0];
          if (!mine) throw new Plain(400, 'Buy a course first, then add your people.');
          if (!validEmail(who)) throw new Plain(400, 'Enter a valid email address.', { field: 'email' });
          if (who === me) throw new Plain(400, 'That is your own email. You already have access.', { field: 'email' });
          return sb.from('shop_members').insert({ shop_id: mine.id, email: who }).then(function (r) {
            if (r.error) {
              var code = r.error.code || '';
              if (code === '23505') throw new Plain(409, 'That person is already on your list.', { field: 'email' });
              if (code === 'P0001' && r.error.message) throw new Plain(400, r.error.message);   // the database's own rule, in plain words
              if (code === '42501') throw new Plain(403, 'Only the person who bought for the shop can add people.');
              throw new Plain(!r.status || r.status >= 500 ? 502 : 400, 'We could not add that person. Try again.');
            }
            return describe(sb, u);
          });
        });
      });
    },
    'POST /api/shop/remove': function (sb, b) {
      return needUser(sb).then(function (u) {
        var who = cleanEmail(b.email);
        return sb.from('shops').select('id').eq('owner_id', u.id).then(rows).then(function (list) {
          var mine = list[0];
          if (!mine || !validEmail(who)) return describe(sb, u);
          return sb.from('shop_members').delete().eq('shop_id', mine.id).eq('email', who).then(function (r) {
            if (r.error) throw new Plain(!r.status || r.status >= 500 ? 502 : 400, 'We could not remove that person. Try again.');
            return describe(sb, u);
          });
        });
      });
    }
  };

  function reply(status, body) {
    return new Response(JSON.stringify(body), { status: status, headers: { 'Content-Type': 'application/json' } });
  }
  window.fetch = function (input, opts) {
    var raw = typeof input === 'string' ? input : (input && input.url) || '';
    if (raw.indexOf('/api/') !== 0) return realFetch(input, opts);
    var url = new URL(raw, location.href);
    var method = String((opts && opts.method) || 'GET').toUpperCase();
    var handler = routes[method + ' ' + url.pathname];
    if (!handler) return Promise.resolve(reply(503, { error: PREVIEW }));
    var body = {};
    try { body = opts && opts.body ? JSON.parse(opts.body) : {}; } catch (e) { return Promise.resolve(reply(400, { error: 'That request was not valid.' })); }
    return window.SF_SB
      .then(function (sb) { return handler(sb, body, url); })
      .then(function (data) { return reply(200, data); }, function (e) {
        if (e instanceof Plain) return reply(e.status, Object.assign({ error: e.message }, e.extra));
        if (url.pathname === '/api/me') return signedOutFallback();
        return reply(502, { error: UNREACHABLE });
      });
  };
  // If Supabase cannot be reached at all, pages still draw as for a visitor who is not signed in.
  function signedOutFallback() {
    var c = catalog(FALLBACK_PRODUCTS);
    return reply(200, { email: null, courses: c.courses.map(function (x) { return { id: x.id, title: x.title, price: x.price, priceText: x.priceText, access: false }; }), bundle: Object.assign({}, c.bundle, { owned: false }), prototype: true });
  }
})();
