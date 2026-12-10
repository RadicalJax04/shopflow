/* Shopflow mock: header, reveals, hero card deck, scroll-and-show steps, mock dialogs and forms.
   Scroll position picks the step. Nothing holds or hijacks the scroll. */
(function () {
  var d = document, root = d.documentElement;
  root.classList.add('js');
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var head = $('.head'), prog = $('.progress');

  /* header shadow + reading progress */
  function onScroll() {
    if (head) head.classList.toggle('scrolled', scrollY > 8);
    if (prog) { var max = d.body.scrollHeight - innerHeight; prog.style.setProperty('--p', max > 0 ? Math.min(1, scrollY / max) : 0); }
  }

  /* menu on small screens */
  var mb = $('.menu-btn'), nav = $('.nav');
  if (mb && nav) mb.addEventListener('click', function () { var o = nav.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });

  /* reveal on scroll */
  var rv = $$('[data-rv], .sec-head');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    rv.forEach(function (el) { io.observe(el); });
  } else rv.forEach(function (el) { el.classList.add('in'); });

  /* hero deck: the top card leaves, the next one comes forward */
  var deck = $('.deck');
  if (deck) {
    var cards = $$('.card', deck), dots = $$('.dots i'), top = 0, timer = null, hold = false;
    function lay() {
      cards.forEach(function (c, k) { var pos = (k - top + cards.length) % cards.length; c.dataset.pos = Math.min(pos, 3); c.tabIndex = pos === 0 ? 0 : -1; c.setAttribute('aria-hidden', pos === 0 ? 'false' : 'true'); });
      dots.forEach(function (x, k) { x.classList.toggle('on', k === top); });
    }
    function next() {
      if (hold || d.hidden) return;
      var out = cards[top]; out.dataset.pos = 'out';
      top = (top + 1) % cards.length;
      setTimeout(lay, reduce ? 0 : 420);
    }
    lay();
    timer = setInterval(next, reduce ? 7000 : 4200);
    deck.addEventListener('mouseenter', function () { hold = true; });
    deck.addEventListener('mouseleave', function () { hold = false; });
    deck.addEventListener('focusin', function () { hold = true; });
    deck.addEventListener('focusout', function () { hold = false; });
  }

  /* scroll-and-show */
  var steps = $$('.step'), scenes = $$('.scene'), stage = $('.stage'), rail = $('.rail'), pips = $$('.stage-pips b'), label = $('.stage-bar .s'), cur = -1;
  function narrow() { return matchMedia('(max-width: 68rem)').matches; }
  function setStep(i) {
    if (i === cur) return; cur = i;
    steps.forEach(function (s, k) { s.classList.toggle('on', k === i); s.classList.toggle('done', k < i); });
    scenes.forEach(function (s, k) { s.classList.toggle('on', k === i); });
    pips.forEach(function (p, k) { p.classList.toggle('on', k <= i); });
    if (label) label.textContent = 'Step 0' + (i + 1) + ' / 0' + steps.length;
  }
  function pick() {
    if (!steps.length) return;
    var y = narrow() ? head.offsetHeight + stage.offsetHeight + (innerHeight - head.offsetHeight - stage.offsetHeight) * 0.55 : innerHeight * 0.62, i = 0;
    steps.forEach(function (s, k) { if (s.getBoundingClientRect().top <= y) i = k; });
    setStep(i);
    if (rail) { var n = $('.n', steps[i]), box = steps[0].parentNode.getBoundingClientRect(); rail.style.setProperty('--rail', Math.max(0, n.getBoundingClientRect().top - box.top - 16)); }
  }

  var tick = false;
  addEventListener('scroll', function () { if (tick) return; tick = true; requestAnimationFrame(function () { tick = false; onScroll(); pick(); }); }, { passive: true });
  addEventListener('resize', function () { onScroll(); pick(); });
  onScroll(); pick();

  /* accounts: who is signed in, the header link, and the gate on every free or paid item.
     Anything marked data-open (a download, a purchase, the course) needs a signed-in visitor first. */
  var me = null;
  var meReady = fetch('/api/me', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (u) { me = u && u.email ? u : null; paintAccount(); return me; });
  function paintAccount() {
    var ul = $('.nav ul'); if (!ul) return;
    var li = $('.nav .acct') || d.createElement('li');
    li.className = 'acct';
    li.textContent = '';
    var a = d.createElement('a'); a.href = 'account.html'; a.textContent = me ? 'My account' : 'Sign in';
    if (/account\.html$/.test(location.pathname)) a.setAttribute('aria-current', 'page');
    li.appendChild(a); ul.appendChild(li);
    $$('[data-me]').forEach(function (el) { el.textContent = me ? me.email : ''; });
  }
  function signInFirst(b) {
    var sec = b.closest('[id]');
    /* the course button carries its own address, so signing in lands the visitor in the course itself */
    var back = b.dataset.go || (location.pathname.split('/').pop() || 'index.html') + (sec && sec.id !== 'main' ? '#' + sec.id : '');
    location.href = 'account.html?next=' + encodeURIComponent(back) + (b.dataset.item ? '&for=' + encodeURIComponent(b.dataset.item) : '');
  }
  $$('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () {
      meReady.then(function (u) {
        if (!u) return signInFirst(b);
        if (b.dataset.go) { location.href = b.dataset.go; return; }
        var dlg = d.getElementById(b.dataset.open); if (!dlg) return;
        var t = $('[data-item]', dlg); if (t && b.dataset.item) t.textContent = b.dataset.item;
        var n = $('.note', dlg); if (n) { n.textContent = n.dataset.idle || ''; n.classList.remove('live'); }
        if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      });
    });
  });
  $$('dialog .x').forEach(function (x) { x.addEventListener('click', function () { x.closest('dialog').close(); }); });
  $$('dialog').forEach(function (dlg) { dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); }); });

  /* mock forms: nothing is sent anywhere */
  $$('form[data-mock]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var n = $('.note', f); if (n) { n.textContent = f.dataset.mock; n.classList.add('live'); }
    });
  });

  /* background: an even grid of dots with one slow ripple moving out from the centre.
     Cleared every frame, so nothing builds up. Runs only while the tab is visible. */
  var cv = d.getElementById('flow');
  if (cv && cv.getContext) {
    var cx = cv.getContext('2d'), W, H, pr = Math.min(2, devicePixelRatio || 1), t0 = performance.now(), raf, last = 0, mx = -9999, my = -9999, sx = -9999, sy = -9999, fine = matchMedia('(pointer: fine)').matches;
    function size() { W = cv.width = innerWidth * pr; H = cv.height = innerHeight * pr; }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (now - last < 50) return; last = now;
      var t = (now - t0) / 1000 * (reduce ? 0.5 : 1), gap = 44 * pr, cxm = W / 2, cym = H * 0.42;
      var cols = Math.ceil(W / gap / 2) + 1, rows = Math.ceil(H / gap) + 1, maxd = Math.sqrt(cxm * cxm + H * H);
      cx.clearRect(0, 0, W, H);
      sx += (mx - sx) * 0.12; sy += (my - sy) * 0.12; var R = 230 * pr;
      root.style.setProperty('--mx', ((sx / W) - 0.5).toFixed(3)); root.style.setProperty('--my', ((sy / H) - 0.5).toFixed(3));
      if (glow) glow.style.transform = 'translate(' + (sx / pr) + 'px,' + (sy / pr) + 'px)';
      for (var i = -cols; i <= cols; i++) for (var k = -rows; k <= rows; k++) {
        var x = cxm + i * gap, y = cym + k * gap; if (y < 0 || y > H) continue;
        var dist = Math.sqrt((x - cxm) * (x - cxm) + (y - cym) * (y - cym));
        var w = Math.sin(dist / (150 * pr) - t * 0.55); w = w > 0 ? w * w * w : 0;
        var fade = 1 - dist / maxd;
        var dm = Math.sqrt((x - sx) * (x - sx) + (y - sy) * (y - sy)), near = dm < R ? (1 - dm / R) : 0; near = near * near;
        cx.fillStyle = 'rgba(120,190,255,' + (0.035 + w * 0.16 * fade + near * 0.32).toFixed(3) + ')';
        var r = (0.8 + w * 0.9 + near * 1.1) * pr; cx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    var glow = null;
    if (fine) {
      glow = d.createElement('div'); glow.className = 'cursor-glow'; glow.setAttribute('aria-hidden', 'true'); d.body.appendChild(glow);
      addEventListener('pointermove', function (e) { mx = e.clientX * pr; my = e.clientY * pr; if (sx < -9000) { sx = mx; sy = my; } root.classList.add('has-pointer'); }, { passive: true });
      d.addEventListener('pointerleave', function () { root.classList.remove('has-pointer'); mx = my = -9999; });
    }
    size(); raf = requestAnimationFrame(frame);
    addEventListener('resize', size);
    d.addEventListener('visibilitychange', function () { cancelAnimationFrame(raf); if (!d.hidden) raf = requestAnimationFrame(frame); });
  }

  /* video placeholder */
  var play = $('.play');
  if (play) play.addEventListener('click', function () { var t = $('.v-tag'); if (t) t.textContent = 'No video yet. This is the placeholder.'; });
})();
