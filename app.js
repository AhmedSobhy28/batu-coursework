/* Coursework — a study desk for one term.
   Everything is client-side: data.json in, localStorage for state. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const BUILD = (() => {
    const src = (document.currentScript && document.currentScript.src) || '';
    const m = src.match(/[?&]v=([^&]+)/);
    return m ? m[1] : 'dev';
  })();
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');

  const KINDS = {
    lecture: { label: 'Lecture', varName: '--k-lecture' },
    sheet: { label: 'Sheet', varName: '--k-sheet' },
    tutorial: { label: 'Tutorial', varName: '--k-tutorial' },
    assignment: { label: 'Assignment', varName: '--k-assign' },
    link: { label: 'Watch', plural: 'Links', varName: '--k-link' }
  };
  const isFile = (f) => f.kind !== 'link';

  const QUOTES = [
    'Small steps, repeated.',
    'Read one more page than you planned.',
    'Understanding beats memorising.',
    'Start before you feel ready.',
    'Do the sheet the same day as the lecture.',
    'Confusion is what learning feels like.',
    'One file at a time.',
    'The week you are in is the only one that matters.',
    'Twenty minutes counts.',
    'Finish the lecture before the next one lands.',
    'You are allowed to go slowly.',
    'The work is the shortcut.'
  ];

  let firstPaint = true;

  const state = {
    data: null,
    done: new Set(LS.get('cw.done', [])),
    collapsed: new Set(LS.get('cw.collapsed', [])),
    seen: LS.get('cw.seen', null),
    filter: 'all',
    ext: 'all',
    doneFilter: 'all',
    sort: 'order',
    query: '',
    focusWeek: null,
    sel: -1,
    route: { name: 'home' },
    newGroups: [],
    fileIndex: new Map()
  };

  /* ------------------------------------------------------------
     Data helpers
     ------------------------------------------------------------ */
  function courseFiles(c) {
    const out = [];
    for (const w of c.weeks) for (const f of w.files) out.push({ f, w, c });
    return out;
  }
  function courseProgress(c) {
    let total = 0, done = 0, links = 0;
    for (const w of c.weeks) for (const f of w.files) {
      if (!isFile(f)) { links++; continue; }
      total++; if (state.done.has(f.id)) done++;
    }
    return { total, done, links, pct: total ? Math.round((done / total) * 100) : 0 };
  }
  function weekProgress(w) {
    let done = 0, total = 0, links = 0;
    for (const f of w.files) {
      if (!isFile(f)) { links++; continue; }
      total++; if (state.done.has(f.id)) done++;
    }
    return { total, done, links, pct: total ? Math.round((done / total) * 100) : 0 };
  }
  function kindSummary(w) {
    const counts = {};
    for (const f of w.files) { if (!isFile(f)) continue; counts[f.kind] = (counts[f.kind] || 0) + 1; }
    return Object.entries(counts)
      .map(([k, n]) => `${n} ${n === 1 ? KINDS[k].label.toLowerCase() : KINDS[k].label.toLowerCase() + 's'}`)
      .join(' · ');
  }
  /* the week's counts, wrapped so a line never breaks inside "2 assignments" */
  function kindSummaryHTML(w) {
    const counts = {};
    for (const f of w.files) { if (!isFile(f)) continue; counts[f.kind] = (counts[f.kind] || 0) + 1; }
    return Object.entries(counts)
      .map(([k, n]) => `<span class="kb">${n} ${n === 1 ? KINDS[k].label.toLowerCase() : KINDS[k].label.toLowerCase() + 's'}</span>`)
      .join('<span class="kd"> \u00b7 </span>');
  }
  function kindLabel(k) { return (KINDS[k] || { label: 'File' }).label; }
  function kindVar(k) { return (KINDS[k] || { varName: '--k-other' }).varName; }

  /* ------------------------------------------------------------
     Theme
     ------------------------------------------------------------ */
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resolvedTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }
  function applyTheme(mode) {
    const dark = media.matches;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.dataset.theme = mode === 'auto' ? (dark ? 'dark' : 'light') : mode;
    const btn = $('#themeToggle');
    if (btn) {
      const next = resolvedTheme() === 'dark' ? 'light' : 'dark';
      const label = `Switch to ${next} theme`;
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
    try { localStorage.setItem('cw.theme', mode); } catch {}
    if (aura.el) auraTheme();
  }
  function toggleTheme() {
    const next = resolvedTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  }
  function currentMode() { return document.documentElement.dataset.themeMode || 'auto'; }
  media.addEventListener('change', () => { if (currentMode() === 'auto') applyTheme('auto'); });

  /* ------------------------------------------------------------
     Quotes
     ------------------------------------------------------------ */
  let quoteIdx = Math.floor(Math.random() * QUOTES.length);
  function rotateQuote() {
    const el = $('#quoteText');
    if (!el) return;
    el.classList.add('out');
    setTimeout(() => {
      quoteIdx = (quoteIdx + 1) % QUOTES.length;
      el.textContent = QUOTES[quoteIdx];
      el.classList.remove('out');
    }, 460);
  }
  function startQuotes() {
    const el = $('#quoteText');
    if (el) el.textContent = QUOTES[quoteIdx];
    setInterval(rotateQuote, 9000);
  }

  /* ------------------------------------------------------------
     Toast
     ------------------------------------------------------------ */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add('in'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.remove('in');
      setTimeout(() => { t.hidden = true; }, 220);
    }, 2200);
  }

  function bump(sel) {
    const el = $(sel);
    if (!el || reduced()) return;
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
    setTimeout(() => el.classList.remove('bump'), 620);
  }

  /* ------------------------------------------------------------
     The room: living background, spine, cursor, peek, celebration
     ------------------------------------------------------------ */
  const aura = { el: null, ctx: null, w: 0, h: 0, raf: 0, px: 0.5, py: 0.32, tx: 0.5, ty: 0.32, col: [] };

  function hexRGB(hex) {
    const m = String(hex).trim().replace('#', '');
    if (m.length === 3) return `${parseInt(m[0] + m[0], 16)},${parseInt(m[1] + m[1], 16)},${parseInt(m[2] + m[2], 16)}`;
    if (m.length >= 6) return `${parseInt(m.slice(0, 2), 16)},${parseInt(m.slice(2, 4), 16)},${parseInt(m.slice(4, 6), 16)}`;
    return '29,91,70';
  }
  function auraColors() {
    const cs = getComputedStyle(document.documentElement);
    aura.col = ['--accent', '--k-sheet', '--k-tutorial'].map(n => hexRGB(cs.getPropertyValue(n)));
  }
  function auraResize() {
    if (!aura.el) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const scale = 0.32 * dpr;
    aura.w = Math.max(1, Math.round(window.innerWidth * scale));
    aura.h = Math.max(1, Math.round(window.innerHeight * scale));
    aura.el.width = aura.w; aura.el.height = aura.h;
    auraColors();
  }
  function drawAura(t) {
    const c = aura.ctx;
    if (!c) return;
    const w = aura.w, h = aura.h;
    c.clearRect(0, 0, w, h);
    const sc = (window.scrollY || 0) * 0.0007;
    const breathe = 1 + Math.sin(t * 0.4) * 0.06;
    const boost = 1 + (aura.boost || 0) * 0.55;
    const blobs = [
      [0.20 + Math.sin(t * 0.055) * 0.08, 0.10 + Math.cos(t * 0.043) * 0.06 + sc * 0.5, 0.30 * breathe, 0.235],
      [aura.px, aura.py + sc * 0.3, 0.26, 0.210],
      [0.86 + Math.cos(t * 0.037) * 0.07, 0.66 + Math.sin(t * 0.048) * 0.07 - sc * 0.42, 0.28, 0.160],
      [0.52 + Math.sin(t * 0.021 + 1.7) * 0.2, 1.06 + sc * 0.18, 0.34, 0.130]
    ];
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const col = aura.col[i] || aura.col[0] || '29,91,70';
      const r = Math.max(1, b[2] * Math.max(w, h));
      const g = c.createRadialGradient(b[0] * w, b[1] * h, 0, b[0] * w, b[1] * h, r);
      const a = Math.min(0.42, b[3] * boost);
      g.addColorStop(0, `rgba(${col},${a})`);
      g.addColorStop(0.5, `rgba(${col},${a * 0.5})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
  }
  function auraLoop(ts) {
    aura.raf = requestAnimationFrame(auraLoop);
    if (document.hidden) return;
    aura.px += (aura.tx - aura.px) * 0.075;
    aura.py += (aura.ty - aura.py) * 0.075;
    aura.boost = (aura.boost || 0) * 0.93;
    drawAura(ts / 1000);
  }
  function auraInit() {
    const el = $('#aura');
    if (!el) return;
    aura.el = el;
    aura.ctx = el.getContext('2d');
    auraResize();
    window.addEventListener('resize', auraResize);
    if (reduced()) { drawAura(0); return; }
    window.addEventListener('pointermove', (e) => {
      aura.tx = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
      aura.ty = Math.max(0, Math.min(1, e.clientY / window.innerHeight));
    }, { passive: true });
    window.addEventListener('scroll', () => { aura.boost = Math.min(1, (aura.boost || 0) + 0.3); }, { passive: true });
    requestAnimationFrame(auraLoop);
  }
  function auraTheme() { auraColors(); if (reduced()) drawAura(0); }

  let spineUpdate = () => {};
  function spineInit() {
    const rail = $('#spine'), fill = $('#spineFill');
    if (!rail || !fill) return;
    let queued = 0;
    const upd = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 8 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      fill.style.transform = `scaleY(${p.toFixed(4)})`;
      const dot = $('#spineDot');
      if (dot) dot.style.top = (p * 100).toFixed(2) + '%';
      rail.classList.toggle('on', window.scrollY > 30);
    };
    spineUpdate = upd;
    window.addEventListener('scroll', () => {
      if (queued) return;
      queued = requestAnimationFrame(() => { queued = 0; upd(); });
    }, { passive: true });
    window.addEventListener('resize', upd);
    upd();
  }

  let magEl = null;
  function craftInit() {
    if (window.matchMedia('(pointer:coarse)').matches || reduced()) return;

    const ring = $('#cursorRing');
    if (ring) {
      window.addEventListener('pointermove', (e) => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        ring.classList.add('on');
        ring.style.transform = `translate3d(${e.clientX}px,${e.clientY}px,0)`;
        const hot = !!(e.target.closest && e.target.closest('a,button,.file-row,.week-head,.chip,.pitem,[role="button"]'));
        ring.classList.toggle('hot', hot);
      }, { passive: true });
      window.addEventListener('pointerleave', () => ring.classList.remove('on'));
    }

    window.addEventListener('pointermove', (e) => {
      const el = e.target.closest && e.target.closest('.btn-primary,.focus-btn,.theme-toggle,.cmd-btn,.dock-start,.modes button');
      if (magEl && magEl !== el) { magEl.style.transform = ''; magEl = null; }
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) * 0.14;
      const dy = (e.clientY - (r.top + r.height / 2)) * 0.2;
      el.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
      magEl = el;
    }, { passive: true });

    const peek = $('#peek');
    if (!peek) return;
    let pt = 0, cur = null;
    const hide = () => { clearTimeout(pt); cur = null; peek.classList.remove('in'); setTimeout(() => { if (!peek.classList.contains('in')) peek.hidden = true; }, 200); };
    const show = (row) => {
      const f = state.fileIndex.get(row.dataset.id);
      if (!f) return;
      const done = state.done.has(f.id);
      peek.innerHTML = `
        <div class="peek-kind" style="--kind:var(${kindVar(f.kind)})">${kindLabel(f.kind)}</div>
        <div class="peek-title" dir="auto">${esc(f.title)}</div>
        <div class="peek-meta">
          <span>${esc(f.courseCode)} · ${esc(f.weekTitle)}</span>
          <span>${f.ext === 'link' ? 'watch link' : (f.ext || 'file')}</span>
        </div>
        <div class="peek-state${done ? ' done' : ''}"><i></i>${done ? 'done' : 'not done yet'}</div>
        <div class="peek-keys"><kbd>space</kbd> ${done ? 'unmark' : 'mark done'} <span>·</span> <kbd>o</kbd> open</div>
        <div class="peek-act"><span>${f.kind === 'link' ? 'Watch' : 'Open'} in a new tab</span><span aria-hidden="true">↗</span></div>`;
      const r = row.getBoundingClientRect();
      peek.hidden = false;
      const w = peek.offsetWidth || 288;
      const h = peek.offsetHeight || 176;
      const m = 14, gap = 8, headLimit = 78;
      let top = r.bottom + gap, below = true;
      if (top + h > window.innerHeight - m) {
        const above = r.top - h - gap;
        if (above > headLimit) { top = above; below = false; }
        else { top = Math.max(headLimit, window.innerHeight - h - m); }
      }
      const left = Math.min(window.innerWidth - w - m, Math.max(m, r.left + 62));
      peek.classList.toggle('below', below);
      peek.style.left = left + 'px';
      peek.style.top = top + 'px';
      requestAnimationFrame(() => peek.classList.add('in'));
    };
    document.addEventListener('pointerover', (e) => {
      if (e.target.closest && e.target.closest('.check')) { if (cur) hide(); return; }
      const row = e.target.closest && e.target.closest('.file-row');
      if (!row) { if (cur) hide(); return; }
      if (row === cur) return;
      cur = row;
      clearTimeout(pt);
      pt = setTimeout(() => show(row), 280);
    });
    document.addEventListener('pointerout', (e) => {
      const row = e.target.closest && e.target.closest('.file-row');
      if (row && !row.contains(e.relatedTarget)) hide();
    });
    window.addEventListener('scroll', hide, { passive: true });
  }

  function countTo(el, from, to, ms = 700) {
    if (!el) return;
    if (reduced()) { el.textContent = to + '%'; return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e) + '%';
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function burst(anchor, n) {
    if (!anchor || reduced()) return;
    const r = anchor.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + Math.min(r.height / 2, 40);
    const ring = document.createElement('span');
    ring.className = 'ring-pulse';
    ring.style.left = cx + 'px';
    ring.style.top = cy + 'px';
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), 1100);
    for (let i = 0; i < n; i++) {
      const p = document.createElement('span');
      p.className = 'burst';
      const ang = Math.random() * Math.PI * 2;
      const dist = 40 + Math.random() * (n > 16 ? 150 : 92);
      const size = 4 + Math.random() * 4;
      p.style.left = cx + 'px';
      p.style.top = cy + 'px';
      p.style.width = size.toFixed(1) + 'px';
      p.style.height = size.toFixed(1) + 'px';
      p.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
      p.style.setProperty('--dy', (Math.sin(ang) * dist * 0.75 - 22).toFixed(1) + 'px');
      p.style.animationDelay = Math.round(Math.random() * 90) + 'ms';
      p.style.background = i % 3 === 0 ? 'var(--k-sheet)' : 'var(--accent)';
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1500);
    }
  }

  /* ------------------------------------------------------------
     Routing
     ------------------------------------------------------------ */
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    if (parts[0] === 'c' && parts[1]) {
      const c = state.data && state.data.courses.find(x => x.slug === parts[1]);
      if (!c) return { name: 'home' };
      const week = parts[2] === 'w' && parts[3] ? parts[3] : null;
      return { name: 'course', course: c, week };
    }
    return { name: 'home' };
  }

  function render() {
    if (!state.data) return;
    state.route = parseHash();
    state.sel = -1;
    state.filter = 'all';
    state.ext = 'all';
    state.doneFilter = 'all';
    state.sort = 'order';
    state.focusWeek = null;
    state.query = '';
    const anchor = state.route.name === 'course' && state.route.week ? state.route.week : null;
    const first = firstPaint;
    firstPaint = false;
    let done = false;
    const paint = () => {
      if (done) return;
      done = true;
      const root = document.documentElement;
      /* The first paint is a cold landing on a bookmarked link: nothing to
         transition from and nothing to stagger, so paint it visible at once. */
      if (first) {
        root.classList.remove('anim-on');
      } else {
        clearTimeout(paint._t);
        paint._t = setTimeout(() => root.classList.remove('anim-on'), 900);
        root.classList.add('anim-on');
      }
      const view = $('#view');
      view.innerHTML = state.route.name === 'home'
        ? homeHTML()
        : courseHTML(state.route.course);
      wireView();
      if (anchor) {
        const el = document.getElementById('wk-' + anchor);
        if (el) setTimeout(() => {
          el.scrollIntoView({ block: 'start', behavior: 'smooth' });
          el.classList.add('is-current');
          setTimeout(() => el.classList.remove('is-current'), 1600);
        }, 60);
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };
    if (!first && !anchor && document.startViewTransition && !reduced()) {
      document.startViewTransition(paint);
      setTimeout(() => { if (!done) paint(); }, 700);
    } else {
      paint();
    }
  }

  /* ------------------------------------------------------------
     Home
     ------------------------------------------------------------ */
  function homeHTML() {
    const courses = state.data.courses;
    const totals = courses.reduce((a, c) => {
      const p = courseProgress(c);
      a.files += p.total; a.done += p.done; a.weeks += c.weeks.length;
      return a;
    }, { files: 0, done: 0, weeks: 0 });
    const pct = totals.files ? Math.round((totals.done / totals.files) * 100) : 0;

    const rows = courses.map((c, i) => {
      const p = courseProgress(c);
      const empty = p.total === 0;
      const strip = c.weeks.map(w => {
        const wp = weekProgress(w);
        return `<i data-jump="${c.slug}/${w.slug}" style="--h:${wp.pct}" title="${esc(w.title)} · ${wp.pct}% · open"></i>`;
      }).join('');
      return `
      <a class="course-row" href="#/c/${c.slug}" style="--i:${Math.min(i, 14)}">
        <span class="course-idx">${pad2(i + 1)}</span>
        <div class="course-main">
          <div class="course-name" dir="auto">${esc(c.name)}</div>
          <div class="course-note">${empty ? 'no files posted yet' : `${c.weeks.length} weeks · ${p.total} files`}</div>
        </div>
        <span class="leader" aria-hidden="true"></span>
        <span class="weekstrip">${strip}</span>
        <span class="course-done">${empty ? '' : `${p.done}/${p.total}`}</span>
        <span class="course-arrow" aria-hidden="true">→</span>
      </a>`;
    }).join('');

    return `
    <section class="view-in">
      <div class="home-head">
        <div class="home-title-block">
          <h1 class="home-title">Every file for the term,<br>in the order it runs.</h1>
          <p class="home-sub">${courses.length} courses, their weeks, and the lectures, sheets, tutorials and assignments inside each one. Open a file, mark it done, and it stays marked.</p>
        </div>
        <div class="home-meters">
          <div class="meter">
            <button class="meter-num" type="button" data-pct="home" title="What this percentage measures">${pct}%</button>
            <div class="mono meter-label">${totals.done} of ${totals.files} files</div>
            <div class="bar"><i style="--p:${pct}%"></i></div>
          </div>
          <div class="meter">
            <div class="meter-num static">${totals.weeks}</div>
            <div class="mono meter-label">weeks</div>
          </div>
        </div>
      </div>
      ${newBannerHTML()}
      ${resumeHTML()}
      <div class="course-list">${rows}</div>
    </section>`;
  }

  function resumeHTML() {
    const last = LS.get('cw.last', null);
    if (!last) return '';
    const c = state.data.courses.find(x => x.slug === last.course);
    if (!c) return '';
    const w = c.weeks.find(x => x.slug === last.week);
    const f = w && w.files.find(x => x.id === last.file);
    if (!f || state.done.has(f.id)) return '';
    return `
    <a class="resume" href="#/c/${c.slug}/w/${w.slug}">
      <span class="mono">Pick up where you stopped</span>
      <span class="resume-title">${esc(c.name)} · ${esc(w.title)} · ${esc(f.title)}</span>
      <span class="resume-go" aria-hidden="true">→</span>
    </a>`;
  }

  function newBannerHTML() {
    if (!state.newGroups.length) return '';
    const total = state.newGroups.reduce((a, g) => a + g.count, 0);
    const items = state.newGroups
      .map(g => `<li>${esc(g.course)} · ${esc(g.week)} — ${g.count} file${g.count > 1 ? 's' : ''}</li>`)
      .join('');
    return `
    <div class="newbanner" id="newBanner" role="status">
      <span class="dot" aria-hidden="true"></span>
      <div class="newbanner-body">
        <strong>${total} new file${total > 1 ? 's' : ''} since your last visit.</strong>
        <ul>${items}</ul>
      </div>
      <button type="button" id="bannerClose" aria-label="Dismiss">Dismiss</button>
    </div>`;
  }

  /* ------------------------------------------------------------
     Course view
     ------------------------------------------------------------ */
  function courseHTML(c) {
    const p = courseProgress(c);
    const counts = { all: p.total };
    for (const k of Object.keys(KINDS)) counts[k] = 0;
    for (const w of c.weeks) for (const f of w.files) counts[f.kind] = (counts[f.kind] || 0) + 1;


    const chips = ['all', ...Object.keys(KINDS)]
      .map(k => `<button class="chip" type="button" data-filter="${k}" aria-pressed="${k === 'all'}">
        ${k === 'all' ? '' : `<span class="swatch" style="color:var(${kindVar(k)})"></span>`}
        ${k === 'all' ? 'All files' : (KINDS[k].plural || KINDS[k].label + 's')}
        <span class="n">${counts[k] || 0}</span>
      </button>`).join('');

    const hereSlug = (c.weeks.find(w => weekProgress(w).pct < 100) || c.weeks[c.weeks.length - 1] || {}).slug;
    /* a first visit shows the route, not ten open weeks: everything folds
       except the week you are on, until you fold something yourself */
    const hasFoldPref = LS.get('cw.collapsed', null) !== null;
    const weeks = c.weeks.map((w, wi) => {
      const wp = weekProgress(w);
      const collapsed = hasFoldPref ? state.collapsed.has(w.slug) : w.slug !== hereSlug;
      const focused = state.focusWeek === w.slug;
      const side = wi % 2 === 0 ? 'l' : 'r';
      const sub = w.topic ? esc(w.topic) : kindSummaryHTML(w);
      const files = w.files.map((f, fi) => fileRowHTML(f, fi, w)).join('');
      return `
      <section class="week${collapsed ? ' is-collapsed' : ''}${focused ? ' is-focused' : ''}${hereSlug === w.slug ? ' is-here' : ''}" id="wk-${w.slug}" data-week="${w.slug}" data-side="${side}" data-wp="${wp.pct}">
        <div class="week-head">
          <button class="week-focus" type="button" aria-expanded="${!collapsed}" aria-controls="wkf-${w.slug}"
                  title="${focused ? 'Show every week again' : 'Focus this week, collapsing the rest'}">
            <span class="week-num">${pad2(w.n)}</span>
            <span class="week-main">
              <span class="week-title">${esc(w.title)} <span class="tag">${wp.total} file${wp.total === 1 ? '' : 's'}${wp.links ? ` + ${wp.links} link${wp.links === 1 ? '' : 's'}` : ''}</span></span>
              <span class="week-sub">${sub}</span>
            </span>
          </button>
          <div class="week-side">
            <div class="bar" aria-hidden="true"><i style="--p:${wp.pct}%"></i></div>
            <button class="week-pct" type="button" data-pct="week" data-week="${w.slug}" title="What this percentage measures">${wp.pct}%</button>
            <button class="week-caret" type="button" aria-expanded="${!collapsed}" title="${collapsed ? 'Open this week' : 'Collapse this week'}" aria-label="${collapsed ? 'Open' : 'Collapse'} ${esc(w.title)}">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            </button>
          </div>
        </div>
        <div class="files-wrap" id="wkf-${w.slug}"><div class="files">${files}</div></div>
      </section>`;
    }).join('');

    return `
    <section class="view-in">
      <nav class="crumbs"><a href="#/">All courses</a><span class="sep">/</span><span>${esc(c.name)}</span></nav>
      <header class="course-head">
        <div>
          <h1 class="course-h1" dir="auto">${esc(c.name)}</h1>
          <div class="course-meta">
            <span>${c.weeks.length} weeks</span><i></i>
            <span>${p.total} files${p.links ? ` · ${p.links} links` : ''}</span><i></i>
            <span>${p.done} done</span>
          </div>
        </div>
        <div class="course-meter">
          <div class="course-meter-top"><span class="mono">Course progress</span><button class="course-meter-num" type="button" data-pct="course" title="What this percentage measures">${p.pct}%</button></div>
          <div class="bar"><i style="--p:${p.pct}%"></i></div>
        </div>
      </header>
      <div class="toolbar">
        <div class="search">
          <button class="search-go" id="searchGo" type="button" title="Focus the filter" aria-label="Focus the filter">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.4 10.4 14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
          <input id="search" type="search" placeholder="Filter files in ${esc(c.code)}" autocomplete="off" aria-label="Filter files">
          <button class="search-clear" id="searchClear" type="button" title="Clear the filter" aria-label="Clear the filter" hidden>×</button>
          <button class="search-key" id="searchKey" type="button" title="Focus the filter (press /)"><kbd>/</kbd></button>
        </div>
        <div class="chips" role="group" aria-label="Filter by kind">${chips}</div>
        <div class="toolbar-right">
          <button class="tool-btn" id="foldBtn" type="button" aria-pressed="false" title="Fold every week" aria-label="Fold every week">
            <span class="tb-ico" aria-hidden="true">
              <svg class="ic-fold" width="13" height="13" viewBox="0 0 14 14"><path d="M3 2.6 7 6.2l4-3.6M3 11.4 7 7.8l4 3.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <svg class="ic-open" width="13" height="13" viewBox="0 0 14 14"><path d="M3 5.4 7 1.8l4 3.6M3 8.6 7 12.2l4-3.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </span>
            <span id="foldLabel">Fold all</span>
          </button>
          <button class="tool-btn" id="filterBtn" type="button" title="Filter and sort (s)" aria-label="Filter and sort" aria-expanded="false" aria-controls="fpanel">
            <span class="tb-ico" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 16 16"><path d="M2 4.5h12M2 11.5h12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="6" cy="4.5" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/><circle cx="10.5" cy="11.5" r="2" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/></svg>
            </span>
            <span>Filter</span>
            <span class="filter-n" id="filterN" hidden></span>
          </button>
        </div>
      </div>
      ${focusBarHTML(c)}
      ${courseNewBanner(c)}
      ${c.weeks.length ? `<div class="road" id="road">
        <svg class="route" id="route" aria-hidden="true" focusable="false">
          <path class="route-base" id="routeBase" d=""></path>
          <path class="route-done" id="routeDone" d=""></path>
        </svg>
        <div class="weeks" id="weeks">${weeks}</div>
      </div>` : `
        <div class="empty">
          <div class="display">Nothing posted here yet.</div>
          <p>When the lecturer uploads the first file, it appears here on the next sync.</p>
        </div>`}
    </section>`;
  }

  function courseNewBanner(c) {
    const groups = state.newGroups.filter(g => g.course === c.name);
    if (!groups.length) return '';
    const total = groups.reduce((a, g) => a + g.count, 0);
    const items = groups.map(g => `<li>${esc(g.week)} — ${g.count} file${g.count > 1 ? 's' : ''}</li>`).join('');
    return `
    <div class="newbanner" id="newBanner" role="status">
      <span class="dot" aria-hidden="true"></span>
      <div class="newbanner-body">
        <strong>${total} new file${total > 1 ? 's' : ''} in this course since your last visit.</strong>
        <ul>${items}</ul>
      </div>
      <button type="button" id="bannerClose" aria-label="Dismiss">Dismiss</button>
    </div>`;
  }

  /* The study assistant's button only exists when its module loaded and its
     flag is on, so the row is byte-identical for every other visitor. */
  function aiBtnHTML(f) {
    if (!window.CW_AI || !window.CW_AI.enabled || f.kind === 'link') return '';
    return `<button class="file-ai" type="button" data-ai="${f.id}" title="اشرح الملف بالعربي" aria-label="اشرح ${esc(f.title)} بالعربي">
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.1l1.25 3.2 3.2 1.25-3.2 1.25L6 10l-1.25-3.2L1.55 5.55l3.2-1.25z" fill="currentColor"/></svg>
      <span>شرح</span></button>`;
  }

  function fileRowHTML(f, i = 0, w = null) {
    const done = state.done.has(f.id);
    const link = f.kind === 'link';
    return `
    <div class="file-row${done ? ' is-done' : ''}${link ? ' is-link' : ''}" data-id="${f.id}" data-i="${i}" tabindex="0" role="listitem"
         style="--i:${Math.min(i, 16)}"
         data-search="${esc((f.title + ' ' + kindLabel(f.kind) + ' ' + (f.ext || '')).toLowerCase())}">
      ${link ? `<span class="check check-link" aria-hidden="true">
        <svg width="9" height="9" viewBox="0 0 10 10"><path d="M4 6l2-2M3.4 7.2 2.2 8.4a1.7 1.7 0 1 1-2.4-2.4L1 4.8M6.6 2.8 7.8 1.6a1.7 1.7 0 1 1 2.4 2.4L9 5.2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      </span>` : `<button class="check" type="button" aria-pressed="${done}" aria-label="Mark ${esc(f.title)} ${done ? 'not done' : 'done'}">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.2l2.3 2.3L8.5 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`}
      <div class="file-main">
        <span class="file-kind" style="--kind:var(${kindVar(f.kind)})">${kindLabel(f.kind)}</span>
        <span class="file-title" dir="auto">${esc(f.title)}</span>
        ${aiBtnHTML(f)}
        <span class="file-lead" aria-hidden="true"><i class="file-hint">${f.ext === 'link' ? 'link' : (f.ext || 'file')} · ${esc(w ? w.title : '')}${done ? ' · done' : ''}</i></span>
        <button class="file-ext" type="button" data-ext="${extKey(f)}" title="Show only ${f.ext === 'link' ? 'links' : esc(f.ext || 'files')}">${f.ext === 'link' ? 'link' : (f.ext || 'file')}</button>
      </div>
      <a class="file-open" href="${esc(f.url)}" target="_blank" rel="noopener" tabindex="-1">${link ? 'Watch' : 'Open'} <span aria-hidden="true">↗</span></a>
    </div>`;
  }

  /* ------------------------------------------------------------
     Interaction
     ------------------------------------------------------------ */
  function wireView() {
    const banner = $('#bannerClose');
    if (banner) banner.onclick = () => {
      const el = $('#newBanner');
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0'; el.style.transform = 'translateY(-4px)';
      setTimeout(() => el.remove(), 200);
      state.newGroups = [];
    };

    $$('.course-row').forEach(a => {
      a.addEventListener('click', () => { a.style.viewTransitionName = 'courseHero'; });
    });

    $$('.weekstrip i[data-jump]').forEach(cell => {
      cell.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        location.hash = '#/c/' + cell.dataset.jump;
      });
    });

    $$('[data-pct]').forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); togglePop(el); };
    });

    if (state.route.name === 'course') wireCourse();
    observeWeeks();
    spineUpdate();
  }

  let weekObs = null;
  function observeWeeks() {
    if (weekObs) { weekObs.disconnect(); weekObs = null; }
    if (!('IntersectionObserver' in window)) return;
    weekObs = new IntersectionObserver((entries) => {
      entries.forEach(en => {
        if (en.isIntersecting) en.target.classList.add('is-in');
      });
    }, { rootMargin: '-10% 0px -35% 0px', threshold: 0.01 });
    $$('.week').forEach(w => weekObs.observe(w));
  }

  function animateWeek(week, collapse) {
    const wrap = week.querySelector('.files-wrap');
    if (!wrap) { week.classList.toggle('is-collapsed', collapse); return; }
    if (reduced()) { wrap.style.height = ''; week.classList.toggle('is-collapsed', collapse); return; }
    const start = wrap.getBoundingClientRect().height;
    let end = 0;
    if (!collapse) {
      wrap.style.height = 'auto';
      end = wrap.getBoundingClientRect().height;
    }
    wrap.style.height = start + 'px';
    void wrap.offsetHeight;
    week.classList.toggle('is-collapsed', collapse);
    wrap.style.height = end + 'px';
    clearTimeout(wrap._t);
    wrap._t = setTimeout(() => { wrap.style.height = ''; }, 360);
  }

  function wireCourse() {
    const course = state.route.course;

    $$('.week').forEach(week => {
      const slug = week.dataset.week;
      const focusBtn = week.querySelector('.week-focus');
      const caret = week.querySelector('.week-caret');

      if (focusBtn) focusBtn.onclick = () => {
        if (state.focusWeek === slug) setFocusWeek(null);
        else setFocusWeek(slug);
      };

      if (caret) caret.onclick = (e) => {
        e.stopPropagation();
        const collapse = !week.classList.contains('is-collapsed');
        animateWeek(week, collapse);
        setWeekOpenState(week, !collapse);
        if (collapse) state.collapsed.add(slug); else state.collapsed.delete(slug);
        LS.set('cw.collapsed', [...state.collapsed]);
        updateFoldBtn();
        roadSettle();
        sfx('move');
      };
    });

    $$('.file-row').forEach(row => {
      const f = state.fileIndex.get(row.dataset.id);
      if (!f) return;
      const check = row.querySelector('.check');
      if (check && check.tagName === 'BUTTON') check.onclick = (e) => { e.stopPropagation(); toggleDone(f, row); };

      const extBtn = row.querySelector('.file-ext');
      if (extBtn) extBtn.onclick = (e) => {
        e.stopPropagation();
        const k = extBtn.dataset.ext;
        state.ext = state.ext === k ? 'all' : k;
        applyFilter();
        refreshFilterUI();
        toast(state.ext === 'all' ? 'Showing every format again' : 'Showing ' + extBtn.textContent.trim() + ' only');
        sfx('move');
      };

      const aiBtn = row.querySelector('.file-ai');
      if (aiBtn) aiBtn.onclick = (e) => {
        e.stopPropagation();
        const wk = course.weeks.find(x => x.slug === f.weekSlug);
        window.CW_AI.open(f, { course: course.name, week: wk ? (wk.topic || wk.title) : '' });
      };

      row.addEventListener('click', (e) => {
        if (e.target.closest('.file-open') || e.target.closest('.check') || e.target.closest('.file-ext')) return;
        if (e.target.closest('.file-ai')) return;
        openFile(f, row);
      });
      row.addEventListener('keydown', (e) => {
        if (e.target.closest('.file-ai')) return;
        if (e.key === 'Enter') { e.preventDefault(); openFile(f, row); }
      });
      row.addEventListener('focus', () => { selectRow(row); });
    });

    $$('.chip').forEach(ch => ch.onclick = () => {
      state.filter = ch.dataset.filter;
      applyFilter();
      refreshFilterUI();
      sfx('move');
    });

    const search = $('#search');
    const focusSearch = () => {
      if (!search) return;
      search.focus();
      search.select();
      const field = $('.search');
      if (field) {
        field.classList.add('lift');
        setTimeout(() => field.classList.remove('lift'), 560);
      }
      sfx('move');
    };
    if (search) {
      search.value = state.query;
      search.addEventListener('input', () => {
        state.query = search.value.trim().toLowerCase();
        applyFilter();
        refreshFilterUI();
      });
    }
    const box = $('.search');
    if (box) box.addEventListener('click', (e) => { if (!e.target.closest('button')) focusSearch(); });
    const go = $('#searchGo'); if (go) go.onclick = focusSearch;
    const key = $('#searchKey'); if (key) key.onclick = focusSearch;
    const clr = $('#searchClear'); if (clr) clr.onclick = () => {
      state.query = '';
      if (search) { search.value = ''; search.focus(); }
      applyFilter();
      refreshFilterUI();
      sfx('move');
    };

    const fbtn = $('#filterBtn'); if (fbtn) fbtn.onclick = () => toggleFpanel();

    const foldBtn = $('#foldBtn');
    if (foldBtn) foldBtn.onclick = () => {
      const weeks = $$('.week');
      const allFolded = weeks.length > 0 && weeks.every(w => w.classList.contains('is-collapsed'));
      const fold = !allFolded;
      if (state.focusWeek) setFocusWeek(null, true);
      weeks.forEach(w => {
        animateWeek(w, fold);
        setWeekOpenState(w, !fold);
        if (fold) state.collapsed.add(w.dataset.week); else state.collapsed.delete(w.dataset.week);
      });
      LS.set('cw.collapsed', [...state.collapsed]);
      updateFoldBtn();
      roadSettle();
      toast(fold ? 'Every week folded' : 'Every week open again');
      sfx('move');
    };
    const fx = $('#focusExit'); if (fx) fx.onclick = () => setFocusWeek(null);

    $$('[data-pct]').forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); togglePop(el); };
    });

    applyFilter();
    refreshFilterUI();
    updateFoldBtn();
    if (state.focusWeek) setFocusWeek(state.focusWeek, true);
    road.drawn = LS.get('cw.drawn', []).indexOf(course.slug) >= 0;
    road.auto = false;
    roadBuild();
    window.addEventListener('scroll', roadOnScroll, { passive: true });
    if (!road._resize) {
      road._resize = () => {
        clearTimeout(road._rt);
        road._rt = setTimeout(() => { if (document.getElementById('road')) roadBuild(); }, 160);
      };
      window.addEventListener('resize', road._resize);
    }
  }

  function updateFoldBtn() {
    const btn = $('#foldBtn');
    const weeks = $$('.week');
    if (!btn || !weeks.length) return;
    const allFolded = weeks.every(w => w.classList.contains('is-collapsed'));
    btn.setAttribute('aria-pressed', String(allFolded));
    const lab = $('#foldLabel');
    if (lab) lab.textContent = allFolded ? 'Open all' : 'Fold all';
    const title = allFolded ? 'Open every week' : 'Fold every week';
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }

  function applyFilter() {
    const q = state.query;
    const kind = state.filter;
    const ext = state.ext;
    const doneF = state.doneFilter;
    let visible = 0;

    $$('.week').forEach(weekEl => {
      let shown = 0;
      const subText = ((weekEl.querySelector('.week-sub') || {}).textContent || '').toLowerCase();
      $$('.file-row', weekEl).forEach(row => {
        const f = state.fileIndex.get(row.dataset.id);
        const isDone = f ? state.done.has(f.id) : false;
        const okKind = kind === 'all' || (f && f.kind === kind);
        const okExt = ext === 'all' || (f && extKey(f) === ext);
        const okDone = doneF === 'all' || (doneF === 'done' ? isDone : !isDone);
        const okText = !q || row.dataset.search.indexOf(q) >= 0 || subText.indexOf(q) >= 0;
        const show = okKind && okExt && okDone && okText;
        row.style.display = show ? '' : 'none';
        if (show) shown++;
      });
      sortRows(weekEl);
      const empty = shown === 0;
      weekEl.style.display = empty ? 'none' : '';
      if (shown) visible += shown;
    });

    const weeksBox = $('#weeks');
    if (!weeksBox) return;
    let emptyEl = $('#filterEmpty');
    if (visible === 0) {
      if (!emptyEl) {
        emptyEl = document.createElement('div');
        emptyEl.id = 'filterEmpty';
        emptyEl.className = 'empty';
        emptyEl.innerHTML = '<div class="display">No file matches that.</div>'
          + '<p>Nothing in this course fits the filter you have on. Clear it to see every file again.</p>'
          + '<button type="button" class="btn btn-small" id="emptyClear">Clear filters</button>';
        weeksBox.appendChild(emptyEl);
        const b = $('#emptyClear');
        if (b) b.onclick = clearFilters;
      }
    } else if (emptyEl) emptyEl.remove();
    state.sel = -1;
    updateFilterCount();
    roadBuild();
  }

  function selectRow(row) {
    $$('.file-row.is-sel').forEach(r => r.classList.remove('is-sel'));
    row.classList.add('is-sel');
    const rows = visibleRows();
    state.sel = rows.indexOf(row);
  }

  function visibleRows() {
    return $$('.file-row').filter(r => r.style.display !== 'none' && r.offsetParent !== null);
  }

  function toggleDone(f, row) {
    const c = state.route.course;
    const w = c ? c.weeks.find(x => x.slug === f.weekSlug) : null;
    const wp0 = w ? weekProgress(w).pct : 0;
    const cp0 = c ? courseProgress(c).pct : 0;

    const nowDone = !state.done.has(f.id);
    if (nowDone) state.done.add(f.id); else state.done.delete(f.id);
    LS.set('cw.done', [...state.done]);
    row.classList.toggle('is-done', nowDone);
    const btn = row.querySelector('.check');
    btn.setAttribute('aria-pressed', String(nowDone));
    btn.setAttribute('aria-label', `Mark ${f.title} ${nowDone ? 'not done' : 'done'}`);
    updateProgress();
    const wkEl = row.closest('.week');
    if (wkEl && w) wkEl.dataset.wp = String(weekProgress(w).pct);
    roadFill();
    sfx('check');

    if (nowDone && c) {
      const wp1 = w ? weekProgress(w).pct : 0;
      const cp1 = courseProgress(c).pct;
      if (cp0 < 100 && cp1 === 100) {
        const meter = $('.course-meter-num');
        countTo(meter, cp0, 100);
        burst($('.course-head'), 22);
        setTimeout(() => { burst($('.course-meter'), 10); }, 220);
        toast(`${c.name}: every file done.`);
      } else if (w && wp0 < 100 && wp1 === 100) {
        const weekEl = document.getElementById('wk-' + w.slug);
        if (weekEl) {
          weekEl.classList.add('done-flash');
          setTimeout(() => weekEl.classList.remove('done-flash'), 1400);
          burst(weekEl.querySelector('.week-num'), 12);
        }
        toast(`${w.title} done.`);
      }
    }
  }

  function openFile(f, row) {
    selectRow(row);
    LS.set('cw.last', { course: state.route.course.slug, week: f.weekSlug, file: f.id });
    window.open(f.url, '_blank', 'noopener');
    toast(`Opened ${f.title}`);
  }

  function updateProgress() {
    const c = state.route.course;
    const p = courseProgress(c);
    const meter = $('.course-meter-num');
    const bar = $('.course-meter .bar > i');
    if (meter) meter.textContent = p.pct + '%';
    if (bar) bar.style.setProperty('--p', p.pct + '%');
    const meta = $$('.course-meta span')[2];
    if (meta) meta.textContent = `${p.done} done`;
    $$('.week').forEach(weekEl => {
      const w = c.weeks.find(x => x.slug === weekEl.dataset.week);
      const wp = weekProgress(w);
      const i = weekEl.querySelector('.week-side .bar > i');
      const pct = weekEl.querySelector('.week-pct');
      if (i) i.style.setProperty('--p', wp.pct + '%');
      if (pct) pct.textContent = wp.pct + '%';
    });
  }

  /* ------------------------------------------------------------
     Filters, sort, week focus, number explainers
     ------------------------------------------------------------ */
  function extKey(f) {
    if (!f) return 'other';
    if (f.kind === 'link') return 'link';
    const e = String(f.ext || '').toLowerCase();
    if (e === 'pdf') return 'pdf';
    return 'other';
  }

  function courseOf() {
    return state.route.name === 'course' ? state.route.course : null;
  }

  function activeFilterCount() {
    let n = 0;
    if (state.filter !== 'all') n++;
    if (state.ext !== 'all') n++;
    if (state.doneFilter !== 'all') n++;
    if (state.sort !== 'order') n++;
    if (state.query) n++;
    return n;
  }

  function refreshFilterUI() {
    const btn = $('#filterBtn');
    const badge = $('#filterN');
    const count = activeFilterCount();
    if (btn) btn.classList.toggle('has-f', count > 0);
    if (badge) { badge.hidden = count === 0; badge.textContent = String(count); }
    $$('.chip').forEach(ch => ch.setAttribute('aria-pressed', String(ch.dataset.filter === state.filter)));
    const clear = $('#searchClear');
    if (clear) clear.hidden = !state.query;
    const fp = $('#fpanel');
    if (fp && !fp.hidden) paintFpanel();
    updateFilterCount();
  }

  function updateFilterCount() {
    const el = $('#fpanelCount');
    if (!el) return;
    const rows = $$('.file-row');
    if (!rows.length) { el.textContent = ''; return; }
    const shown = rows.filter(r => r.style.display !== 'none').length;
    el.textContent = shown === rows.length ? rows.length + ' files' : shown + ' of ' + rows.length + ' files';
  }

  function sortRows(weekEl) {
    const box = weekEl.querySelector('.files');
    if (!box) return;
    const rows = Array.prototype.slice.call(box.children).filter(el => el.classList.contains('file-row'));
    if (rows.length < 2) return;
    const key = (row) => {
      const f = state.fileIndex.get(row.dataset.id) || {};
      return {
        i: Number(row.dataset.i) || 0,
        done: state.done.has(row.dataset.id) ? 1 : 0,
        t: String(f.title || '').toLowerCase()
      };
    };
    rows.sort((a, b) => {
      const A = key(a), B = key(b);
      if (state.sort === 'az') return A.t.localeCompare(B.t, undefined, { numeric: true }) || A.i - B.i;
      if (state.sort === 'todo') return A.done - B.done || A.i - B.i;
      return A.i - B.i;
    });
    const frag = document.createDocumentFragment();
    rows.forEach(r => frag.appendChild(r));
    box.appendChild(frag);
    roadBuild();
  }

  function paintFpanel() {
    const c = courseOf();
    const body = $('#fpanelBody');
    if (!c || !body) return;
    const files = courseFiles(c).map(x => x.f);
    const n = { all: files.length, pdf: 0, link: 0, other: 0 };
    let done = 0;
    for (const f of files) {
      n[extKey(f)]++;
      if (state.done.has(f.id)) done++;
    }
    const grp = (label, opts) => '<div class="fg">'
      + '<span class="fg-label">' + label + '</span>'
      + '<div class="fg-opts">'
      + opts.map(o => '<button type="button" class="fopt" data-set="' + o.k + '" data-val="' + o.v + '" aria-pressed="' + o.on + '">'
        + '<span>' + o.l + '</span>'
        + (o.n == null ? '' : '<b>' + o.n + '</b>')
        + '</button>').join('')
      + '</div></div>';

    body.innerHTML =
      grp('Format', [
        { k: 'ext', v: 'all', l: 'Everything', n: n.all, on: state.ext === 'all' },
        { k: 'ext', v: 'pdf', l: 'PDF', n: n.pdf, on: state.ext === 'pdf' },
        { k: 'ext', v: 'link', l: 'Links', n: n.link, on: state.ext === 'link' },
        { k: 'ext', v: 'other', l: 'Other', n: n.other, on: state.ext === 'other' }
      ]) +
      grp('Status', [
        { k: 'doneFilter', v: 'all', l: 'All', n: files.length, on: state.doneFilter === 'all' },
        { k: 'doneFilter', v: 'todo', l: 'Not done', n: files.length - done, on: state.doneFilter === 'todo' },
        { k: 'doneFilter', v: 'done', l: 'Done', n: done, on: state.doneFilter === 'done' }
      ]) +
      grp('Sort', [
        { k: 'sort', v: 'order', l: 'Course order', on: state.sort === 'order' },
        { k: 'sort', v: 'todo', l: 'Not done first', on: state.sort === 'todo' },
        { k: 'sort', v: 'az', l: 'A to Z', on: state.sort === 'az' }
      ]) +
      '<div class="fg"><span class="fg-label">Weeks</span><div class="fg-opts">'
      + '<button type="button" class="fopt" data-weeks="expand"><span>Open every week</span></button>'
      + '<button type="button" class="fopt" data-weeks="collapse"><span>Fold every week</span></button>'
      + '</div></div>';
    updateFilterCount();
  }

  function openFpanel() {
    const p = $('#fpanel');
    const btn = $('#filterBtn');
    if (!p || !btn) return;
    paintFpanel();
    p.hidden = false;
    const r = btn.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.right - w));
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 12) top = Math.max(70, window.innerHeight - h - 12);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
    requestAnimationFrame(() => p.classList.add('in'));
    btn.setAttribute('aria-expanded', 'true');
    sfx('open');
  }

  function closeFpanel() {
    const p = $('#fpanel');
    const btn = $('#filterBtn');
    if (!p || p.hidden) return;
    p.classList.remove('in');
    setTimeout(() => { if (!p.classList.contains('in')) p.hidden = true; }, 170);
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function toggleFpanel() {
    const p = $('#fpanel');
    if (!p) return;
    if (p.hidden) openFpanel(); else closeFpanel();
  }

  function clearFilters() {
    state.filter = 'all';
    state.ext = 'all';
    state.doneFilter = 'all';
    state.sort = 'order';
    state.query = '';
    const s = $('#search');
    if (s) s.value = '';
    applyFilter();
    refreshFilterUI();
    closeFpanel();
    toast('Every filter cleared');
    sfx('close');
  }

  function setWeekOpenState(week, open) {
    const fb = week.querySelector('.week-focus');
    const car = week.querySelector('.week-caret');
    if (fb) fb.setAttribute('aria-expanded', String(open));
    if (car) {
      car.setAttribute('aria-expanded', String(open));
      car.title = open ? 'Collapse this week' : 'Open this week';
    }
  }

  function focusBarHTML(c) {
    const slug = state.focusWeek;
    const w = slug ? c.weeks.find(x => x.slug === slug) : null;
    return '<div class="focusbar" id="focusBar"' + (w ? '' : ' hidden') + '>'
      + '<span class="mono">Focused</span>'
      + '<b id="focusBarName">' + (w ? esc(w.title) : '') + '</b>'
      + '<span class="focusbar-note">the other weeks are folded away</span>'
      + '<button type="button" id="focusExit">Show all weeks <kbd>esc</kbd></button>'
      + '</div>';
  }

  function setFocusWeek(slug, silent) {
    state.focusWeek = slug || null;
    $$('.week').forEach(w => {
      const isTarget = w.dataset.week === slug;
      const collapse = slug ? !isTarget : state.collapsed.has(w.dataset.week);
      animateWeek(w, collapse);
      w.classList.toggle('is-focused', !!slug && isTarget);
      setWeekOpenState(w, !collapse);
      const fb = w.querySelector('.week-focus');
      if (fb) fb.title = isTarget ? 'Show every week again' : 'Focus this week, collapsing the rest';
    });

    updateFoldBtn();
    roadSettle();
    const bar = $('#focusBar');
    if (bar) bar.hidden = !slug;
    const nm = $('#focusBarName');
    if (nm && slug) {
      const c = courseOf();
      const w = c && c.weeks.find(x => x.slug === slug);
      nm.textContent = w ? w.title : slug;
    }

    if (!slug) {
      if (!silent) { toast('Showing every week'); sfx('close'); }
      return;
    }
    if (silent) return;
    const c = courseOf();
    const w = c && c.weeks.find(x => x.slug === slug);
    toast('Focused on ' + (w ? w.title : 'one week') + ' · esc shows them all');
    sfx('open');
    const el = document.getElementById('wk-' + slug);
    if (el) {
      /* the other weeks are still folding; measure once they have */
      const land = () => {
        const top = el.getBoundingClientRect().top + window.scrollY - 196;
        window.scrollTo({ top: Math.max(0, top), behavior: reduced() ? 'auto' : 'smooth' });
      };
      if (reduced()) land();
      else setTimeout(land, 380);
    }
  }

  function focusWeekFromSelection() {
    if (state.focusWeek) { setFocusWeek(null); return; }
    const active = document.activeElement;
    const row = (active && active.classList && active.classList.contains('file-row'))
      ? active
      : ($('.file-row.is-sel') || visibleRows()[0]);
    const week = row && row.closest('.week');
    if (!week) { toast('No week under the cursor'); return; }
    setFocusWeek(week.dataset.week);
  }

  function pctExplain(kind, slug) {
    if (kind === 'week') {
      const c = courseOf();
      const w = c && c.weeks.find(x => x.slug === slug);
      if (!w) return '';
      const wp = weekProgress(w);
      return '<div class="pop-k">Week progress</div>'
        + '<div class="pop-big">' + wp.pct + '%</div>'
        + '<p><b>' + wp.done + '</b> of <b>' + wp.total + '</b> files in ' + esc(w.title) + ' are marked done'
        + (wp.links ? ', plus ' + wp.links + ' link' + (wp.links === 1 ? '' : 's') + ' that do not count towards it' : '')
        + '. The bar beside the number is the same figure, so both fill as you tick files off.</p>';
    }
    if (kind === 'course') {
      const c = courseOf();
      if (!c) return '';
      const p = courseProgress(c);
      return '<div class="pop-k">Course progress</div>'
        + '<div class="pop-big">' + p.pct + '%</div>'
        + '<p><b>' + p.done + '</b> of <b>' + p.total + '</b> files in ' + esc(c.name) + ' are marked done. '
        + 'It is done divided by files, across every week of the course'
        + (p.links ? ', with ' + p.links + ' link' + (p.links === 1 ? '' : 's') + ' left out of the count' : '') + '.</p>';
    }
    const t = state.data.courses.reduce((a, c) => {
      const p = courseProgress(c);
      a.done += p.done;
      a.total += p.total;
      return a;
    }, { done: 0, total: 0 });
    const pct = t.total ? Math.round((t.done / t.total) * 100) : 0;
    return '<div class="pop-k">The whole term</div>'
      + '<div class="pop-big">' + pct + '%</div>'
      + '<p><b>' + t.done + '</b> of <b>' + t.total + '</b> files across ' + state.data.courses.length
      + ' courses are marked done. Links are not counted.</p>';
  }

  function closePop() {
    const p = $('#pop');
    if (!p || p.hidden) return;
    p.classList.remove('in');
    setTimeout(() => { if (!p.classList.contains('in')) p.hidden = true; }, 150);
    $$('[data-pct]').forEach(el => el.setAttribute('aria-expanded', 'false'));
  }

  function showPop(anchor, html) {
    const p = $('#pop');
    const body = $('#popBody');
    if (!p || !body || !html) return;
    body.innerHTML = html;
    p.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left - 6));
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 12) top = Math.max(70, r.top - h - 8);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
    requestAnimationFrame(() => p.classList.add('in'));
    anchor.setAttribute('aria-expanded', 'true');
    sfx('open');
  }

  function togglePop(anchor) {
    const open = anchor.getAttribute('aria-expanded') === 'true';
    if (open) { closePop(); return; }
    showPop(anchor, pctExplain(anchor.dataset.pct, anchor.dataset.week));
  }

  function wireFpanel() {
    const p = $('#fpanel');
    if (!p) return;
    p.addEventListener('click', (e) => {
      const opt = e.target.closest && e.target.closest('[data-set]');
      if (opt) {
        const k = opt.dataset.set;
        const v = opt.dataset.val;
        if (k === 'ext') state.ext = v;
        else if (k === 'doneFilter') state.doneFilter = v;
        else if (k === 'sort') state.sort = v;
        applyFilter();
        refreshFilterUI();
        sfx('move');
        return;
      }
      const wk = e.target.closest && e.target.closest('[data-weeks]');
      if (wk) {
        const collapse = wk.dataset.weeks === 'collapse';
        if (state.focusWeek) setFocusWeek(null, true);
        $$('.week').forEach(w => {
          animateWeek(w, collapse);
          setWeekOpenState(w, !collapse);
          if (collapse) state.collapsed.add(w.dataset.week); else state.collapsed.delete(w.dataset.week);
        });
        LS.set('cw.collapsed', [...state.collapsed]);
        updateFoldBtn();
        roadSettle();
        sfx('move');
        return;
      }
      if (e.target.closest && e.target.closest('#fpanelClear')) { clearFilters(); return; }
      if (e.target.closest && e.target.closest('#fpanelClose')) { closeFpanel(); return; }
    });

    document.addEventListener('pointerdown', (e) => {
      if (p.hidden) return;
      if (e.target.closest && (e.target.closest('#fpanel') || e.target.closest('#filterBtn'))) return;
      closeFpanel();
    });

    document.addEventListener('pointerdown', (e) => {
      const pop = $('#pop');
      if (!pop || pop.hidden) return;
      if (e.target.closest && (e.target.closest('#pop') || e.target.closest('[data-pct]'))) return;
      closePop();
    });
  }

  /* ------------------------------------------------------------
     The road: one route through every week node and file node
     Vertical runs stay in the gutters, horizontal runs in the gaps
     between rows, so the line never crosses a word.
     ------------------------------------------------------------ */
  const road = { el: null, svg: null, base: null, done: null, pts: [], lens: [], total: 0, fill: 0, f: 1, drawn: false, auto: false, raf: 0 };

  function roadNodes() {
    const out = [];
    const weeksEl = $('#weeks');
    if (!weeksEl) return out;
    $$('.week', weeksEl).forEach(wk => {
      if (wk.style.display === 'none') return;
      const num = wk.querySelector('.week-num');
      const head = wk.querySelector('.week-head');
      if (!num || !head) return;
      out.push({
        el: num, row: head, t: Number(wk.dataset.wp || 0) / 100, kind: 'week'
      });
      if (wk.classList.contains('is-collapsed')) return;
      $$('.file-row', wk).forEach(row => {
        if (row.style.display === 'none' || !row.offsetParent) return;
        const box = row.querySelector('.check');
        if (!box) return;
        out.push({ el: box, row: row, t: state.done.has(row.dataset.id) ? 1 : 0, kind: 'file' });
      });
    });
    return out;
  }

  function roadCubic(a, b) {
    const dy = b.y - a.y;
    const c1y = a.y + dy * 0.46;
    const c2y = b.y - dy * 0.46;
    return 'M' + a.x + ',' + a.y + 'C' + a.x + ',' + c1y + ' ' + b.x + ',' + c2y + ' ' + b.x + ',' + b.y;
  }

  /* one road: every leg is a smooth S with vertical tangents at its nodes,
     so the line swings between stations instead of turning a corner */
  function roadLeg(a, b) {
    return roadCubic(a, b);
  }

  /* the nodes in order, plus a lead-in from the top of the road and a tail
     out of the bottom, so the line runs off the page instead of stopping */
  function roadPts() {
    const el = $('#road');
    const box = el.getBoundingClientRect();
    const pts = roadNodes().map(n => {
      const r = n.el.getBoundingClientRect();
      const rr = n.row.getBoundingClientRect();
      return {
        x: +(r.left - box.left + r.width / 2).toFixed(1),
        y: +(r.top - box.top + r.height / 2).toFixed(1),
        top: +(rr.top - box.top).toFixed(1),
        bottom: +(rr.bottom - box.top).toFixed(1),
        t: n.t, kind: n.kind
      };
    });
    if (!pts.length) return { pts, all: pts };
    const first = pts[0], last = pts[pts.length - 1];
    const h = +box.height.toFixed(1);
    /* the lead-in and tail keep the road's rhythm, so it reads as a road
       that carries on above and below the viewport */
    const swing = pts.length > 1 ? pts[1].x - pts[0].x : 0;
    const back = pts.length > 1 ? pts[pts.length - 2].x - last.x : 0;
    const all = [{ x: +(first.x + swing * 0.7).toFixed(1), y: 0, t: 0, lead: true }]
      .concat(pts)
      .concat([{ x: +(last.x + back * 0.7).toFixed(1), y: h, t: last.t, lead: true }]);
    return { pts, all };
  }

  function roadBuild() {
    const el = $('#road');
    const svg = $('#route');
    const base = $('#routeBase');
    const done = $('#routeDone');
    if (!el || !svg || !base || !done) return;
    road.el = el; road.svg = svg; road.base = base; road.done = done;

    const box = el.getBoundingClientRect();
    const w = Math.round(box.width);
    const h = Math.round(box.height);
    if (!w || !h) return;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);

    const geo = roadPts();
    road.pts = geo.pts;
    road.all = geo.all;

    let d = '';
    const segs = [];
    for (let i = 0; i < road.all.length - 1; i++) {
      const seg = roadLeg(road.all[i], road.all[i + 1]);
      segs.push(seg);
      d += seg;
    }
    base.setAttribute('d', d);
    done.setAttribute('d', d);

    const meas = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    meas.setAttribute('fill', 'none');
    svg.appendChild(meas);
    road.lens = segs.map(seg => {
      meas.setAttribute('d', seg);
      try { return meas.getTotalLength(); } catch (e) { return 0; }
    });
    meas.remove();
    road.total = road.lens.reduce((a, b) => a + b, 0);

    let fill = 0;
    for (let i = 0; i < road.lens.length; i++) fill += road.lens[i] * (road.all[i] ? road.all[i].t : 0);
    road.fill = fill;

    if (!road.drawn) road.f = roadDrawFraction();
    roadPaint();
    roadAutoScroll();
  }

  function roadDrawFraction() {
    if (!road.el) return 1;
    const r = road.el.getBoundingClientRect();
    if (!r.height) return 1;
    const seen = (window.innerHeight * 0.82 - r.top) / r.height;
    return Math.max(0, Math.min(1, seen));
  }

  function roadPaint() {
    if (!road.base || !road.done) return;
    const total = road.total;
    if (!total) return;
    const f = road.drawn ? 1 : road.f;
    const visible = Math.min(road.fill, total * f);
    road.base.setAttribute('stroke-dasharray', total + ' ' + total);
    road.base.setAttribute('stroke-dashoffset', String(total * (1 - f)));
    road.done.setAttribute('stroke-dasharray', total + ' ' + total);
    road.done.setAttribute('stroke-dashoffset', String(total - visible));
  }

  function roadFill() {
    if (!road.el || !road.total) return;
    const all = roadPts().all;
    let fill = 0;
    for (let i = 0; i < road.lens.length; i++) fill += road.lens[i] * (all[i] ? all[i].t : 0);
    road.fill = fill;
    roadPaint();
  }

  function roadScroll() {
    if (!road.el || road.drawn) return;
    road.f = roadDrawFraction();
    roadPaint();
    if (road.f >= 1) {
      road.drawn = true;
      const slug = state.route.course && state.route.course.slug;
      if (slug) {
        const seen = new Set(LS.get('cw.drawn', []));
        seen.add(slug);
        LS.set('cw.drawn', [...seen]);
      }
      window.removeEventListener('scroll', roadOnScroll);
      roadPaint();
    }
  }
  function roadOnScroll() {
    if (road.raf) return;
    road.raf = requestAnimationFrame(() => { road.raf = 0; roadScroll(); });
  }

  function roadSettle() {
    roadBuild();
    if (reduced()) return;
    [90, 220, 380].forEach(ms => setTimeout(() => { if (document.getElementById('road')) roadBuild(); }, ms));
  }

  function roadAutoScroll() {
    if (road.auto || !road.el) return;
    road.auto = true;
    if (state.route.week) return;
    const c = state.route.course;
    if (!c) return;
    let target = c.weeks.find(w => weekProgress(w).pct < 100);
    if (!target) target = c.weeks[c.weeks.length - 1];
    if (!target) return;
    if (c.weeks.indexOf(target) < 1) return;
    const el = document.getElementById('wk-' + target.slug);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - Math.round(window.innerHeight * 0.32);
    window.scrollTo({ top: Math.max(0, top), behavior: reduced() ? 'auto' : 'smooth' });
  }

  /* ------------------------------------------------------------
     Command palette
     ------------------------------------------------------------ */
  let paletteItems = [], paletteSel = 0;

  function buildIndex() {
    const items = [];
    for (const c of state.data.courses) {
      items.push({ type: 'course', label: c.name, meta: `${c.weeks.length} weeks`, href: `#/c/${c.slug}`, hay: c.name.toLowerCase() });
      for (const w of c.weeks) {
        items.push({
          type: 'week', label: `${c.name} · ${w.title}`, meta: w.topic || '', href: `#/c/${c.slug}/w/${w.slug}`,
          hay: `${c.name} ${w.title} ${w.topic || ''}`.toLowerCase()
        });
        for (const f of w.files) {
          items.push({
            type: 'file', label: f.title, meta: `${c.code} · ${w.title}`, href: `#/c/${c.slug}/w/${w.slug}`,
            file: f, hay: `${f.title} ${kindLabel(f.kind)} ${c.name} ${c.code} ${w.title}`.toLowerCase()
          });
        }
      }
    }
    return items;
  }

  function fuzzy(hay, q) {
    if (!q) return { score: 1, pos: [] };
    const tokens = q.split(/\s+/).filter(Boolean);
    let total = 0;
    const pos = new Set();
    for (const token of tokens) {
      const at = hay.indexOf(token);
      if (at >= 0) {
        total += 120 - Math.min(at, 80) + token.length * 3;
        for (let i = 0; i < token.length; i++) pos.add(at + i);
        continue;
      }
      let i = 0, hits = 0, prev = -2, bonus = 0;
      for (const ch of token) {
        const p = hay.indexOf(ch, i);
        if (p === -1) return { score: 0, pos: [] };
        if (p === prev + 1) bonus += 7;
        const before = p === 0 ? ' ' : hay[p - 1];
        if (before === ' ' || before === '\u00b7' || before === '-' || before === '/') bonus += 11;
        pos.add(p); prev = p; hits++; i = p + 1;
      }
      total += hits * 4 + bonus;
    }
    return { score: total, pos: [...pos].sort((a, b) => a - b) };
  }
  function score(hay, q) { return fuzzy(hay, q).score; }
  function markLabel(text, pos) {
    if (!pos || !pos.length) return esc(text);
    const set = new Set(pos);
    let out = '';
    for (let i = 0; i < text.length; i++) out += set.has(i) ? `<mark>${esc(text[i])}</mark>` : esc(text[i]);
    return out;
  }

  function openPalette() {
    const p = $('#palette'), s = $('#scrim');
    s.hidden = false; p.hidden = false;
    requestAnimationFrame(() => { s.classList.add('in'); p.classList.add('in'); });
    const input = $('#paletteInput');
    input.value = '';
    paletteSel = 0;
    renderPalette('');
    input.focus();
    sfx('open');
  }
  function closePalette() {
    const p = $('#palette'), s = $('#scrim');
    p.classList.remove('in'); s.classList.remove('in');
    setTimeout(() => { p.hidden = true; s.hidden = true; }, 170);
    sfx('close');
  }

  function renderPalette(q) {
    const box = $('#paletteResults');
    const query = q.trim().toLowerCase();
    let items = paletteItems
      .map(it => ({ it, sc: score(it.hay, query) }))
      .filter(x => x.sc > 0)
      .sort((a, b) => b.sc - a.sc)
      .map(x => x.it);

    if (!query) {
      const recent = LS.get('cw.last', null);
      items = items.filter(i => i.type === 'course');
      if (recent) {
        const c = state.data.courses.find(x => x.slug === recent.course);
        if (c) items.unshift({ type: 'action', label: 'Continue in ' + c.name, meta: 'last opened', href: `#/c/${recent.course}`, hay: '' });
      }
    } else {
      items = items.slice(0, 40);
    }

    paletteItems.filtered = items;
    if (paletteSel >= items.length) paletteSel = 0;

    if (!items.length) {
      box.innerHTML = `<div class="palette-empty">Nothing matches “${esc(q)}”.</div>`;
      return;
    }

    let html = '', lastType = '';
    items.forEach((it, i) => {
      if (it.type !== lastType) {
        const titles = { course: 'Courses', week: 'Weeks', file: 'Files', action: 'Jump back in' };
        html += `<div class="pgroup">${titles[it.type] || ''}</div>`;
        lastType = it.type;
      }
      const icon = it.type === 'file'
        ? `<span style="width:6px;height:6px;border-radius:2px;background:var(${kindVar(it.file.kind)});display:block"></span>`
        : it.type === 'week' ? `<svg width="12" height="12" viewBox="0 0 12 12"><rect x="1.5" y="2" width="9" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M1.5 4.5h9" stroke="currentColor" stroke-width="1.2"/></svg>`
          : it.type === 'course' ? `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 3h8M2 6h8M2 9h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`
            : `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 6h6M6 3l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
      const pos = query ? fuzzy(it.label.toLowerCase(), query).pos : [];
      html += `<div class="pitem${i === paletteSel ? ' sel' : ''}" data-i="${i}" style="--i:${Math.min(i, 18)}" role="option" aria-selected="${i === paletteSel}">
        <span class="pi">${icon}</span>
        <span class="pt" dir="auto">${markLabel(it.label, pos)}</span>
        <span class="pm">${esc(it.meta || '')}</span>
      </div>`;
    });
    box.innerHTML = html;
    $$('.pitem', box).forEach(el => {
      el.onmouseenter = () => { paletteSel = +el.dataset.i; paintPaletteSel(); };
      el.onclick = () => runPaletteItem(+el.dataset.i);
    });
    const sel = box.querySelector('.pitem.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
    palettePreview(items[paletteSel]);
  }

  function palettePreview(it) {
    const box = $('#palettePreview');
    if (!box) return;
    if (!it) {
      box.innerHTML = '<p class="pv-empty">Every course, every week, every file. Type to narrow it, arrows to move, enter to open.</p>';
      return;
    }
    if (it.type === 'file' && it.file) {
      const f = it.file;
      const done = state.done.has(f.id);
      box.innerHTML = `<div class="pv-kind" style="color:var(${kindVar(f.kind)})">${kindLabel(f.kind)}</div>
        <div class="pv-title" dir="auto">${esc(f.title)}</div>
        <div class="pv-meta"><span>${esc(it.meta || '')}</span><span>${f.ext === 'link' ? 'watch link' : esc(f.ext || 'file')}</span></div>
        <div class="peek-state${done ? ' done' : ''}"><i></i>${done ? 'done' : 'not done yet'}</div>`;
      return;
    }
    const slug = (it.href || '').split('/')[2] || '';
    const c = state.data.courses.find(x => x.slug === slug);
    if (!c) { box.innerHTML = `<p class="pv-empty">${esc(it.label)}</p>`; return; }
    const isWeek = it.type === 'week';
    const w = isWeek ? c.weeks.find(x => (it.href || '').endsWith('/w/' + x.slug)) : null;
    const p = courseProgress(c);
    const wp = w ? weekProgress(w) : null;
    const pct = w ? wp.pct : p.pct;
    box.innerHTML = `<div class="pv-kind">${w ? 'Week' : 'Course'}</div>
      <div class="pv-title" dir="auto">${esc(w ? w.title : c.name)}</div>
      <div class="pv-meta">
        <span>${esc(c.code)}${w ? ' · ' + esc(c.name) : ''}</span>
        <span>${w ? `${wp.total} files${wp.links ? ' · ' + wp.links + ' links' : ''}` : `${c.weeks.length} weeks · ${p.total} files`}</span>
        ${w && w.topic ? `<span>${esc(w.topic)}</span>` : ''}
      </div>
      <div class="pv-num">${pct}%</div>
      <div class="bar pv-bar"><i style="--p:${pct}%"></i></div>`;
  }

  function paintPaletteSel() {
    $$('.pitem').forEach(el => {
      const on = +el.dataset.i === paletteSel;
      el.classList.toggle('sel', on);
      el.setAttribute('aria-selected', String(on));
    });
    const items = paletteItems.filtered || [];
    palettePreview(items[paletteSel]);
  }

  function runPaletteItem(i) {
    const items = paletteItems.filtered || [];
    const it = items[i];
    if (!it) return;
    closePalette();
    if (it.file) {
      const parts = it.href.split('/');
      LS.set('cw.last', { course: parts[2], week: parts[4], file: it.file.id });
    }
    location.hash = it.href;
  }

  /* ------------------------------------------------------------
     Focus timer
     ------------------------------------------------------------ */
  const SOUNDS = ['none', 'chime', 'bell', 'tick'];

  const timer = {
    duration: 25 * 60,
    breakDuration: 5 * 60,
    remaining: 25 * 60,
    endAt: null,
    running: false,
    phase: 'focus',
    fileId: null,
    fileLabel: '',
    sound: LS.get('cw.sound', 'chime'),
    volume: LS.get('cw.volume', 0.25),
    sessions: LS.get('cw.sessions', { date: '', n: 0 }),
    mode: LS.get('cw.tmode', 'session') === 'stopwatch' ? 'stopwatch' : 'session',
    sw: (() => {
      const d = LS.get('cw.sw', null) || {};
      return {
        accum: Math.max(0, +d.accum || 0),
        startedAt: +d.startedAt || null,
        running: !!d.running && !!d.startedAt,
        laps: Array.isArray(d.laps) ? d.laps.slice(0, 8) : []
      };
    })()
  };

  const pad2n = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');
  function timeHTML(total) {
    const text = hms(total);
    return text.split('').map(ch => ch === ':'
      ? '<span class="tm-c">:</span>'
      : `<span class="tm-d">${ch}</span>`).join('');
  }
  function hms(total) {
    const s = Math.max(0, Math.round(total));
    return `${pad2n(Math.floor(s / 3600))}:${pad2n(Math.floor((s % 3600) / 60))}:${pad2n(s % 60)}`;
  }
  function hmsShort(total) {
    const s = Math.max(0, Math.round(total));
    const h = Math.floor(s / 3600);
    const body = `${pad2n(Math.floor((s % 3600) / 60))}:${pad2n(s % 60)}`;
    return h ? `${h}:${body}` : body;
  }

  function loadTimer() {
    const saved = LS.get('cw.timer', null);
    if (saved) {
      timer.duration = saved.duration || 1500;
      timer.breakDuration = saved.breakDuration || 300;
      timer.phase = saved.phase || 'focus';
      timer.fileId = saved.fileId || null;
      timer.fileLabel = saved.fileLabel || '';
      if (saved.endAt) {
        const left = Math.round((saved.endAt - Date.now()) / 1000);
        if (left > 0) { timer.endAt = saved.endAt; timer.running = true; timer.remaining = left; }
        else { timer.endAt = null; timer.running = false; timer.remaining = 0; setTimeout(completePhase, 500); }
      } else {
        timer.remaining = saved.remaining != null ? saved.remaining : timer.duration;
      }
    }
    paintTimer();
  }

  function saveTimer() {
    LS.set('cw.timer', {
      duration: timer.duration, breakDuration: timer.breakDuration, phase: timer.phase,
      fileId: timer.fileId, fileLabel: timer.fileLabel, endAt: timer.endAt, remaining: timer.remaining
    });
  }
  function saveSw() { LS.set('cw.sw', timer.sw); }

  function leftSeconds() {
    return timer.running ? Math.max(0, (timer.endAt - Date.now()) / 1000) : timer.remaining;
  }
  function swElapsedMs() {
    const sw = timer.sw;
    return sw.accum + (sw.running && sw.startedAt ? Date.now() - sw.startedAt : 0);
  }
  function swSeconds() { return Math.max(0, swElapsedMs() / 1000); }
  function isRunning() { return timer.mode === 'stopwatch' ? timer.sw.running : timer.running; }

  function paintTimer() {
    const swMode = timer.mode === 'stopwatch';
    const left = swMode ? swSeconds() : leftSeconds();
    const dock = $('#dock');
    const running = isRunning();

    $('#dockTime').textContent = hmsShort(left);
    $('#dockBig').innerHTML = timeHTML(left);
    $('#focusTime').innerHTML = timeHTML(left);

    const phaseWord = swMode ? 'Stopwatch' : (timer.phase === 'focus' ? 'Focus' : 'Break');
    const state = swMode
      ? (running ? 'Running' : (left > 0 ? 'Paused' : 'Ready'))
      : (running ? (timer.phase === 'focus' ? 'Focusing' : 'On a break')
        : (timer.remaining === 0 ? 'Session complete' : 'Ready'));

    const topTitle = $('#dockPhaseTop');
    if (topTitle) topTitle.textContent = phaseWord;
    $('#dockPhase').textContent = state;
    $('#dockStart').textContent = running ? 'Pause' : (swMode ? 'Start' : (timer.remaining === 0 ? 'Again' : 'Start'));
    const dt = $('#dockToggle');
    if (dt) dt.setAttribute('aria-label', running ? 'Pause the timer' : 'Start the timer');
    $('#dockLabel').textContent = running
      ? (swMode ? 'Running' : (timer.phase === 'focus' ? 'Focusing' : 'Break'))
      : (swMode ? 'Stopwatch' : 'Focus');
    $('#dockFile').textContent = timer.fileLabel || 'Not tied to a file';
    $('#focusFile').textContent = timer.fileLabel || 'Not tied to a file';
    $('#focusPhase').textContent = swMode
      ? (running ? 'Counting' : (left > 0 ? 'Paused' : 'Stopwatch ready'))
      : (running ? (timer.phase === 'focus' ? 'Focusing' : 'On a break')
        : (timer.remaining === 0 ? 'Session complete' : `${phaseWord} ready`));
    $('#focusToggle').textContent = running ? 'Pause' : 'Start';
    const fs = $('#focusSound');
    if (fs) {
      const on = amb.running && amb.name !== 'none';
      fs.hidden = !on;
      if (on) fs.textContent = ({ rain: 'Rain', wind: 'Wind', waves: 'Waves', birds: 'Birds' })[amb.name] || '';
    }
    dock.classList.toggle('is-running', running && (swMode || timer.phase === 'focus'));

    const q = swMode ? 0 : (timer.duration ? 1 - Math.max(0, Math.min(1, left / timer.duration)) : 0);
    $('#dockRing').style.setProperty('--q', q.toFixed(3));
    const fr = $('#focusRing');
    if (fr) fr.style.setProperty('--q', q.toFixed(4));
    const fm = $('#focusMode');
    if (fm) fm.classList.toggle('is-sw', swMode);

    $$('#modes button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === timer.mode)));
    ['#grpSession', '#grpBreak', '#grpAlert'].forEach(sel => { const el = $(sel); if (el) el.hidden = swMode; });
    const lapBtn = $('#dockLap');
    if (lapBtn) lapBtn.hidden = !swMode;
    const bindBtn = $('#dockBind');
    if (bindBtn) bindBtn.hidden = swMode;
    const lapsBox = $('#laps');
    if (lapsBox) {
      lapsBox.hidden = !swMode || !timer.sw.laps.length;
      if (swMode && timer.sw.laps.length) {
        lapsBox.innerHTML = timer.sw.laps.slice(-4).reverse()
          .map((ms, i) => `<div><span>Lap ${timer.sw.laps.length - i}</span><b>${hms(ms / 1000)}</b></div>`).join('');
      }
    }

    const sessionMin = Math.round(timer.duration / 60);
    $$('#sessionPresets button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.min === sessionMin && timer.duration % 60 === 0)));
    $$('#breakPresets button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.min * 60 === timer.breakDuration)));

    const active = document.activeElement;
    if (!active || !active.closest || !active.closest('.custom')) {
      const d = timer.duration;
      $('#inH').value = d >= 3600 ? Math.floor(d / 3600) : '';
      $('#inM').value = Math.floor((d % 3600) / 60) || '';
      $('#inS').value = d % 60 || '';
    }

    $$('#sounds button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sound === timer.sound)));
    const vol = $('#volume');
    if (vol && document.activeElement !== vol) vol.value = String(Math.round(timer.volume * 100));

    const today = new Date().toISOString().slice(0, 10);
    const n = timer.sessions.date === today ? timer.sessions.n : 0;
    $('#dockCount').textContent = `${n} session${n === 1 ? '' : 's'} today`;

    paintAmb();

    document.title = running
      ? `${hmsShort(left)} · ${swMode ? 'Stopwatch' : (timer.phase === 'focus' ? 'Focus' : 'Break')} — Coursework`
      : 'Coursework — BATU 2026/27';
  }

  function readCustom() {
    const h = Math.min(9, Math.max(0, parseInt($('#inH').value || '0', 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt($('#inM').value || '0', 10) || 0));
    const s = Math.min(59, Math.max(0, parseInt($('#inS').value || '0', 10) || 0));
    return h * 3600 + m * 60 + s;
  }

  function startTimer() {
    if (timer.mode === 'stopwatch') return toggleStopwatch();
    if (timer.running) {
      timer.remaining = Math.max(0, (timer.endAt - Date.now()) / 1000);
      timer.running = false; timer.endAt = null;
      saveTimer(); paintTimer(); ambStop();
      bump('#dockBig'); bump('#focusTime');
      return;
    }
    const typed = readCustom();
    if (typed >= 10 && typed !== timer.duration) setDuration(typed);
    if (timer.remaining <= 0) timer.remaining = timer.duration;
    timer.endAt = Date.now() + timer.remaining * 1000;
    timer.running = true;
    saveTimer(); paintTimer();
    ambStart();
    bump('#dockBig'); bump('#focusTime'); sfx('check');
  }

  function toggleStopwatch() {
    const sw = timer.sw;
    if (sw.running) {
      sw.accum = swElapsedMs(); sw.running = false; sw.startedAt = null;
      saveSw(); paintTimer(); ambStop(); bump('#dockBig'); bump('#focusTime');
      return;
    }
    sw.running = true; sw.startedAt = Date.now();
    saveSw(); paintTimer(); ambStart();
    bump('#dockBig'); bump('#focusTime'); sfx('check');
  }

  function lapStopwatch() {
    if (!timer.sw.running) return;
    timer.sw.laps.push(swElapsedMs());
    if (timer.sw.laps.length > 8) timer.sw.laps.shift();
    saveSw(); paintTimer(); sfx('move');
  }

  function resetTimer() {
    if (timer.mode === 'stopwatch') {
      timer.sw = { accum: 0, startedAt: null, running: false, laps: [] };
      saveSw(); paintTimer(); ambStop();
      bump('#dockBig'); bump('#focusTime');
      return;
    }
    timer.running = false; timer.endAt = null;
    timer.remaining = timer.phase === 'focus' ? timer.duration : timer.breakDuration;
    saveTimer(); paintTimer(); ambStop();
    bump('#dockBig'); bump('#focusTime');
  }

  function setDuration(seconds, opts = {}) {
    const value = Math.max(10, Math.min(9 * 3600 + 59 * 60 + 59, Math.round(seconds)));
    const restart = (secs) => {
      timer.remaining = secs;
      if (timer.running) timer.endAt = Date.now() + secs * 1000;
    };
    if (opts.breakLength) {
      timer.breakDuration = value;
      if (timer.phase === 'break') restart(value);
    } else {
      timer.duration = value;
      if (timer.phase === 'focus' || timer.remaining === 0) restart(value);
    }
    saveTimer(); paintTimer(); bump('#dockBig'); bump('#focusTime');
  }

  function applyCustomInputs() {
    const total = readCustom();
    if (total < 10) return toast('Give it at least ten seconds.');
    setDuration(total);
    const box = $('#customLen');
    if (box) { box.classList.add('on'); setTimeout(() => box.classList.remove('on'), 900); }
    toast(`Session set to ${hms(total)}`);
    sfx('check');
  }

  function setMode(mode) {
    if (mode !== 'stopwatch' && mode !== 'session') return;
    if (mode === timer.mode) return;
    if (timer.mode === 'stopwatch' && timer.sw.running) toggleStopwatch();
    if (timer.mode === 'session' && timer.running) startTimer();
    timer.mode = mode;
    LS.set('cw.tmode', mode);
    ambStop();
    paintTimer();
    sfx('move');
  }

  function completePhase() {
    timer.running = false; timer.endAt = null;
    if (timer.phase === 'focus') {
      const today = new Date().toISOString().slice(0, 10);
      timer.sessions = timer.sessions.date === today
        ? { date: today, n: timer.sessions.n + 1 }
        : { date: today, n: 1 };
      LS.set('cw.sessions', timer.sessions);
      playSound(timer.sound);
      toast('Focus done. Take the break.');
      timer.phase = 'break';
      timer.remaining = timer.breakDuration;
    } else {
      playSound(timer.sound);
      toast('Break over. Back to it.');
      timer.phase = 'focus';
      timer.remaining = timer.duration;
    }
    saveTimer(); paintTimer();
    bump('#dockBig'); bump('#focusTime');
  }

  /* --- sound: short, low, never startling ------------------- */
  let audioCtx = null;
  function audio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function tone(ctx, { freq, type = 'sine', at = 0, dur = 1.2, gain = 0.2, glideTo = null }) {
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur * 0.6);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.035);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp); amp.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  function playSound(name) {
    if (!name || name === 'none') return;
    const v = Math.max(0, Math.min(1, timer.volume));
    if (v <= 0.001) return;
    try {
      const ctx = audio();
      if (name === 'chime') {
        tone(ctx, { freq: 523.25, dur: 1.5, gain: 0.16 * v });
        tone(ctx, { freq: 659.25, at: 0.18, dur: 1.6, gain: 0.13 * v });
      } else if (name === 'bell') {
        tone(ctx, { freq: 440, type: 'triangle', dur: 2.6, gain: 0.14 * v });
        tone(ctx, { freq: 880, type: 'sine', at: 0.01, dur: 1.9, gain: 0.06 * v });
        tone(ctx, { freq: 1320, type: 'sine', at: 0.02, dur: 1.2, gain: 0.03 * v });
      } else if (name === 'tick') {
        tone(ctx, { freq: 720, glideTo: 380, type: 'sine', dur: 0.12, gain: 0.22 * v });
      }
    } catch {}
  }

  /* --- ambience: procedural background sound ----------------- */
  const amb = {
    name: LS.get('cw.amb', 'none'),
    volume: LS.get('cw.ambvol', 0.35),
    muted: LS.get('cw.mute', false),
    running: false,
    ctx: null, master: null, analyser: null, buf: null, nodes: []
  };

  function noiseBuffer(ctx, seconds) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = Math.max(-1, Math.min(1, w * 0.55 + last * 2.6));
    }
    return buf;
  }
  function loopNoise(ctx, buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    src.start();
    return src;
  }

  function buildRain(ctx, out, buf) {
    const src = loopNoise(ctx, buf);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 520;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.34;
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 1500;
    lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const drop = setInterval(() => {
      if (!amb.running || !amb.ctx) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = buf;
      s.playbackRate.value = 2 + Math.random() * 3;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = 1500 + Math.random() * 2600; bp.Q.value = 6;
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.0001, t);
      dg.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.1, t + 0.006);
      dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      s.connect(bp); bp.connect(dg); dg.connect(out);
      try { s.start(t, Math.random() * 2, 0.12); } catch {}
    }, 110);
    amb.nodes.push({ stop: () => clearInterval(drop) }, src, lfo);
  }

  function buildWind(ctx, out, buf) {
    const src = loopNoise(ctx, buf);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 340; lp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0.5;
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.045;
    const lg = ctx.createGain(); lg.gain.value = 190;
    lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.021;
    const lg2 = ctx.createGain(); lg2.gain.value = 0.16;
    lfo2.connect(lg2); lg2.connect(g.gain); lfo2.start();
    amb.nodes.push(src, lfo, lfo2);
  }

  function buildWaves(ctx, out, buf) {
    const src = loopNoise(ctx, buf);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 780; lp.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0.21;
    src.connect(lp); lp.connect(g); g.connect(out);
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.075;
    const lg = ctx.createGain(); lg.gain.value = 0.14;
    lfo.connect(lg); lg.connect(g.gain); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.031;
    const lg2 = ctx.createGain(); lg2.gain.value = 0.075;
    lfo2.connect(lg2); lg2.connect(g.gain); lfo2.start();
    amb.nodes.push(src, lfo, lfo2);
  }

  function buildBirds(ctx, out, buf) {
    const src = loopNoise(ctx, buf);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0.16;
    src.connect(bp); bp.connect(g); g.connect(out);
    const chirp = () => {
      if (!amb.running || !amb.ctx) return;
      const t0 = ctx.currentTime + 0.02;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const at = t0 + i * (0.09 + Math.random() * 0.1);
        const base = 1900 + Math.random() * 1500;
        const dur = 0.05 + Math.random() * 0.05;
        const o = ctx.createOscillator(); o.type = 'sine';
        const eg = ctx.createGain();
        const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pn) pn.pan.value = Math.random() * 1.6 - 0.8;
        o.frequency.setValueAtTime(base, at);
        o.frequency.exponentialRampToValueAtTime(base * 1.32, at + dur * 0.45);
        o.frequency.exponentialRampToValueAtTime(base * 0.88, at + dur);
        eg.gain.setValueAtTime(0.0001, at);
        eg.gain.exponentialRampToValueAtTime(0.17 + Math.random() * 0.1, at + 0.008);
        eg.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(eg);
        if (pn) { eg.connect(pn); pn.connect(out); } else { eg.connect(out); }
        try { o.start(at); o.stop(at + dur + 0.03); } catch {}
      }
    };
    const iv = setInterval(() => { if (Math.random() < 0.6) chirp(); }, 2600);
    amb.nodes.push({ stop: () => clearInterval(iv) }, src);
  }

  function ambStart() {
    if (amb.name === 'none' || amb.muted || amb.running) return;
    try {
      const ctx = audio();
      if (ctx.state === 'suspended') ctx.resume();
      amb.ctx = ctx;
      const master = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      master.gain.value = 0.0001;
      master.connect(analyser); analyser.connect(ctx.destination);
      amb.master = master; amb.analyser = analyser; amb.nodes = [];
      amb.buf = amb.buf || noiseBuffer(ctx, 3);
      const target = Math.max(0.0002, 0.9 * Math.max(0, Math.min(1, amb.volume)));
      master.gain.exponentialRampToValueAtTime(target, ctx.currentTime + 1.1);
      if (amb.name === 'rain') buildRain(ctx, master, amb.buf);
      else if (amb.name === 'wind') buildWind(ctx, master, amb.buf);
      else if (amb.name === 'waves') buildWaves(ctx, master, amb.buf);
      else if (amb.name === 'birds') buildBirds(ctx, master, amb.buf);
      amb.running = true;
    } catch (e) { amb.running = false; }
    paintAmb();
  }

  function ambStop(fade = 0.4) {
    const wasRunning = amb.running;
    amb.running = false;
    if (amb.master && amb.ctx) {
      const ctx = amb.ctx, m = amb.master, nodes = amb.nodes;
      try {
        m.gain.cancelScheduledValues(ctx.currentTime);
        m.gain.setValueAtTime(Math.max(0.0001, m.gain.value), ctx.currentTime);
        m.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + fade);
      } catch {}
      setTimeout(() => {
        nodes.forEach(n => { try { if (n && n.stop) n.stop(); } catch {} });
        try { m.disconnect(); } catch {}
      }, fade * 1000 + 80);
      amb.master = null; amb.nodes = [];
    }
    if (wasRunning) paintAmb();
  }

  function ambLevel() {
    if (!amb.analyser || !amb.running) return 0;
    const arr = new Float32Array(amb.analyser.fftSize);
    amb.analyser.getFloatTimeDomainData(arr);
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i];
    return Math.sqrt(sum / arr.length);
  }

  function setAmb(name) {
    amb.name = name;
    LS.set('cw.amb', name);
    if (amb.running) { ambStop(0.25); setTimeout(() => { if (isRunning()) ambStart(); }, 320); }
    else if (isRunning() && name !== 'none') ambStart();
    paintAmb();
    sfx('move');
  }

  function setAmbVolume(v) {
    amb.volume = Math.max(0, Math.min(1, v));
    LS.set('cw.ambvol', amb.volume);
    if (amb.master && amb.ctx) {
      try { amb.master.gain.setTargetAtTime(Math.max(0.0001, 0.9 * amb.volume), amb.ctx.currentTime, 0.06); } catch {}
    }
  }

  function setMuted(v) {
    amb.muted = !!v;
    LS.set('cw.mute', amb.muted);
    if (amb.muted) {
      if (amb.master && amb.ctx) {
        try {
          amb.master.gain.cancelScheduledValues(amb.ctx.currentTime);
          amb.master.gain.setTargetAtTime(0.0001, amb.ctx.currentTime, 0.008);
        } catch {}
      }
    } else if (isRunning() && amb.name !== 'none') {
      ambStart();
    }
    paintAmb();
  }

  function paintAmb() {
    $$('#amb button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.amb === amb.name)));
    const vol = $('#ambVol');
    if (vol && document.activeElement !== vol) vol.value = String(Math.round(amb.volume * 100));
    const m = $('#muteAll');
    if (m) {
      m.setAttribute('aria-pressed', String(amb.muted));
      const label = $('#muteLabel');
      if (label) label.textContent = amb.muted ? 'Muted' : 'Mute';
      m.title = amb.muted ? 'Unmute every sound' : 'Mute every sound';
    }
  }

  function sfx(kind) {
    if (amb.muted) return;
    try {
      const ctx = audio();
      if (ctx.state === 'suspended') ctx.resume();
      const t = ctx.currentTime;
      const cfg = ({
        open: { f0: 520, f1: 760, d: 0.13, a: 0.045 },
        move: { f0: 880, f1: 1040, d: 0.05, a: 0.026 },
        check: { f0: 340, f1: 220, d: 0.15, a: 0.05 },
        close: { f0: 620, f1: 400, d: 0.1, a: 0.032 }
      })[kind] || { f0: 600, f1: 600, d: 0.06, a: 0.028 };
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 2600;
      o.type = 'sine';
      o.frequency.setValueAtTime(cfg.f0, t);
      o.frequency.exponentialRampToValueAtTime(cfg.f1, t + cfg.d);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(cfg.a, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + cfg.d);
      o.connect(f); f.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + cfg.d + 0.03);
    } catch {}
  }

  /* --- full screen ------------------------------------------ */
  function enterFocus() {
    const el = $('#focusMode');
    el.hidden = false;
    sfx('open');
    requestAnimationFrame(() => el.classList.add('in'));
    document.body.style.overflow = 'hidden';
    LS.set('cw.full', 1);
    $('#dockPanel').hidden = true;
    paintTimer();
  }
  function exitFocus() {
    const el = $('#focusMode');
    el.classList.remove('in');
    sfx('close');
    document.body.style.overflow = '';
    LS.set('cw.full', 0);
    setTimeout(() => { el.hidden = true; }, 340);
  }

  function wireTimer() {
    $('#dockToggle').onclick = startTimer;
    $('#dockOpen').onclick = () => {
      const panel = $('#dockPanel');
      const open = panel.hidden;
      panel.hidden = !open;
      $('#dockOpen').setAttribute('aria-expanded', String(open));
      if (open) { paintTimer(); if (isRunning()) ambStart(); }
      else ambStop(0.3);
      sfx(open ? 'open' : 'close');
    };
    $('#dockClose').onclick = () => {
      $('#dockPanel').hidden = true;
      $('#dockOpen').setAttribute('aria-expanded', 'false');
      ambStop(0.3);
    };
    $('#dockStart').onclick = startTimer;
    $('#dockReset').onclick = resetTimer;
    $('#dockLap').onclick = lapStopwatch;
    $('#dockBind').onclick = bindTimerToSelection;
    $$('#modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    $('#customSet').onclick = applyCustomInputs;
    $$('#amb button').forEach(b => b.onclick = () => setAmb(b.dataset.amb));
    $('#muteAll').onclick = () => setMuted(!amb.muted);
    $('#ambVol').oninput = (e) => setAmbVolume(+e.target.value / 100);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ambStop(0.25);
      else if (isRunning() && !$('#dockPanel').hidden) ambStart();
    });
    $('#dockFull').onclick = enterFocus;
    $('#focusToggle').onclick = startTimer;
    $('#focusReset').onclick = resetTimer;
    $('#focusExit').onclick = exitFocus;

    $$('#sessionPresets button').forEach(b => b.onclick = () => {
      setDuration(+b.dataset.min * 60);
      toast(`Session ${b.dataset.min} min`);
    });
    $$('#breakPresets button').forEach(b => b.onclick = () => {
      setDuration(+b.dataset.min * 60, { breakLength: true });
      toast(`Break ${b.dataset.min} min`);
    });
    ['#inH', '#inM', '#inS'].forEach(sel => {
      const el = $(sel);
      el.addEventListener('focus', () => { try { el.select(); } catch {} });
      el.addEventListener('click', () => { if (document.activeElement === el) el.select(); });
      el.addEventListener('change', applyCustomInputs);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); applyCustomInputs(); } });
      el.addEventListener('blur', applyCustomInputs);
    });

    $$('#sounds button').forEach(b => b.onclick = () => {
      timer.sound = b.dataset.sound;
      LS.set('cw.sound', timer.sound);
      paintTimer();
      if (timer.sound !== 'none') playSound(timer.sound);
    });
    $('#previewSound').onclick = () => {
      if (timer.sound === 'none') return toast('Sound is off.');
      playSound(timer.sound);
    };
    const vol = $('#volume');
    vol.oninput = () => {
      timer.volume = Math.max(0, Math.min(1, +vol.value / 100));
      LS.set('cw.volume', timer.volume);
    };
    vol.onchange = () => { if (timer.sound !== 'none') playSound(timer.sound); };

    setInterval(() => {
      if (timer.mode === 'stopwatch') {
        if (timer.sw.running) paintTimer();
        return;
      }
      if (!timer.running) return;
      if ((timer.endAt - Date.now()) / 1000 <= 0) { completePhase(); return; }
      paintTimer();
    }, 500);

    if (LS.get('cw.full', 0)) enterFocus();
  }

  function bindTimerToSelection() {
    const row = $('.file-row.is-sel') || visibleRows()[0];
    if (!row) return toast('Open a course first, then pick a file.');
    const f = state.fileIndex.get(row.dataset.id);
    if (f.kind === 'link') return toast('That is a link, not a file to study.');
    timer.fileId = f.id;
    timer.fileLabel = `${f.title} · ${f.courseCode} ${f.weekTitle}`;
    saveTimer(); paintTimer();
    toast(`Timer tied to ${f.title}`);
  }

  /* ------------------------------------------------------------
     Keyboard
     ------------------------------------------------------------ */
  function wireKeys() {
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('#palette').hidden ? openPalette() : closePalette();
        return;
      }
      if (e.key === 'Escape') {
        if (!$('#focusMode').hidden) return exitFocus();
        if (!$('#pop').hidden) return closePop();
        if (!$('#fpanel').hidden) return closeFpanel();
        if (!$('#palette').hidden) return closePalette();
        if (!$('#help').hidden) return closeHelp();
        if (state.focusWeek) return setFocusWeek(null);
        if (!$('#dockPanel').hidden) { $('#dockPanel').hidden = true; $('#dockOpen').setAttribute('aria-expanded', 'false'); return; }
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        return;
      }
      if (typing) return;

      if (e.key === '/') {
        const s = $('#search');
        if (s) { e.preventDefault(); s.focus(); s.select(); }
        return;
      }
      if (e.key === '?') { e.preventDefault(); openHelp(); return; }
      if (e.key.toLowerCase() === 't') {
        toggleTheme();
        return;
      }
      if (state.route.name !== 'course') return;
      if (e.key.toLowerCase() === 's') { e.preventDefault(); toggleFpanel(); return; }
      if (e.key.toLowerCase() === 'c') { e.preventDefault(); clearFilters(); return; }
      if (e.key.toLowerCase() === 'w') { e.preventDefault(); focusWeekFromSelection(); return; }

      if (e.key === 'j' || e.key === 'ArrowDown' || e.key === 'k' || e.key === 'ArrowUp') {
        const rows = visibleRows();
        if (!rows.length) return;
        e.preventDefault();
        const dir = (e.key === 'j' || e.key === 'ArrowDown') ? 1 : -1;
        state.sel = Math.max(0, Math.min(rows.length - 1, (state.sel < 0 ? (dir > 0 ? -1 : 0) : state.sel) + dir));
        const row = rows[state.sel];
        selectRow(row);
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: 'nearest' });
        return;
      }
      const row = document.activeElement && document.activeElement.classList.contains('file-row')
        ? document.activeElement
        : $('.file-row.is-sel');
      if (!row) return;
      const f = state.fileIndex.get(row.dataset.id);
      if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); toggleDone(f, row); }
      if (e.key === 'o') { e.preventDefault(); openFile(f, row); }
      if (e.key === 'f') { e.preventDefault(); selectRow(row); bindTimerToSelection(); $('#dockPanel').hidden = false; $('#dockOpen').setAttribute('aria-expanded', 'true'); }
    });

    $('#themeToggle').onclick = toggleTheme;

    $('#cmdBtn').onclick = openPalette;
    const helpBtn = $('#helpBtn');
    if (helpBtn) helpBtn.onclick = openHelp;
    const helpClose = $('#helpClose');
    if (helpClose) helpClose.onclick = closeHelp;
    $('#scrim').onclick = () => {
      if (!$('#help').hidden) return closeHelp();
      closePalette();
    };
    const pi = $('#paletteInput');
    pi.addEventListener('input', () => { paletteSel = 0; renderPalette(pi.value); });
    pi.addEventListener('keydown', (e) => {
      const items = paletteItems.filtered || [];
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteSel = Math.min(items.length - 1, paletteSel + 1); paintPaletteSel(); scrollSel(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); paletteSel = Math.max(0, paletteSel - 1); paintPaletteSel(); scrollSel(); }
      if (e.key === 'Enter') { e.preventDefault(); runPaletteItem(paletteSel); }
    });
    function scrollSel() {
      const el = $('.pitem.sel');
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  }

  function openHelp() {
    $('#help').hidden = false;
    $('#scrim').hidden = false;
    requestAnimationFrame(() => $('#scrim').classList.add('in'));
  }
  function closeHelp() {
    $('#help').hidden = true;
    $('#scrim').classList.remove('in');
    setTimeout(() => { if ($('#palette').hidden) $('#scrim').hidden = true; }, 170);
  }

  /* ------------------------------------------------------------
     New files
     ------------------------------------------------------------ */
  function computeNew() {
    const all = [];
    for (const c of state.data.courses)
      for (const w of c.weeks)
        for (const f of w.files) all.push({ id: f.id, course: c.name, week: w.title, slug: c.slug, wslug: w.slug });

    const seen = state.seen;
    if (!seen) {
      LS.set('cw.seen', all.map(x => x.id));
      state.seen = all.map(x => x.id);
      return;
    }
    const seenSet = new Set(seen);
    const fresh = all.filter(x => !seenSet.has(x.id));
    const groups = new Map();
    for (const x of fresh) {
      const k = x.slug + '|' + x.wslug;
      if (!groups.has(k)) groups.set(k, { course: x.course, week: x.week, count: 0 });
      groups.get(k).count++;
    }
    state.newGroups = [...groups.values()].sort((a, b) => b.count - a.count);
    LS.set('cw.seen', all.map(x => x.id));
    state.seen = all.map(x => x.id);
  }

  /* ------------------------------------------------------------
     Boot
     ------------------------------------------------------------ */
  async function boot() {
    applyTheme(currentMode());
    const tag = $('#buildTag');
    if (tag) tag.textContent = BUILD;
    startQuotes();
    auraInit();
    spineInit();
    craftInit();
    document.addEventListener('animationend', (e) => {
      const el = e.target;
      if (el && el.classList && e.animationName === 'rowIn'
        && (el.classList.contains('course-row') || el.classList.contains('file-row'))) {
        el.style.animation = 'none';
      }
    });
    wireTimer();
    wireKeys();
    wireFpanel();
    loadTimer();

    const quoteBtn = $('#quote');
    if (quoteBtn) quoteBtn.onclick = rotateQuote;

    const buildBtn = $('#buildBtn');
    if (buildBtn) buildBtn.onclick = async () => {
      const txt = 'build ' + BUILD;
      try {
        await navigator.clipboard.writeText(txt);
        toast('Copied "' + txt + '"');
      } catch (err) {
        toast(txt);
      }
    };

    try {
      const res = await fetch('data.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
    } catch (err) {
      $('#view').innerHTML = `<div class="empty"><div class="display">The file list did not load.</div>
        <p>Check the connection and reload. (${esc(err.message)})</p></div>`;
      return;
    }

    for (const c of state.data.courses)
      for (const w of c.weeks)
        for (const f of w.files)
          state.fileIndex.set(f.id, { ...f, weekSlug: w.slug, weekTitle: w.title, courseCode: c.code });

    computeNew();
    paletteItems = buildIndex();

    const gen = new Date(state.data.generated);
    const synced = $('#synced');
    if (synced) {
      const diffH = Math.round((Date.now() - gen.getTime()) / 3600000);
      synced.textContent = diffH < 1 ? 'synced just now'
        : diffH < 24 ? `synced ${diffH} h ago`
          : `synced ${Math.round(diffH / 24)} d ago`;
    }

    render();
    window.addEventListener('hashchange', render);

    window.__cw = {
      state, timer, amb,
      ambLevel: () => ambLevel(),
      ambGain: () => (amb.master ? amb.master.gain.value : 0),
      ctxState: () => (amb.ctx ? amb.ctx.state : 'none')
    };
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
