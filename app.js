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

  const state = {
    data: null,
    done: new Set(LS.get('cw.done', [])),
    collapsed: new Set(LS.get('cw.collapsed', [])),
    seen: LS.get('cw.seen', null),
    filter: 'all',
    query: '',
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
    state.query = '';
    const anchor = state.route.name === 'course' && state.route.week ? state.route.week : null;
    const paint = () => {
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
    if (!anchor && document.startViewTransition && !reduced()) document.startViewTransition(paint);
    else paint();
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
        return `<i style="--h:${wp.pct}" title="${esc(w.title)}"></i>`;
      }).join('');
      return `
      <a class="course-row" href="#/c/${c.slug}" style="--i:${Math.min(i, 14)}">
        <span class="course-idx">${pad2(i + 1)}</span>
        <div class="course-main">
          <div class="course-name" dir="auto">${esc(c.name)}</div>
          <div class="course-note">${empty ? 'no files posted yet' : `${c.weeks.length} weeks · ${p.total} files`}</div>
        </div>
        <span class="leader" aria-hidden="true"></span>
        <span class="weekstrip" aria-hidden="true">${strip}</span>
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
            <div class="meter-num">${pct}%</div>
            <div class="mono meter-label">${totals.done} of ${totals.files} files</div>
            <div class="bar"><i style="--p:${pct}%"></i></div>
          </div>
          <div class="meter">
            <div class="meter-num">${totals.weeks}</div>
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

    const weeks = c.weeks.map(w => {
      const wp = weekProgress(w);
      const collapsed = state.collapsed.has(w.slug);
      const sub = w.topic ? esc(w.topic) : kindSummary(w);
      const files = w.files.map((f, fi) => fileRowHTML(f, fi)).join('');
      return `
      <section class="week${collapsed ? ' is-collapsed' : ''}" id="wk-${w.slug}" data-week="${w.slug}">
        <div class="week-head" role="button" tabindex="0" aria-expanded="${!collapsed}" aria-controls="wkf-${w.slug}">
          <div class="week-num">${pad2(w.n)}</div>
          <div class="week-main">
            <div class="week-title">${esc(w.title)} <span class="tag">${wp.total} file${wp.total === 1 ? '' : 's'}${wp.links ? ` + ${wp.links} link${wp.links === 1 ? '' : 's'}` : ''}</span></div>
            <div class="week-sub">${sub}</div>
          </div>
          <span class="leader" aria-hidden="true"></span>
          <div class="week-side">
            <div class="bar"><i style="--p:${wp.pct}%"></i></div>
            <span class="week-pct">${wp.pct}%</span>
            <span class="week-caret" aria-hidden="true">
              <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            </span>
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
          <div class="course-meter-top"><span class="mono">Course progress</span><span class="course-meter-num">${p.pct}%</span></div>
          <div class="bar"><i style="--p:${p.pct}%"></i></div>
        </div>
      </header>
      <div class="toolbar">
        <label class="search">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.4 10.4 14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          <input id="search" type="search" placeholder="Filter files in ${esc(c.code)}" autocomplete="off" aria-label="Filter files">
          <kbd>/</kbd>
        </label>
        <div class="chips" role="group" aria-label="Filter by kind">${chips}</div>
        <div class="toolbar-right">
          <button class="icon-btn" id="collapseAll" type="button" title="Collapse all weeks" aria-label="Collapse all weeks">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 5.5h10M2 9h10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
          </button>
        </div>
      </div>
      ${courseNewBanner(c)}
      ${c.weeks.length ? `<div class="weeks" id="weeks">${weeks}</div>` : `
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

  function fileRowHTML(f, i = 0) {
    const done = state.done.has(f.id);
    const link = f.kind === 'link';
    return `
    <div class="file-row${done ? ' is-done' : ''}${link ? ' is-link' : ''}" data-id="${f.id}" tabindex="0" role="listitem"
         style="--i:${Math.min(i, 16)}"
         data-search="${esc((f.title + ' ' + kindLabel(f.kind)).toLowerCase())}">
      ${link ? `<span class="check check-link" aria-hidden="true">
        <svg width="9" height="9" viewBox="0 0 10 10"><path d="M4 6l2-2M3.4 7.2 2.2 8.4a1.7 1.7 0 1 1-2.4-2.4L1 4.8M6.6 2.8 7.8 1.6a1.7 1.7 0 1 1 2.4 2.4L9 5.2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      </span>` : `<button class="check" type="button" aria-pressed="${done}" aria-label="Mark ${esc(f.title)} ${done ? 'not done' : 'done'}">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.2l2.3 2.3L8.5 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`}
      <div class="file-main">
        <span class="file-kind" style="--kind:var(${kindVar(f.kind)})">${kindLabel(f.kind)}</span>
        <span class="file-title" dir="auto">${esc(f.title)}</span>
        <span class="file-lead" aria-hidden="true"></span>
        <span class="file-ext">${f.ext === 'link' ? 'link' : (f.ext || 'file')}</span>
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

    if (state.route.name === 'course') wireCourse();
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

    $$('.week-head').forEach(h => {
      const toggle = () => {
        const week = h.closest('.week');
        const slug = week.dataset.week;
        const collapse = !week.classList.contains('is-collapsed');
        animateWeek(week, collapse);
        h.setAttribute('aria-expanded', String(!collapse));
        if (collapse) state.collapsed.add(slug); else state.collapsed.delete(slug);
        LS.set('cw.collapsed', [...state.collapsed]);
      };
      h.onclick = (e) => { if (!e.target.closest('a')) toggle(); };
      h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
    });

    $$('.file-row').forEach(row => {
      const f = state.fileIndex.get(row.dataset.id);
      row.querySelector('.check').onclick = (e) => { e.stopPropagation(); toggleDone(f, row); };
      row.addEventListener('click', (e) => {
        if (e.target.closest('.file-open') || e.target.closest('.check')) return;
        openFile(f, row);
      });
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); openFile(f, row); }
      });
      row.addEventListener('focus', () => { selectRow(row); });
    });

    const chips = $$('.chip');
    chips.forEach(ch => ch.onclick = () => {
      state.filter = ch.dataset.filter;
      chips.forEach(c => c.setAttribute('aria-pressed', String(c === ch)));
      applyFilter();
    });

    const search = $('#search');
    if (search) {
      search.value = state.query;
      search.addEventListener('input', () => { state.query = search.value.trim().toLowerCase(); applyFilter(); });
    }

    const collapseAll = $('#collapseAll');
    if (collapseAll) collapseAll.onclick = () => {
      const weeks = $$('.week');
      const anyOpen = weeks.some(w => !w.classList.contains('is-collapsed'));
      weeks.forEach(w => {
        animateWeek(w, anyOpen);
        w.querySelector('.week-head').setAttribute('aria-expanded', String(!anyOpen));
        if (anyOpen) state.collapsed.add(w.dataset.week); else state.collapsed.delete(w.dataset.week);
      });
      LS.set('cw.collapsed', [...state.collapsed]);
      collapseAll.title = anyOpen ? 'Expand all weeks' : 'Collapse all weeks';
    };

    applyFilter();
  }

  function applyFilter() {
    const q = state.query;
    const kind = state.filter;
    let visible = 0;
    $$('.week').forEach(weekEl => {
      let shown = 0;
      $$('.file-row', weekEl).forEach(row => {
        const f = state.fileIndex.get(row.dataset.id);
        const okKind = kind === 'all' || f.kind === kind;
        const okText = !q || row.dataset.search.includes(q) || (weekEl.querySelector('.week-sub') || {}).textContent?.toLowerCase().includes(q);
        const show = okKind && okText;
        row.style.display = show ? '' : 'none';
        if (show) shown++;
      });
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
        emptyEl.innerHTML = `<div class="display">No file matches that.</div><p>Try another word, or switch the filter back to all files.</p>`;
        weeksBox.appendChild(emptyEl);
      }
    } else if (emptyEl) emptyEl.remove();
    state.sel = -1;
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
    const nowDone = !state.done.has(f.id);
    if (nowDone) state.done.add(f.id); else state.done.delete(f.id);
    LS.set('cw.done', [...state.done]);
    row.classList.toggle('is-done', nowDone);
    const btn = row.querySelector('.check');
    btn.setAttribute('aria-pressed', String(nowDone));
    btn.setAttribute('aria-label', `Mark ${f.title} ${nowDone ? 'not done' : 'done'}`);
    updateProgress();
    if (timer.fileId === f.id && nowDone) { /* keep the timer running */ }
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

  function score(hay, q) {
    if (!q) return 1;
    const tokens = q.split(/\s+/).filter(Boolean);
    let total = 0;
    for (const token of tokens) {
      const at = hay.indexOf(token);
      if (at >= 0) { total += 100 - Math.min(at, 80); continue; }
      let i = 0, hit = 0;
      for (const ch of token) {
        const p = hay.indexOf(ch, i);
        if (p === -1) return 0;
        hit++; i = p + 1;
      }
      total += hit;
    }
    return total;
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
  }
  function closePalette() {
    const p = $('#palette'), s = $('#scrim');
    p.classList.remove('in'); s.classList.remove('in');
    setTimeout(() => { p.hidden = true; s.hidden = true; }, 170);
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
      html += `<div class="pitem${i === paletteSel ? ' sel' : ''}" data-i="${i}" style="--i:${Math.min(i, 18)}" role="option" aria-selected="${i === paletteSel}">
        <span class="pi">${icon}</span>
        <span class="pt" dir="auto">${esc(it.label)}</span>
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
  }

  function paintPaletteSel() {
    $$('.pitem').forEach(el => {
      const on = +el.dataset.i === paletteSel;
      el.classList.toggle('sel', on);
      el.setAttribute('aria-selected', String(on));
    });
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
    sessions: LS.get('cw.sessions', { date: '', n: 0 })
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

  function leftSeconds() {
    return timer.running ? Math.max(0, (timer.endAt - Date.now()) / 1000) : timer.remaining;
  }

  function paintTimer() {
    const left = leftSeconds();
    const big = hms(left);
    const dock = $('#dock');

    $('#dockTime').textContent = hmsShort(left);
    $('#dockBig').innerHTML = timeHTML(left);
    $('#focusTime').innerHTML = timeHTML(left);

    const phaseWord = timer.phase === 'focus' ? 'Focus' : 'Break';
    const state = timer.running ? (timer.phase === 'focus' ? 'Focusing' : 'On a break')
      : (timer.remaining === 0 ? 'Session complete' : 'Ready');

    $('#dockPhaseTop').textContent = phaseWord;
    $('#dockPhase').textContent = state;
    $('#dockStart').textContent = timer.running ? 'Pause' : (timer.remaining === 0 ? 'Again' : 'Start');
    const dt = $('#dockToggle');
    if (dt) dt.setAttribute('aria-label', timer.running ? 'Pause the timer' : 'Start the timer');
    $('#dockLabel').textContent = timer.running ? (timer.phase === 'focus' ? 'Focusing' : 'Break') : 'Focus';
    $('#dockFile').textContent = timer.fileLabel || 'Not tied to a file';
    $('#focusFile').textContent = timer.fileLabel || 'Not tied to a file';
    $('#focusPhase').textContent = timer.running
      ? (timer.phase === 'focus' ? 'Focusing' : 'On a break')
      : (timer.remaining === 0 ? 'Session complete' : `${phaseWord} ready`);
    $('#focusToggle').textContent = timer.running ? 'Pause' : 'Start';
    dock.classList.toggle('is-running', timer.running && timer.phase === 'focus');

    const q = timer.duration ? 1 - Math.max(0, Math.min(1, left / timer.duration)) : 0;
    $('#dockRing').style.setProperty('--q', q.toFixed(3));

    const sessionMin = Math.round(timer.duration / 60);
    $$('#sessionPresets button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.min === sessionMin && timer.duration % 60 === 0)));
    $$('#breakPresets button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.min * 60 === timer.breakDuration)));

    const active = document.activeElement;
    if (!active || !active.closest || !active.closest('.timer-custom')) {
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

    document.title = timer.running
      ? `${hmsShort(left)} · ${timer.phase === 'focus' ? 'Focus' : 'Break'} — Coursework`
      : 'Coursework — BATU 2026/27';
  }

  function startTimer() {
    if (timer.running) {
      timer.remaining = Math.max(0, (timer.endAt - Date.now()) / 1000);
      timer.running = false; timer.endAt = null;
      saveTimer(); paintTimer();
      bump('#dockBig'); bump('#focusTime');
      return;
    }
    if (timer.remaining <= 0) timer.remaining = timer.duration;
    timer.endAt = Date.now() + timer.remaining * 1000;
    timer.running = true;
    saveTimer(); paintTimer();
    bump('#dockBig'); bump('#focusTime');
  }

  function resetTimer() {
    timer.running = false; timer.endAt = null;
    timer.remaining = timer.phase === 'focus' ? timer.duration : timer.breakDuration;
    saveTimer(); paintTimer();
  }

  function setDuration(seconds, opts = {}) {
    const value = Math.max(10, Math.min(23 * 3600 + 3599, Math.round(seconds)));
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
    const h = Math.min(23, Math.max(0, parseInt($('#inH').value || '0', 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt($('#inM').value || '0', 10) || 0));
    const s = Math.min(59, Math.max(0, parseInt($('#inS').value || '0', 10) || 0));
    const total = h * 3600 + m * 60 + s;
    if (total < 10) return toast('Give it at least ten seconds.');
    setDuration(total);
    toast(`Session set to ${hms(total)}`);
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

  /* --- full screen ------------------------------------------ */
  function enterFocus() {
    const el = $('#focusMode');
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('in'));
    document.body.style.overflow = 'hidden';
    LS.set('cw.full', 1);
    $('#dockPanel').hidden = true;
    paintTimer();
  }
  function exitFocus() {
    const el = $('#focusMode');
    el.classList.remove('in');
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
      if (open) paintTimer();
    };
    $('#dockClose').onclick = () => {
      $('#dockPanel').hidden = true;
      $('#dockOpen').setAttribute('aria-expanded', 'false');
    };
    $('#dockStart').onclick = startTimer;
    $('#dockReset').onclick = resetTimer;
    $('#dockBind').onclick = bindTimerToSelection;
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
        if (!$('#palette').hidden) return closePalette();
        if (!$('#help').hidden) return closeHelp();
        if (!$('#dockPanel').hidden) { $('#dockPanel').hidden = true; return; }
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
    $('#scrim').onclick = closePalette;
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
    wireTimer();
    wireKeys();
    loadTimer();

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
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
