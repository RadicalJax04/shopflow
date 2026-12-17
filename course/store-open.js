'use strict';
/* Where the course keeps its data while the courses are OPEN TO EVERYONE (no account; OPEN_ACCESS=1 in build.sh).
   The course is a plain file next to this one, content/<id>.json, so it opens even when Supabase is down.
   Progress is kept in this browser (localStorage), one entry per course.
   Someone who is still signed in from before also gets the progress saved on their account, and keeps saving to it,
   but only as an extra: if the account service does not answer, the course carries on without it. */
const STORE = (() => {
  const ID = (new URLSearchParams(location.search).get('c') || '').toLowerCase();
  const KNOWN = ['basics', 'indepth', 'machinist', 'inspector'];
  const KEY = `shopflow-progress-${ID}`;
  let sb = null, user = null;   // set only when a signed-in account answers

  const readLocal = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };

  function notFound() {
    const main = document.getElementById('main');
    main.replaceChildren();
    const box = document.createElement('div'); box.className = 'page-head';
    const h = document.createElement('h1'); h.textContent = 'Course not found';
    const p = document.createElement('p'); p.textContent = 'That link does not point to one of our courses.';
    const a = document.createElement('a'); a.className = 'btn'; a.href = '../resources.html#courses'; a.textContent = 'See the courses';
    box.append(h, p, a); main.append(box);
    return new Promise(() => {});
  }

  // The progress on the person's account, if this browser is still signed in. Never throws.
  async function accountProgress() {
    try {
      if (!Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k))) return null;
      await new Promise((ok, no) => {
        const s = document.createElement('script'); s.src = '../assets/sb-client.js'; s.onload = ok; s.onerror = no; document.head.append(s);
      });
      const client = await window.SF_SB;
      const { data } = await client.auth.getUser();
      if (!data || !data.user) return null;
      const r = await client.from('course_progress').select('data').eq('course_id', ID).maybeSingle();
      if (r.error) return null;
      sb = client; user = data.user;
      return (r.data && r.data.data) || {};
    } catch (e) { return null; }
  }

  return {
    name: 'open',
    saveDelay: 400,
    saveError: 'Could not save your progress. This browser is not letting the page store anything (a private window, perhaps).',
    loadError: 'The course could not load. Check your connection and reload the page.',
    async load() {
      if (!KNOWN.includes(ID)) return notFound();
      const res = await fetch(`content/${ID}.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error('course file: ' + res.status);
      const course = await res.json();
      document.getElementById('acct').hidden = false;
      return { course, progress: readLocal(), subs: {} };
    },
    async saveProgress(P) {
      localStorage.setItem(KEY, JSON.stringify(P));
      if (user) sb.from('course_progress').upsert({ user_id: user.id, course_id: ID, data: P }, { onConflict: 'user_id,course_id' }).then(() => {}, () => {});
      return { ok: true };
    },
    submit: async () => { throw new Error('This course has no assignments to submit.'); },
    watch(cb) {
      // the same course open in another tab
      addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) cb({ progress: readLocal() }); });
      accountProgress().then((p) => { if (p) cb({ progress: p }); });
    },
  };
})();
