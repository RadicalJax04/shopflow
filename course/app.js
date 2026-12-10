'use strict';
/* ISO 13485 Basics (shop course) front end, adapted from the QMS Course engine. No framework. Content comes from the server; progress is saved back to it. */

const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
let course = null;
let P = {};          // progress: { steps, cards, quiz, say, tests, tries }
let subs = {};

// ---- helpers ----
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false || kid === '') continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
// replaceChildren() prints "null" for an empty slot and "[object …]" for an array, so flatten and drop empties first.
const put = (el, ...kids) => { el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== '')); return el; };
const show = (...kids) => { put(main, ...kids.flat().filter(Boolean)); main.scrollTop = 0; scrollTo(0, 0); };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

let toastTimer;
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, err ? 6000 : 2400);
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => STORE.saveProgress(P).catch(() => toast(STORE.saveError, true)), STORE.saveDelay || 250);
  paintChrome();
}

// ---- tiny markdown: headings, paragraphs, lists, quotes, tables, **bold**, *italic*, `code` ----
function inline(text) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(h('strong', { text: t.slice(2, -2) }));
    else if (t.startsWith('`')) out.push(h('code', { text: t.slice(1, -1) }));
    else out.push(h('em', { text: t.slice(1, -1) }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function md(src) {
  const root = h('div', { class: 'prose' });
  const lines = String(src || '').split('\n');
  let i = 0;
  const block = (into, stop) => {
    while (i < lines.length && !(stop && stop(lines[i]))) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      if (/^#{2,3} /.test(line)) { into.append(h(line.startsWith('###') ? 'h3' : 'h2', {}, inline(line.replace(/^#+ /, '')))); i++; continue; }
      if (line.trim().startsWith('```map')) {
        const buf = [];
        i++;
        while (i < lines.length && lines[i].trim() !== '```') { buf.push(lines[i]); i++; }
        i++;
        into.append(mapDiagram(buf));
        continue;
      }
      if (line.trim().startsWith('```diagram')) {
        const buf = [];
        i++;
        while (i < lines.length && lines[i].trim() !== '```') { buf.push(lines[i]); i++; }
        i++;
        into.append(diagram(buf));
        continue;
      }
      if (line.startsWith('> ')) {
        const q = h('blockquote');
        const buf = [];
        while (i < lines.length && lines[i].startsWith('>')) { buf.push(lines[i].replace(/^> ?/, '')); i++; }
        for (const para of buf.join('\n').split(/\n\s*\n/)) q.append(h('p', {}, inline(para.replace(/\n/g, ' '))));
        into.append(q); continue;
      }
      if (/^\|.*\|$/.test(line.trim())) {
        const rows = [];
        while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) { rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim())); i++; }
        const body = rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
        const table = h('table', {}, h('thead', {}, h('tr', {}, body[0].map((c) => h('th', {}, inline(c))))), h('tbody', {}, body.slice(1).map((r) => h('tr', {}, r.map((c) => h('td', {}, inline(c)))))));
        into.append(h('div', { class: 'tblwrap' }, table)); continue;
      }
      if (/^(- |\d+\. )/.test(line)) {
        const ordered = /^\d+\. /.test(line);
        const list = h(ordered ? 'ol' : 'ul');
        while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) {
          let item = lines[i].replace(/^(- |\d+\. )/, ''); i++;
          while (i < lines.length && /^ {2,}\S/.test(lines[i]) && !/^ {2,}(- |\d+\. )/.test(lines[i])) { item += ' ' + lines[i].trim(); i++; }
          list.append(h('li', {}, inline(item)));
        }
        into.append(list); continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{2,3} |> |- |\d+\. |\||```)/.test(lines[i])) { para.push(lines[i].trim()); i++; }
      into.append(h('p', {}, inline(para.join(' '))));
    }
  };
  block(root);
  return root;
}

// ---- diagrams: boxes on a grid, arrows between them ----
// Written inside a lesson as a fenced block:
//   ```diagram
//   cols 3
//   fda  2,1  FDA | regulates makers of finished devices        (id  column,row  Title | smaller text)
//   shop 1,2  Machine shop * | your customer                      (* highlights, ! marks a warning, ~ is faded)
//   fda -> shop : inspects                                        (an arrow, with an optional label; <-> points both ways)
//   caption: One line under the picture.
//   ```
function diagram(lines) {
  const nodes = [];
  const edges = [];
  let cols = 0;
  let caption = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^cols\s+(\d+)/))) { cols = Number(m[1]); continue; }
    if ((m = line.match(/^caption:\s*(.*)$/))) { caption = m[1]; continue; }
    if ((m = line.match(/^(\w+)\s*(<->|->|--)\s*(\w+)(?:\s*:\s*(.*))?$/))) { edges.push({ a: m[1], b: m[3], both: m[2] === '<->', plain: m[2] === '--', label: m[4] || '' }); continue; }
    if ((m = line.match(/^(\w+)\s+(\d+),(\d+)\s+(.*)$/))) {
      let [title, sub] = m[4].split('|').map((x) => x.trim());
      const flag = (title.match(/\s([*!~])$/) || [])[1];
      if (flag) title = title.slice(0, -1).trim();
      nodes.push({ id: m[1], col: Number(m[2]), row: Number(m[3]), title, sub: sub || '', kind: { '*': 'hi', '!': 'warn', '~': 'faint' }[flag] || '' });
    }
  }
  cols = cols || Math.max(1, ...nodes.map((n) => n.col));
  // A labeled arrow between two boxes in the same row needs room for its label between them.
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const flatLabel = edges.some((e) => e.label && byId[e.a] && byId[e.b] && byId[e.a].row === byId[e.b].row);
  const gap = flatLabel ? 'column-gap:124px;' : cols >= 5 ? 'column-gap:34px;' : '';
  const grid = h('div', { class: 'dgm-grid', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr));${gap}` });
  const els = {};
  for (const n of nodes) {
    els[n.id] = h('div', { class: 'dgm-node ' + n.kind, style: `grid-column:${n.col}; grid-row:${n.row}` }, h('b', {}, inline(n.title)), n.sub ? h('span', {}, inline(n.sub)) : null);
    grid.append(els[n.id]);
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'dgm-lines');
  svg.setAttribute('aria-hidden', 'true');
  const labels = h('div', { class: 'dgm-labels' });
  const stage = h('div', { class: 'dgm-stage', style: { 1: 'max-width:340px', 2: 'max-width:640px', 3: 'min-width:540px', 4: 'min-width:700px' }[cols] || 'min-width:740px' }, grid, svg, labels);
  const scroller = h('div', { class: 'dgm-scroll' }, stage);
  const wrap = h('figure', { class: 'dgm' }, h('div', { class: 'dgm-hint' }, 'Swipe sideways to see the whole diagram'), scroller, caption ? h('figcaption', {}, inline(caption)) : null);

  // Where the line from the middle of one box to the middle of another crosses the first box's edge.
  const edgePoint = (r, tx, ty, pad) => {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const sx = dx ? (r.w / 2 + pad) / Math.abs(dx) : Infinity;
    const sy = dy ? (r.h / 2 + pad) / Math.abs(dy) : Infinity;
    const t = Math.min(sx, sy);
    return { x: cx + dx * t, y: cy + dy * t };
  };
  const draw = () => {
    const box = stage.getBoundingClientRect();
    if (!box.width) return;
    wrap.classList.toggle('wide', scroller.scrollWidth > scroller.clientWidth + 4);
    svg.setAttribute('width', box.width); svg.setAttribute('height', box.height);
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    svg.replaceChildren(); labels.replaceChildren();
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }; };
    const head = (p, from) => {
      const ang = Math.atan2(p.y - from.y, p.x - from.x), L = 9, W = 4.5;
      const pts = [[p.x, p.y], [p.x - L * Math.cos(ang) + W * Math.sin(ang), p.y - L * Math.sin(ang) - W * Math.cos(ang)], [p.x - L * Math.cos(ang) - W * Math.sin(ang), p.y - L * Math.sin(ang) + W * Math.cos(ang)]];
      const poly = document.createElementNS(NS, 'polygon');
      poly.setAttribute('points', pts.map((q) => q.join(',')).join(' '));
      svg.append(poly);
    };
    for (const e of edges) {
      if (!els[e.a] || !els[e.b]) continue;
      const A = rect(els[e.a]), B = rect(els[e.b]);
      const p1 = edgePoint(A, B.x + B.w / 2, B.y + B.h / 2, e.both ? 5 : 2);
      const p2 = edgePoint(B, A.x + A.w / 2, A.y + A.h / 2, e.plain ? 2 : 5);
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', p1.x); ln.setAttribute('y1', p1.y); ln.setAttribute('x2', p2.x); ln.setAttribute('y2', p2.y);
      svg.append(ln);
      if (!e.plain) head(p2, p1);
      if (e.both) head(p1, p2);
      if (e.label) {
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const vertical = Math.abs(p1.x - p2.x) < 10, flat = Math.abs(p1.y - p2.y) < 10;
        const lab = h('span', { class: 'dgm-label' + (vertical ? (mx > box.width * 0.6 ? ' lab-side-left' : ' lab-side') : flat ? ' lab-above' : ' lab-on') }, inline(e.label));
        lab.style.left = mx + 'px'; lab.style.top = my + 'px';
        labels.append(lab);
      }
    }
  };
  new ResizeObserver(draw).observe(stage);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  return wrap;
}

// ---- course structure and progress ----
// ---- map: a hand-placed picture of companies, the roles inside them, and the arrows between them ----
// Inside a fenced block opened with three backticks and the word map. Everything is placed by hand on a canvas
// measured in pixels, so arrows can be routed around boxes:
//   size 1290 820
//   box  id x,y WxH Title | smaller text       end the title with * to highlight the box; "head 130" straight after
//                                              the size keeps the title in a left-hand column that wide
//   role box.id x,y WxH Name | what they do    x,y are measured from the box's own corner
//   arrow kind x,y x,y ... : label @ x,y W     kind is path, check or maybe (dashed); the line bends at each point;
//                                              start the label with #3 to number it; @ gives the label's centre and width
//   note x,y W : text        legend x,y        caption: text
//   key path: text           what the legend says for that kind of arrow, when the default wording doesn't fit
//   shift dx,dy              moves everything by that much (to trim empty space without retyping every number)
let mapCount = 0;
function mapDiagram(lines) {
  let W = 1200, H = 800, caption = '', legend = null, shift = null;
  const boxes = {}, arrows = [], notes = [], keys = {};
  const xy = (t) => t.split(',').map(Number);
  for (const raw of lines) {
    const line = raw.trim();
    let m;
    if (!line) continue;
    if ((m = /^size\s+(\d+)\s+(\d+)/.exec(line))) { W = +m[1]; H = +m[2]; }
    else if ((m = /^caption:\s*(.*)$/.exec(line))) caption = m[1];
    else if ((m = /^shift\s+(\S+)/.exec(line))) shift = xy(m[1]);
    else if ((m = /^legend\s+(\S+)/.exec(line))) legend = xy(m[1]);
    else if ((m = /^key\s+(path|check|maybe)\s*:\s*(.*)$/.exec(line))) keys[m[1]] = m[2];
    else if ((m = /^box\s+(\S+)\s+(\S+)\s+(\d+)x(\d+)(?:\s+head\s+(\d+))?\s+(.*)$/.exec(line))) {
      const [x, y] = xy(m[2]);
      let [title, sub] = m[6].split('|').map((t) => t.trim());
      const hi = title.endsWith('*');
      if (hi) title = title.slice(0, -1).trim();
      boxes[m[1]] = { x, y, w: +m[3], h: +m[4], head: m[5] ? +m[5] : null, title, sub, hi, roles: [] };
    } else if ((m = /^role\s+([^.\s]+)\.(\S+)\s+(\S+)\s+(\d+)x(\d+)\s+(.*)$/.exec(line)) && boxes[m[1]]) {
      const [x, y] = xy(m[3]);
      const [name, sub] = m[6].split('|').map((t) => t.trim());
      boxes[m[1]].roles.push({ x, y, w: +m[4], h: +m[5], name, sub });
    } else if ((m = /^arrow\s+(path|check|maybe)\s+([^:]+?)(?:\s*:\s*(.*))?$/.exec(line))) {
      const a = { kind: m[1], pts: m[2].trim().split(/\s+/).map(xy), label: null };
      const lm = m[3] && /^(?:#(\d+)\s+)?(.*?)\s*@\s*(\S+)\s+(\d+)$/.exec(m[3]);
      if (lm) { const [x, y] = xy(lm[3]); a.label = { num: lm[1], text: lm[2], x, y, w: +lm[4] }; }
      arrows.push(a);
    } else if ((m = /^note\s+(\S+)\s+(\d+)\s*:\s*(.*)$/.exec(line))) { const [x, y] = xy(m[1]); notes.push({ x, y, w: +m[2], text: m[3] }); }
  }

  if (shift) {
    const mv = (o) => { o.x += shift[0]; o.y += shift[1]; };
    Object.values(boxes).forEach(mv);
    notes.forEach(mv);
    for (const a of arrows) { a.pts = a.pts.map(([x, y]) => [x + shift[0], y + shift[1]]); if (a.label) mv(a.label); }
    if (legend) legend = [legend[0] + shift[0], legend[1] + shift[1]];
  }

  const id = 'map' + (++mapCount);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = el('svg', { class: 'map-lines', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  const defs = el('defs', {});
  for (const kind of ['path', 'check']) {
    const mk = el('marker', { id: `${id}-${kind}`, markerWidth: 10, markerHeight: 9, refX: 9.5, refY: 4.5, orient: 'auto', markerUnits: 'userSpaceOnUse' });
    mk.append(el('path', { d: 'M0,0 L10,4.5 L0,9 z', class: 'mk ' + kind }));
    defs.append(mk);
  }
  svg.append(defs);
  for (const a of arrows) svg.append(el('polyline', { class: a.kind, points: a.pts.map((p) => p.join(',')).join(' '), 'marker-end': `url(#${id}-${a.kind === 'path' ? 'path' : 'check'})` }));

  const stage = h('div', { class: 'map-stage', style: `width:${W}px;height:${H}px` },
    Object.values(boxes).map((b) => h('div', { class: 'map-box' + (b.hi ? ' hi' : ''), style: `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px` },
      h('div', { class: 'map-head', style: b.head ? `width:${b.head}px` : null }, h('b', {}, inline(b.title)), b.sub ? h('span', {}, inline(b.sub)) : null),
      b.roles.map((r) => h('div', { class: 'map-role', style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` }, h('b', {}, inline(r.name)), r.sub ? h('span', {}, inline(r.sub)) : null)))),
    svg,
    arrows.filter((a) => a.label).map((a) => h('div', { class: 'map-label ' + a.kind, style: `left:${a.label.x}px;top:${a.label.y}px;width:${a.label.w}px` },
      a.label.num ? h('i', { class: 'map-num', text: a.label.num }) : null, inline(a.label.text))),
    notes.map((n) => h('div', { class: 'map-note', style: `left:${n.x}px;top:${n.y}px;width:${n.w}px` }, inline(n.text))),
    legend ? h('div', { class: 'map-key', style: `left:${legend[0]}px;top:${legend[1]}px` },
      arrows.some((a) => a.kind === 'path') ? h('div', {}, h('i', { class: 'path' }), keys.path || 'The part’s path, in order') : null,
      arrows.some((a) => a.kind === 'check') ? h('div', {}, h('i', { class: 'check' }), keys.check || 'Checks, demands or gives permission') : null,
      arrows.some((a) => a.kind === 'maybe') ? h('div', {}, h('i', { class: 'maybe' }), keys.maybe || 'Only in some cases (the label says when)') : null) : null);

  stage.dataset.labelOwners = JSON.stringify(arrows.map((x, i) => (x.label ? i : -1)).filter((i) => i >= 0));   // read by check-maps.js
  // Shrinks to fit the space it is given, down to 70%; below that it stays readable and scrolls sideways.
  const sizer = h('div', { class: 'map-sizer' }, stage);
  const scroller = h('div', { class: 'dgm-scroll' }, sizer);
  const wrap = h('figure', { class: 'dgm map' }, h('div', { class: 'dgm-hint' }, 'Swipe sideways to see the whole picture'), scroller, caption ? h('figcaption', {}, inline(caption)) : null);
  const fit = () => {
    const avail = scroller.clientWidth - 6;
    if (avail <= 0) return;
    const k = Math.max(0.7, Math.min(1, avail / W));
    stage.style.transform = `scale(${k})`;
    sizer.style.width = Math.ceil(W * k) + 'px';
    sizer.style.height = Math.ceil(H * k) + 'px';
    wrap.classList.toggle('wide', W * k > avail + 4);
  };
  new ResizeObserver(fit).observe(scroller);
  return wrap;
}

const STEP_NAMES = { try: 'Try first', read: 'Read', terms: 'Terms', check: 'Check', say: 'Say it' };
function stepsOf(l) {
  return [l.try && 'try', l.read && 'read', l.cards.length && 'terms', l.quiz.length && 'check', l.say.length && 'say'].filter(Boolean);
}
const key = (m, l, s) => `${m.id}/${l.id}${s ? ':' + s : ''}`;
const isDone = (m, l, s) => Boolean(P.steps[key(m, l, s)]);
function markDone(m, l, s, extra) {
  if (!P.steps[key(m, l, s)]) P.steps[key(m, l, s)] = { at: new Date().toISOString(), ...(extra || {}) };
  save();
}
function moduleParts(m) {
  const parts = [];
  for (const l of m.lessons) for (const s of stepsOf(l)) parts.push({ done: isDone(m, l, s), href: `#lesson/${m.id}/${l.id}/${s}`, label: `${l.title}: ${STEP_NAMES[s]}` });
  if (m.assignment) parts.push({ done: Boolean(subs[m.assignment.id]), href: `#assignment/${m.id}`, label: `Assignment: ${m.assignment.title}` });
  if (m.test.length) parts.push({ done: Boolean(P.tests[m.id] && P.tests[m.id].best >= 80), href: `#test/${m.id}`, label: m.final ? 'Final test' : 'Module test' });
  return parts;
}
function nextUp() {
  for (const m of course.modules) {
    if (!m.ready) continue;
    const part = moduleParts(m).find((x) => !x.done);
    if (part) return { m, ...part };
  }
  return null;
}
const allCards = () => course.modules.flatMap((m) => m.lessons.flatMap((l) => l.cards.map((c) => ({ ...c, module: m, lesson: l }))));
const dueCards = () => allCards().filter((c) => P.cards[c.id] && P.cards[c.id].due <= today());
const BOX_DAYS = [0, 1, 3, 7, 14, 30];
function rateCard(id, got) {
  const cur = P.cards[id] || { box: 0, seen: 0 };
  const box = got ? Math.min(5, cur.box + 1) : 1;
  P.cards[id] = { box, seen: cur.seen + 1, due: got ? addDays(BOX_DAYS[box]) : today() };
  save();
}

function paintChrome() {
  if (!course) return;
  const parts = course.modules.filter((m) => m.ready).flatMap(moduleParts);
  const done = parts.filter((x) => x.done).length;
  $('#overall-text').textContent = `${pct(done, parts.length)}% complete`;
  $('#overall-bar').style.width = pct(done, parts.length) + '%';
  const due = dueCards().length;
  $('#nav-due').hidden = !due; $('#nav-due').textContent = due;
  const fresh = Object.entries(subs).filter(([id, s]) => s.feedback && !(P.seenFeedback || {})[id + s.feedbackAt]).length;
  if ($('#nav-fb')) { $('#nav-fb').hidden = !fresh; $('#nav-fb').textContent = fresh; }
}

// ---- pages ----
function bandChip(m) { if (!m.band) return null; return h('span', { class: 'chip ' + (m.band === 'core' ? 'core' : m.band === 'well' ? 'well' : ''), text: course.bands[m.band] || m.band }); }

function moduleRow(m, n) {
  const parts = m.ready ? moduleParts(m) : [];
  const done = parts.filter((x) => x.done).length;
  const inner = [
    h('span', { class: 'n num', text: String(n).padStart(2, '0') }),
    h('span', {}, h('h3', {}, m.title, bandChip(m)), h('span', { class: 'blurb', text: m.blurb })),
    h('span', { class: 'prog' }, m.ready ? [`${done} of ${parts.length} steps`, h('span', { class: 'bar' }, h('span', { style: `width:${pct(done, parts.length)}%` }))] : 'Being written'),
  ];
  return h('li', {}, m.ready ? h('a', { class: 'mod', href: '#module/' + m.id }, inner) : h('div', { class: 'mod soon' }, inner));
}

function pageHome() {
  const next = nextUp();
  const due = dueCards().length;
  show(
    h('div', { class: 'page-head' }, h('h1', { text: course.title }), h('p', { text: course.subtitle })),
    h('div', { class: 'sheet pad next' },
      next ? h('div', {}, h('div', { class: 'eyebrow', text: Object.keys(P.steps).length ? 'Pick up where you left off' : 'Start here' }), h('h2', { text: next.label }), h('p', { class: 'muted', text: `Module: ${next.m.title}` }))
        : h('div', {}, h('div', { class: 'eyebrow', text: 'All caught up' }), h('h2', { text: 'You have finished the course' }), h('p', { class: 'muted', text: 'Your training record is ready to print.' }), h('div', { style: 'margin-top:14px' }, h('a', { class: 'btn', href: '#record' }, 'Open your training record'))),
      h('div', { class: 'row-btns' }, next ? h('a', { class: 'btn', href: next.href }, 'Continue') : null, due ? h('a', { class: 'btn quiet', href: '#cards' }, `Review ${due} card${due === 1 ? '' : 's'}`) : null)),
    h('h2', { text: 'Modules', style: 'margin-bottom:12px' }),
    h('ul', { class: 'mods' }, course.modules.map((m, i) => moduleRow(m, i + 1))));
}

function pageModules() {
  show(h('div', { class: 'page-head' }, h('h1', { text: 'Modules' }),
    h('p', { text: 'In the order to take them. Each one ends with a short test.' })),
    h('ul', { class: 'mods' }, course.modules.map((m, i) => moduleRow(m, i + 1))));
}

function pageModule(id) {
  const m = course.modules.find((x) => x.id === id && x.ready);
  if (!m) return pageHome();
  const n = course.modules.indexOf(m) + 1;
  show(
    h('div', { class: 'page-head' }, h('div', { class: 'crumbs' }, h('a', { href: '#modules' }, 'Modules'), ` / Module ${n}`),
      h('h1', {}, m.title), h('div', {}, bandChip(m), m.minutes ? h('span', { class: 'muted small', text: `  about ${m.minutes} minutes` }) : null),
      h('p', { text: m.why })),
    h('div', { class: 'sheet pad' },
      h('ul', { class: 'lessons' },
        m.lessons.map((l, i) => {
          const steps = stepsOf(l);
          const first = steps.find((s) => !isDone(m, l, s)) || steps[0];
          return h('li', {}, h('div', {}, h('h3', { text: `${i + 1}. ${l.title}` }),
            h('div', { class: 'steps' }, steps.map((s) => h('a', { class: 'step' + (isDone(m, l, s) ? ' done' : ''), href: `#lesson/${m.id}/${l.id}/${s}` }, STEP_NAMES[s])))),
          h('a', { class: 'btn quiet', href: `#lesson/${m.id}/${l.id}/${first}` }, steps.every((s) => isDone(m, l, s)) ? 'Review' : steps.some((s) => isDone(m, l, s)) ? 'Continue' : 'Start'));
        }),
        m.map ? h('li', {}, h('div', {}, h('h3', { text: m.map.title }), h('p', { class: 'muted small', text: 'One picture of every company in this module, the people inside them, and who checks whom.' })),
          h('a', { class: 'btn quiet', href: '#map/' + m.id }, 'Open')) : null,
        m.assignment ? h('li', {}, h('div', {}, h('h3', { text: `Assignment: ${m.assignment.title}` }), h('p', { class: 'muted small', text: subs[m.assignment.id] ? (subs[m.assignment.id].feedback ? `${resultOf(subs[m.assignment.id]).label}. Feedback is ready.` : `Submitted ${day(subs[m.assignment.id].at)}. Waiting for review.`) : 'A short piece of writing, reviewed by Claude.' })),
          h('a', { class: 'btn quiet', href: '#assignment/' + m.id }, subs[m.assignment.id] ? 'Open' : 'Start')) : null,
        m.test.length ? h('li', {}, h('div', {}, h('h3', { text: m.final ? 'Final test' : 'Module test' }), h('p', { class: 'muted small', text: P.tests[m.id] ? `Best score ${P.tests[m.id].best}%. Pass mark 80%.` : `${drawCount(m)} questions. Pass mark 80%.` })),
          h('a', { class: 'btn quiet', href: '#test/' + m.id }, P.tests[m.id] ? 'Retake' : 'Take the test')) : null)));
}

function pageMap(id) {
  const m = course.modules.find((x) => x.id === id && x.ready);
  if (!m || !m.map) return pageModule(id);
  const body = md(m.map.body);
  body.classList.add('full');
  show(h('div', { class: 'page-head' }, h('div', { class: 'crumbs' }, h('a', { href: '#modules' }, 'Modules'), ' / ', h('a', { href: '#module/' + m.id }, m.title)), h('h1', { text: m.map.title })), body);
}

// ---- lesson ----
function pageLesson(mid, lid, step) {
  const m = course.modules.find((x) => x.id === mid && x.ready);
  const l = m && m.lessons.find((x) => x.id === lid);
  if (!l) return pageHome();
  const steps = stepsOf(l);
  if (!steps.includes(step)) step = steps[0];
  const idx = steps.indexOf(step);
  const li = m.lessons.indexOf(l);
  const after = () => {
    if (idx + 1 < steps.length) return { href: `#lesson/${m.id}/${l.id}/${steps[idx + 1]}`, label: `Next: ${STEP_NAMES[steps[idx + 1]]}` };
    if (li + 1 < m.lessons.length) return { href: `#lesson/${m.id}/${m.lessons[li + 1].id}/${stepsOf(m.lessons[li + 1])[0]}`, label: `Next lesson: ${m.lessons[li + 1].title}` };
    return { href: '#module/' + m.id, label: 'Back to the module' };
  };
  const body = h('div', { class: 'fresh' });
  const nextBtn = (label) => { const a = after(); return h('a', { class: 'btn', href: a.href }, label || a.label); };

  // The step tabs must exist before any step is drawn: a finished "Try first" step repaints them straight away.
  const tabs = h('div', { class: 'tabs', id: 'tabs' });
  const paintTabs = () => put(tabs, ...steps.map((s) => h('a', { href: `#lesson/${m.id}/${l.id}/${s}`, class: (s === step ? 'on ' : '') + (isDone(m, l, s) ? 'done' : '') }, STEP_NAMES[s])));
  paintTabs();

  if (step === 'try') {
    const out = h('div');
    const btn = h('button', { class: 'btn', type: 'button' }, 'Review');
    const reveal = () => {
      markDone(m, l, 'try');
      btn.hidden = true;
      put(out, h('div', { class: 'reveal' }, h('h3', { text: 'What to notice' }), md(l.tryAnswer)), h('div', { class: 'after' }, nextBtn()));
      paintTabs();
    };
    btn.onclick = reveal;
    body.append(h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Think it through before you read anything. Nothing is typed and nothing is graded. Decide on your answer, then press Review.' }),
      md(l.try), h('div', { style: 'margin:18px 0' }, btn), out);
    if (isDone(m, l, 'try')) reveal();
  } else if (step === 'read') {
    body.append(md(l.read.replace(/\n(Clauses?: [^\n]+)\n/, '\n\n$1\n\n')), h('div', { class: 'after row-btns' },
      h('button', { class: 'btn', type: 'button', onclick: () => { markDone(m, l, 'read'); go(after().href); } }, isDone(m, l, 'read') ? after().label : 'Done reading')));
  } else if (step === 'terms') {
    body.append(deck(l.cards.map((c) => ({ ...c })), () => { markDone(m, l, 'terms'); paintTabs(); }, () => h('div', { class: 'row-btns' }, nextBtn())));
  } else if (step === 'check') {
    body.append(quiz(l.quiz, (score) => {
      const cur = P.quiz[key(m, l)] || { best: 0, attempts: 0 };
      P.quiz[key(m, l)] = { best: Math.max(cur.best, score), last: score, attempts: cur.attempts + 1 };
      markDone(m, l, 'check'); paintTabs();
    }, () => nextBtn(), 0));
  } else if (step === 'say') {
    body.append(sayDrill(m, l, () => { markDone(m, l, 'say'); paintTabs(); }, () => nextBtn()));
  }

  show(
    h('div', { class: 'page-head' }, h('div', { class: 'crumbs' }, h('a', { href: '#modules' }, 'Modules'), ' / ', h('a', { href: '#module/' + m.id }, m.title), ` / Lesson ${li + 1}`),
      h('h1', { text: l.title })),
    tabs,
    h('div', { class: 'lesson' }, body,
      h('aside', { class: 'rail' },
        h('h3', { text: 'In this lesson' }),
        h('ul', {}, steps.map((s) => h('li', {}, h('b', { text: STEP_NAMES[s] }), ' ', { try: 'a question to chew on first', read: 'the idea in plain words', terms: `${l.cards.length} terms to make stick`, check: `${l.quiz.length} situations`, say: `${l.say.length} to answer out loud` }[s]))),
        l.cards.length && step === 'read' ? [h('h3', { text: 'Terms coming up' }), h('p', { class: 'muted', text: l.cards.slice(0, 8).map((c) => c.term).join(' · ') + (l.cards.length > 8 ? ' …' : '') })] : null)));
}

// One pass through a set of cards. "Again" puts the card back in the pile.
function deck(cards, onFinish, footer) {
  const wrap = h('div', { class: 'deck' });
  let pile = cards.slice();
  let flipped = false;
  const total = pile.length;
  const paint = () => {
    if (!pile.length) {
      onFinish();
      put(wrap, h('div', { class: 'sheet pad' }, h('h2', { text: 'That’s the pile' }),
        h('p', { class: 'muted', style: 'margin:8px 0 20px', text: 'These cards come back on the Flashcards page: tomorrow, then at wider gaps each time you get them right.' }), footer ? footer() : null));
      return;
    }
    const c = pile[0];
    const card = h('div', { class: 'sheet flash', role: 'button', tabindex: '0', onclick: () => { flipped = !flipped; paint(); },
      onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flipped = !flipped; paint(); } } },
      h('div', { class: 'term', text: c.term }),
      flipped ? h('div', { class: 'def' }, inline(c.def)) : h('div', { class: 'hint', text: 'Say what it means, then click to check.' }));
    put(wrap, h('div', { class: 'deck-meta' }, h('span', { text: `${total - pile.length} of ${total} done` }), h('span', { text: 'Space or click flips the card' })), card,
      flipped ? h('div', { class: 'row-btns' },
        h('button', { class: 'btn no', type: 'button', onclick: () => { rateCard(c.id, false); pile.push(pile.shift()); flipped = false; paint(); } }, 'Again'),
        h('button', { class: 'btn', type: 'button', onclick: () => { rateCard(c.id, true); pile.shift(); flipped = false; paint(); } }, 'Got it')) : null);
    card.focus();
  };
  paint();
  return wrap;
}

// Questions one at a time, with the reason after each answer.
function quiz(questions, onFinish, footer, passMark, again) {
  const wrap = h('div', { class: 'q' });
  const order = questions.map((q) => ({ q, opts: q.options.map((text, i) => ({ text, right: i === q.answer })).sort(() => Math.random() - 0.5) }));
  let i = 0;
  let right = 0;
  const missed = [];
  const paint = (picked) => {
    if (i >= order.length) {
      const score = pct(right, order.length);
      onFinish(score);
      const pass = !passMark || score >= passMark;
      put(wrap, h('div', { class: 'sheet pad' }, h('div', { class: 'score num', text: score + '%' }),
        h('p', { style: 'margin:10px 0 6px', text: `${right} of ${order.length} right.` + (passMark ? (pass ? ' Passed.' : ` The pass mark is ${passMark}%.`) : '') }),
        missed.length ? h('div', { style: 'margin:14px 0 20px' }, h('p', { class: 'muted small', text: 'Worth another look:' }), h('ul', { class: 'small' }, missed.map((q) => h('li', { text: q })))) : h('p', { class: 'muted', style: 'margin-bottom:20px', text: 'Clean sheet.' }),
        h('div', { class: 'row-btns' }, footer && pass ? footer() : null, h('button', { class: 'btn quiet', type: 'button', onclick: () => { if (again) again(); else wrap.replaceWith(quiz(questions, onFinish, footer, passMark)); } }, 'Try again'))));
      return;
    }
    const cur = order[i];
    const answered = picked !== undefined;
    put(wrap, 
      h('p', { class: 'muted small', style: 'margin-bottom:10px', text: `Question ${i + 1} of ${order.length}` }),
      h('h2', {}, inline(cur.q.q)),
      h('ul', { class: 'opts' }, cur.opts.map((o, n) => h('li', {}, h('button', { type: 'button', class: 'opt' + (answered ? (o.right ? ' right' : n === picked ? ' wrong' : '') : ''), disabled: answered,
        onclick: () => { if (o.right) right++; else missed.push(cur.q.q); paint(n); } }, inline(o.text))))),
      answered ? h('div', { class: 'why ' + (cur.opts[picked].right ? 'ok' : 'miss') }, h('strong', { text: cur.opts[picked].right ? 'Right. ' : 'Not quite. ' }), inline(cur.q.why)) : null,
      answered ? h('div', { class: 'row-btns', style: 'margin-top:22px' }, h('button', { class: 'btn', type: 'button', id: 'next-q', onclick: () => { i++; paint(); } }, i + 1 < order.length ? 'Next question' : 'See your score')) : null);
    if (answered) $('#next-q').focus();
  };
  paint();
  return wrap;
}

// Someone at a shop says something. Answer out loud, then compare with a good answer and rate yourself.
function sayDrill(m, l, onFinish, footer) {
  const wrap = h('div', { style: 'max-width:820px' });
  let i = 0;
  const paint = (shown) => {
    if (i >= l.say.length) {
      onFinish();
      put(wrap, h('div', { class: 'sheet pad' }, h('h2', { text: 'Done' }), h('p', { class: 'muted', style: 'margin:8px 0 20px', text: 'Anything you rated below "Nailed it" is worth saying out loud again tomorrow.' }), footer()));
      return;
    }
    const s = l.say[i];
    const rate = (r) => { P.say[`${key(m, l)}:${i}`] = r; save(); i++; paint(); };
    put(wrap, 
      h('p', { class: 'muted small', style: 'margin-bottom:14px', text: `${i + 1} of ${l.say.length} · Answer out loud, as if you were on the call. Then check.` }),
      h('div', { class: 'who', text: 'They say' }), h('div', { class: 'quote' }, inline(s.prompt)),
      shown ? [h('div', { class: 'reveal' }, h('h3', { text: 'A good answer' }), md(s.model)),
        h('p', { class: 'muted small', style: 'margin:20px 0 10px', text: 'How close were you?' }),
        h('div', { class: 'row-btns' }, h('button', { class: 'btn no', type: 'button', onclick: () => rate('missed') }, 'Missed it'), h('button', { class: 'btn mid', type: 'button', onclick: () => rate('partly') }, 'Partly'), h('button', { class: 'btn', type: 'button', onclick: () => rate('nailed') }, 'Nailed it'))]
        : h('div', { class: 'row-btns', style: 'margin-top:26px' }, h('button', { class: 'btn', type: 'button', onclick: () => paint(true) }, 'I’ve said my answer. Show a good one')));
  };
  paint();
  return wrap;
}

// Each attempt draws a fresh set from the module's pool, so a retake is not the same test.
const drawCount = (m) => Math.min(m.test.length, m.draw || m.test.length);
function drawTest(m) { return m.test.map((q) => [Math.random(), q]).sort((x, y) => x[0] - y[0]).slice(0, drawCount(m)).map((x) => x[1]); }
function pageTest(mid) {
  const m = course.modules.find((x) => x.id === mid && x.ready);
  if (!m || !m.test.length) return pageHome();
  show(h('div', { class: 'page-head' }, h('div', { class: 'crumbs' }, h('a', { href: '#module/' + m.id }, m.title), m.final ? ' / Final test' : ' / Module test'), h('h1', { text: m.final ? 'Final test' : 'Module test' }),
    h('p', { text: `${drawCount(m)} questions on ${m.final ? 'the whole course' : m.title}, drawn fresh each time. Pass mark 80%. Take it as many times as you like. Your best score counts.` })),
  quiz(drawTest(m), (score) => { const cur = P.tests[m.id] || { best: 0, attempts: 0 }; P.tests[m.id] = { best: Math.max(cur.best, score), last: score, attempts: cur.attempts + 1, lastAt: new Date().toISOString(), passedAt: cur.passedAt || (score >= 80 ? new Date().toISOString() : undefined) }; save(); },
    () => h('a', { class: 'btn', href: allPassed() ? '#record' : '#home' }, allPassed() ? 'Open your training record' : 'Back to the course'), 80, () => route()));
}

function pageCards() {
  const due = dueCards();
  const seen = allCards().filter((c) => P.cards[c.id]);
  const strong = seen.filter((c) => P.cards[c.id].box >= 4).length;
  const head = h('div', { class: 'page-head' }, h('h1', { text: 'Flashcards' }),
    h('p', { text: `${seen.length} cards in play, ${strong} of them solid. Cards come back the next day, then after 3, 7, 14 and 30 days as you keep getting them right.` }));
  if (!seen.length) return show(head, h('div', { class: 'empty', text: 'No cards yet. They join this pile when you do the Terms step of a lesson.' }));
  if (!due.length) return show(head, h('div', { class: 'empty' }, h('p', { text: 'Nothing is due today.' }), h('div', { class: 'row-btns', style: 'margin-top:16px' },
    h('button', { class: 'btn quiet', type: 'button', onclick: () => show(head, deck(seen.sort(() => Math.random() - 0.5).slice(0, 20), () => {}, () => h('a', { class: 'btn', href: '#home' }, 'Back to the course'))) }, 'Practise 20 anyway'))));
  show(head, deck(due.sort(() => Math.random() - 0.5), () => {}, () => h('a', { class: 'btn', href: '#home' }, 'Back to the course')));
}

// Feedback opens with a result line, "@result pass 4.5/6" or "@result not-yet 3/6". Older feedback has none.
// The pass mark is two thirds of the points, rounded up to the nearest half (4 of 6).
function resultOf(s) {
  if (!s || !s.feedback) return null;
  const m = /^@result\s+(pass|not-yet)\s+([\d.]+)\s*\/\s*([\d.]+)[ \t]*\n?/.exec(s.feedback);
  if (!m) return { pass: null, label: 'Feedback ready', body: s.feedback };
  const pass = m[1] === 'pass';
  return { pass, score: m[2], of: m[3], mark: Math.ceil(Number(m[3]) * 4 / 3) / 2, label: `${pass ? 'Passed' : 'Not passed yet'}: ${m[2]} of ${m[3]}`, body: s.feedback.slice(m[0].length) };
}
const resultChip = (s) => { const r = resultOf(s); return r ? { cls: r.pass === false ? 'warn' : 'good', text: r.label } : s ? { cls: 'warn', text: 'Waiting for review' } : { cls: '', text: 'Not started' }; };

function pageAssignments() {
  const list = course.modules.filter((m) => m.ready && m.assignment);
  show(h('div', { class: 'page-head' }, h('h1', { text: 'Assignments' }),
    h('p', { text: 'Short pieces of writing. Submit one, then tell Claude “grade my assignments” in a session. The feedback shows up here.' })),
  list.length ? h('ul', { class: 'asg' }, list.map((m) => {
    const s = subs[m.assignment.id];
    return h('li', {}, h('a', { href: '#assignment/' + m.id }, h('span', {}, h('h3', { text: m.assignment.title }), h('span', { class: 'muted small', text: m.title })),
      h('span', { class: 'chip ' + resultChip(s).cls, text: resultChip(s).text })));
  })) : h('div', { class: 'empty', text: 'No assignments yet.' }));
}

function pageAssignment(mid) {
  const m = course.modules.find((x) => x.id === mid && x.ready);
  if (!m || !m.assignment) return pageAssignments();
  const a = m.assignment;
  const s = subs[a.id];
  const r = resultOf(s);
  if (s && s.feedback) { P.seenFeedback = P.seenFeedback || {}; P.seenFeedback[a.id + s.feedbackAt] = true; save(); }
  const box = h('textarea', { id: 'asg-box', rows: 14, 'aria-label': 'Your answer', placeholder: 'Write it the way you would say it.' });
  box.value = s ? s.text : (P.drafts || {})[a.id] || '';
  box.addEventListener('input', () => { P.drafts = P.drafts || {}; P.drafts[a.id] = box.value; save(); });
  const submit = async () => {
    try { subs = await STORE.submit({ id: a.id, text: box.value, title: a.title }); toast('Submitted'); pageAssignment(mid); paintChrome(); }
    catch (e) { toast(e.message, true); }
  };
  show(
    h('div', { class: 'page-head' }, h('div', { class: 'crumbs' }, h('a', { href: '#assignments' }, 'Assignments'), ' / ', h('a', { href: '#module/' + m.id }, m.title)), h('h1', { text: a.title })),
    h('div', { class: 'lesson' },
      h('div', { class: 'fresh' }, md(a.prompt),
        h('div', { style: 'margin:22px 0 16px; max-width:80ch' }, box),
        h('div', { class: 'row-btns' }, h('button', { class: 'btn', type: 'button', onclick: submit }, s ? 'Submit a new version' : 'Submit'),
          s ? h('span', { class: 'muted small', text: `Last submitted ${day(s.at)}${s.history && s.history.length ? `, version ${s.history.length + 1}` : ''}` }) : null),
        s && s.feedback ? h('div', { class: 'reveal' + (r.pass === false ? ' notyet' : ''), style: 'max-width:80ch' }, h('h3', { text: r.pass === null ? `Feedback (${day(s.feedbackAt)})` : r.label }),
            r.pass === null ? null : h('p', { class: 'muted small', style: 'margin-bottom:12px', text: `Pass mark: ${r.mark} of ${r.of}. Reviewed ${day(s.feedbackAt)}.` }), md(r.body))
          : s ? h('p', { class: 'muted', style: 'margin-top:20px', text: 'Waiting for review. In a Claude session, say “grade my assignments”.' }) : null),
      h('aside', { class: 'rail' }, h('h3', { text: 'What a good answer does' }), h('ul', {}, a.rubric.map((r) => h('li', {}, inline(r)))))));
}

function pageGrades() {
  const ready = course.modules.filter((m) => m.ready);
  show(h('div', { class: 'page-head' }, h('h1', { text: 'Scores' }), h('p', { text: 'Your best score on each lesson check and each module test.' })),
    ready.map((m) => h('div', { class: 'sheet pad', style: 'margin-bottom:34px' }, h('h2', { style: 'margin-bottom:10px' }, m.title),
      m.lessons.length ? h('div', { class: 'tblwrap' }, h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, ['Lesson', 'Steps done', 'Check'].map((t) => h('th', { text: t })))),
        h('tbody', {}, m.lessons.map((l) => { const st = stepsOf(l); return h('tr', {}, h('td', {}, h('a', { href: `#lesson/${m.id}/${l.id}/${st[0]}` }, l.title)),
          h('td', { class: 'num', text: `${st.filter((s) => isDone(m, l, s)).length} of ${st.length}` }),
          h('td', { class: 'num', text: P.quiz[key(m, l)] ? P.quiz[key(m, l)].best + '%' : '–' })); })))) : null,
      h('p', { style: 'margin-top:14px' }, m.test.length ? `${m.final ? 'Final test' : 'Module test'}: ${P.tests[m.id] ? P.tests[m.id].best + '% best of ' + P.tests[m.id].attempts : 'not taken'}.` : ''))));
}

// ---- training record: the evidence a shop files for this person ----
const testMods = () => course.modules.filter((m) => m.ready && m.test.length);
const allPassed = () => testMods().length > 0 && testMods().every((m) => P.tests[m.id] && P.tests[m.id].best >= 80);
const fullDay = (x) => new Date(x).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
function pageRecord() {
  P.learner = P.learner || { name: '', role: '' };
  const done = allPassed();
  const mods = testMods();
  const dates = mods.map((m) => P.tests[m.id] && P.tests[m.id].passedAt).filter(Boolean).sort();
  const field = (k, label, ph) => { const i = h('input', { type: 'text', value: P.learner[k] || '', placeholder: ph, 'aria-label': label }); i.addEventListener('input', () => { P.learner[k] = i.value; save(); $('#rec-' + k).textContent = i.value || '________________'; }); return h('label', { class: 'recfield' }, h('span', { class: 'muted small', text: label }), i); };
  show(h('div', { class: 'page-head noprint' }, h('h1', { text: 'Training record' }),
      h('p', { text: 'One page your shop can file as the record of this training. It fills in as you pass each test.' }),
      h('div', { class: 'recfields' }, field('name', 'Your name', 'First and last name'), field('role', 'Your job', 'For example: machinist')),
      h('div', { class: 'row-btns', style: 'margin-top:16px' }, h('button', { class: 'btn', type: 'button', onclick: () => window.print(), disabled: !done }, 'Print or save as PDF'),
        done ? null : h('span', { class: 'muted small', text: 'Printing opens once every test is passed.' }))),
    h('div', { class: 'sheet pad record' },
      h('div', { class: 'eyebrow', text: 'Training record' }),
      h('h2', { text: course.title }),
      h('p', { class: 'muted', text: course.recordLine || '' }),
      h('table', { class: 'plain rectop' }, h('tbody', {},
        h('tr', {}, h('th', { text: 'Name' }), h('td', { id: 'rec-name', text: P.learner.name || '________________' })),
        h('tr', {}, h('th', { text: 'Job' }), h('td', { id: 'rec-role', text: P.learner.role || '________________' })),
        h('tr', {}, h('th', { text: 'Status' }), h('td', {}, h('span', { class: 'chip ' + (done ? 'good' : 'warn'), text: done ? 'Complete' : 'In progress' }))),
        h('tr', {}, h('th', { text: 'Completed on' }), h('td', { text: done && dates.length ? fullDay(dates[dates.length - 1]) : 'Not yet' })))),
      h('div', { class: 'tblwrap' }, h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, ['Part of the course', 'Best score', 'Attempts', 'Passed on'].map((t) => h('th', { text: t })))),
        h('tbody', {}, mods.map((m) => { const t = P.tests[m.id]; return h('tr', {}, h('td', { text: (m.final ? 'Final test: ' : 'Module test: ') + m.title }),
          h('td', { class: 'num', text: t ? t.best + '%' : '–' }), h('td', { class: 'num', text: t ? String(t.attempts) : '–' }),
          h('td', { text: t && t.best >= 80 ? (t.passedAt ? fullDay(t.passedAt) : 'Passed') : 'Not yet' })); })))),
      h('p', { class: 'small muted', style: 'margin-top:16px', text: 'Pass mark on every test: 80%. Each test is multiple choice, with questions drawn at random from a larger pool on every attempt.' }),
      h('div', { class: 'signs' }, h('div', {}, h('span', {}), 'Employee signature and date'), h('div', {}, h('span', {}), 'Reviewed by (name, signature, date)')),
      h('p', { class: 'small muted', style: 'margin-top:18px', text: 'This record shows that the person named completed this course and passed its tests. It does not certify a person or a company to any standard. Training on the shop\'s own procedures is recorded separately by the shop.' })));
}

