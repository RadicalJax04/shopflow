/* Shopflow on GitHub Pages: the one Supabase client every page shares.
   Loads supabase-js from jsDelivr at an exact version, checked with a Subresource Integrity hash, and creates the
   client with the PKCE flow and the project's publishable key (safe in a browser: every table has row level
   security). The session lives in this site's localStorage, so the site pages and the course viewer at course/
   (same origin) share it. Use:  SF_SB.then(function (sb) { ... })  */
(function () {
  var SB_URL = 'https://pcoyxeodmykbzfbtltcd.supabase.co';
  var SB_KEY = 'sb_publishable_qKLm9X7XyfrlweRLyjegSQ_MzLsB3Sn';
  var LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
  var LIB_SRI = 'sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ';

  window.SF_SB = window.SF_SB || new Promise(function (resolve, reject) {
    function make() {
      resolve(window.supabase.createClient(SB_URL, SB_KEY, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: false,   // the account page finishes email links itself (exchangeCodeForSession)
          persistSession: true,
          autoRefreshToken: true
        }
      }));
    }
    if (window.supabase && window.supabase.createClient) return make();
    var s = document.createElement('script');
    s.src = LIB; s.integrity = LIB_SRI; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
    s.onload = make;
    s.onerror = function () { reject(new Error('The account service could not load.')); };
    (document.head || document.documentElement).appendChild(s);
  });
  window.SF_SB.catch(function () { /* each caller shows its own plain message */ });
})();
