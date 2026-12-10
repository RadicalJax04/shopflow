/* Public preview of the Shopflow site (GitHub Pages has no server).
   Anything that needs an account, a download or a purchase shows a short notice instead of failing. */
(function () {
  var MSG = 'This is a preview of the site. Accounts, downloads and purchases are not open yet.';
  /* what the real server answers for a visitor who is not signed in */
  var SIGNED_OUT = {"email": null, "courses": [{"id": "basics", "title": "ISO 13485 Basics", "price": 0, "priceText": "Free", "access": false}, {"id": "indepth", "title": "ISO 13485 In Depth", "price": 2999, "priceText": "$29.99", "access": false}, {"id": "machinist", "title": "ISO 13485 for Machinists and Operators", "price": 1999, "priceText": "$19.99", "access": false}, {"id": "inspector", "title": "ISO 13485 for Inspectors", "price": 1999, "priceText": "$19.99", "access": false}], "bundle": {"id": "all", "title": "All courses", "price": 4999, "priceText": "$49.99", "owned": false}, "prototype": true};
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opts) {
    if (typeof url === 'string' && url.indexOf('/api/') === 0) {
      var signedOut = url.indexOf('/api/me') === 0;
      var body = signedOut ? JSON.stringify(SIGNED_OUT) : JSON.stringify({ error: MSG });
      return Promise.resolve(new Response(body, { status: signedOut ? 200 : 503, headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch(url, opts);
  };
  function notice() {
    var n = document.getElementById('preview-notice');
    if (!n) {
      n = document.createElement('div');
      n.id = 'preview-notice';
      n.setAttribute('role', 'status');
      n.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:min(92vw,34rem);padding:14px 18px;background:#1F2B3F;color:#EEF2F8;border:1px solid #5CC8FF;border-radius:6px;font:600 15px/1.4 Inter,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45)';
      document.body.appendChild(n);
    }
    n.textContent = MSG;
    n.hidden = false;
    clearTimeout(notice.t);
    notice.t = setTimeout(function () { n.hidden = true; }, 5000);
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-open], [data-product], a[href^="account.html"], a[href^="http://localhost"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    notice();
  }, true);
  document.addEventListener('submit', function (e) {
    e.preventDefault(); e.stopImmediatePropagation();
    notice();
  }, true);
  if (/account\.html$/.test(location.pathname)) location.replace('index.html');
})();
