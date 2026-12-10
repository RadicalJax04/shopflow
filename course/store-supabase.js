'use strict';
/* Where the course keeps its data on the public site (GitHub Pages): Supabase, read and written in the browser with
   the signed-in person's own session (shared with the Shopflow pages: same site, same supabase client).
   Which course: course/index.html?c=<id>. The course itself is a private file in storage,
   course-content/<id>/course.json, which the database only lets someone download if they may open that course.
   Progress is one row per person per course in course_progress, guarded the same way.
   The shop courses have no assignments, so there are no submissions here. */
const STORE = (() => {
  const ID = (new URLSearchParams(location.search).get('c') || '').toLowerCase();
  const KNOWN = { basics: 'ISO 13485 Basics', indepth: 'ISO 13485 In Depth', machinist: 'ISO 13485 for Machinists and Operators', inspector: 'ISO 13485 for Inspectors' };
  const here = `course/index.html?c=${ID}`;
  let sb = null, user = null;

  // A plain page instead of the course (not signed in, not bought, unknown course), and stop there.
  function stop(title, text, linkText, href) {
    const main = document.getElementById('main');
    main.replaceChildren();
    const box = document.createElement('div'); box.className = 'page-head';
    const h = document.createElement('h1'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    const a = document.createElement('a'); a.className = 'btn'; a.href = href; a.textContent = linkText;
    box.append(h, p, a); main.append(box);
    return new Promise(() => {});
  }
  const signIn = () => stop(KNOWN[ID], 'Sign in to your Shopflow account to open this course.', 'Sign in',
    `../account.html?next=${encodeURIComponent(here)}&for=${encodeURIComponent(KNOWN[ID])}`);
  const buy = () => stop(KNOWN[ID], 'Your shop does not have this course yet. One purchase covers you and up to five more people.', 'See the course',
    `../resources.html?locked=${ID}#courses`);

  async function progress() {
    const r = await sb.from('course_progress').select('data').eq('course_id', ID).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data && r.data.data) || {};
  }

  return {
    name: 'supabase',
    saveDelay: 1500,
    saveError: 'Could not save your progress. Check your connection; it will try again on your next step.',
    loadError: 'The course could not load. Check your connection and reload the page.',
    async load() {
      if (!KNOWN[ID]) return stop('Course not found', 'That link does not point to one of our courses.', 'See the courses', '../resources.html#courses');
      sb = await window.SF_SB;
      const { data } = await sb.auth.getSession();
      if (!data || !data.session) return signIn();
      const u = await sb.auth.getUser();
      if (!u.data || !u.data.user) { if (u.error && (!u.error.status || u.error.status >= 500)) throw u.error; return signIn(); }
      user = u.data.user;
      const acc = await sb.rpc('has_access', { p_product: ID });
      if (acc.error) throw new Error(acc.error.message);
      if (acc.data !== true) return buy();
      const file = await sb.storage.from('course-content').download(`${ID}/course.json`);
      if (file.error) throw file.error;
      const course = JSON.parse(await file.data.text());
      document.getElementById('acct-email').textContent = user.email;
      document.getElementById('acct').hidden = false;
      return { course, progress: await progress(), subs: {} };
    },
    async saveProgress(P) {
      const r = await sb.from('course_progress').upsert({ user_id: user.id, course_id: ID, data: P }, { onConflict: 'user_id,course_id' });
      if (r.error) throw new Error(r.error.message);
      return { ok: true };
    },
    submit: async () => { throw new Error('This course has no assignments to submit.'); },
    // Progress made on another device shows up without a reload.
    watch(cb) {
      setInterval(async () => {
        if (document.hidden) return;
        try { cb({ progress: await progress() }); } catch (e) { /* try again next time */ }
      }, 60000);
    },
  };
})();