function pageGlossary() {
  const input = h('input', { type: 'search', id: 'gl-q', placeholder: 'Search terms', 'aria-label': 'Search terms' });
  const list = h('ul', { class: 'gloss' });
  const paint = () => {
    const q = input.value.toLowerCase().trim();
    const cards = allCards().filter((c) => !q || (c.term + ' ' + c.def).toLowerCase().includes(q)).sort((a, b) => a.term.localeCompare(b.term));
    put(list, ...(cards.length ? cards.map((c) => h('li', {}, h('b', { text: c.term }), h('br'), inline(c.def), h('br'), h('span', { class: 'muted small', text: c.module.title }))) : [h('li', { class: 'muted', text: 'No term matches.' })]));
  };
  input.addEventListener('input', paint);
  show(h('div', { class: 'page-head' }, h('h1', { text: 'Glossary' }), h('p', { text: 'Every term from the lessons written so far. Use it as a look-up; the flashcards are for making them stick.' }), h('div', {}, input)), list);
  paint();
}

// ---- routing ----
// The current page is kept in ROUTE, not in the address bar, so the same code works inside claude.ai (which
// only passes simple #names through) and on this computer.
let ROUTE = '';
function route() {
  const [page, a, b, c] = ROUTE.split('/');
  const nav = { module: 'modules', lesson: 'modules', test: 'modules', map: 'modules', assignment: 'assignments' }[page] || page || 'home';
  document.querySelectorAll('#nav a').forEach((el) => el.classList.toggle('on', el.dataset.nav === nav));
  if (page === 'modules') pageModules();
  else if (page === 'module') pageModule(a);
  else if (page === 'lesson') pageLesson(a, b, c);
  else if (page === 'map') pageMap(a);
  else if (page === 'test') pageTest(a);
  else if (page === 'cards') pageCards();
  else if (page === 'assignments') pageAssignments();
  else if (page === 'assignment') pageAssignment(a);
  else if (page === 'grades') pageGrades();
  else if (page === 'record') pageRecord();
  else if (page === 'glossary') pageGlossary();
  else pageHome();
  paintChrome();
}
function go(to) {
  ROUTE = String(to || '').replace(/^#/, '');
  try { history.pushState({ r: ROUTE }, '', STORE.name === 'local' ? '#' + ROUTE : undefined); } catch (e) { /* no history here: fine */ }
  try { localStorage.setItem('course-route', ROUTE); } catch (e) { /* fine without it */ }
  route();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a || e.defaultPrevented) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
addEventListener('popstate', (e) => { ROUTE = e.state && typeof e.state.r === 'string' ? e.state.r : location.hash.replace(/^#/, ''); route(); });

if ($('#theme-btn')) {
  const themeNow = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const paintTheme = () => { $('#theme-btn').textContent = themeNow() === 'dark' ? 'Light' : 'Dark'; };
  $('#theme-btn').addEventListener('click', () => {
    const next = themeNow() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('course-theme', next); } catch (e) { /* fine without it */ }
    paintTheme();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintTheme);
  paintTheme();
}

// ---- progress from two devices: keep everything either one has done ----
function mergeProgress(mine, theirs) {
  const a = mine || {}, b = theirs || {};
  const best = (x = {}, y = {}) => {
    const out = {};
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const p = x[k], q = y[k];
      if (!p || !q) { out[k] = p || q; continue; }
      const more = (q.attempts || 0) > (p.attempts || 0) ? q : p;
      out[k] = { best: Math.max(p.best || 0, q.best || 0), last: more.last, attempts: Math.max(p.attempts || 0, q.attempts || 0), lastAt: more.lastAt, passedAt: [p.passedAt, q.passedAt].filter(Boolean).sort()[0] };
    }
    return out;
  };
  const text = (x = {}, y = {}) => { const out = { ...y }; for (const [k, v] of Object.entries(x)) if (v || !(k in out)) out[k] = v; return out; };
  const cards = {};
  for (const k of new Set([...Object.keys(a.cards || {}), ...Object.keys(b.cards || {})])) {
    const p = (a.cards || {})[k], q = (b.cards || {})[k];
    cards[k] = !p ? q : !q ? p : (q.seen || 0) > (p.seen || 0) ? q : p;
  }
  return {
    steps: { ...(b.steps || {}), ...(a.steps || {}) },
    cards,
    quiz: best(a.quiz, b.quiz),
    tests: best(a.tests, b.tests),
    say: { ...(b.say || {}), ...(a.say || {}) },
    tries: text(a.tries, b.tries),
    drafts: text(a.drafts, b.drafts),
    seenFeedback: { ...(b.seenFeedback || {}), ...(a.seenFeedback || {}) },
    learner: { ...(b.learner || {}), ...(a.learner || {}) },
  };
}
// The same content always gives the same text, whatever order the keys were added in.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

(async function start() {
  let data;
  try { data = await STORE.load(); } catch (e) { main.textContent = STORE.loadError; return; }
  course = data.course;
  document.title = course.title; if ($('.brand')) $('.brand').textContent = course.title;
  subs = data.subs || {};
  P = mergeProgress(data.progress, {});
  if (data.notice) $('.shell').before(h('div', { class: 'notice', role: 'status', text: data.notice }));
  let first = location.hash.replace(/^#/, '');
  if (!first) { try { first = localStorage.getItem('course-route') || ''; } catch (e) { first = ''; } }
  ROUTE = first;
  route();
  // New modules, feedback, and progress made on another device show up without a reload.
  STORE.watch((change) => {
    const readyBefore = course.modules.filter((m) => m.ready).length;
    const fbBefore = Object.values(subs).filter((x) => x.feedback).length;
    if (change.course) course = change.course;
    if (change.subs) subs = change.subs;
    let moved = false;
    if (change.progress) {
      const merged = mergeProgress(P, change.progress);
      moved = canon(merged) !== canon(P);
      P = merged;
      if (canon(merged) !== canon(mergeProgress(change.progress, {}))) save();   // this device had something the other lacked
    }
    const grew = course.modules.filter((m) => m.ready).length !== readyBefore;
    const fb = Object.values(subs).filter((x) => x.feedback).length !== fbBefore;
    paintChrome();
    if (grew) toast('A new module is ready');
    if (fb) toast('Feedback on an assignment is ready');
    if (moved) toast('Caught up with your other device');
    if ((grew || fb || moved) && ['', 'home', 'modules', 'module', 'assignments', 'grades', 'cards'].includes(ROUTE.split('/')[0])) route();
  });
})();
