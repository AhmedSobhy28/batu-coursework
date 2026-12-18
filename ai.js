/* The study assistant.
 *
 * One button on every file row opens a panel that explains that lecture or
 * sheet in Arabic: a plain explanation, an Egyptian-Arabic version, key
 * points, an example and exam-style questions.
 *
 * The work happens on the proxy (see the batu-study-ai project): the free
 * model keys live there as environment variables, so nothing secret is in
 * this file. The browser only sends the extracted text and a passphrase.
 *
 * Off unless CW_AI_CONFIG.enabled is true, or the page is opened with ?ai=1.
 */
(() => {
  'use strict';

  const CFG = Object.assign(
    { enabled: false, proxy: '', pass: '', label: 'شرح' },
    window.CW_AI_CONFIG || {}
  );

  const FLAG = (() => {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('ai') === '1') { localStorage.setItem('cw.ai.flag', '1'); return true; }
      if (q.get('ai') === '0') { localStorage.removeItem('cw.ai.flag'); return false; }
      if (CFG.enabled) return true;
      return localStorage.getItem('cw.ai.flag') === '1';
    } catch {
      return Boolean(CFG.enabled);
    }
  })();
  if (!FLAG || !CFG.proxy) return;

  const CACHE_KEY = 'cw.ai.cache';
  const MAX_CACHE = 40;
  const MIN_TEXT = 200;

  const TABS = [
    { k: 'explain', label: 'شرح' },
    { k: 'ammiya', label: 'بالعامية' },
    { k: 'points', label: 'نقاط' },
    { k: 'example', label: 'مثال' },
    { k: 'questions', label: 'أسئلة' },
  ];

  const cacheGet = () => {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { return {}; }
  };
  const cacheSet = (id, entry) => {
    const all = cacheGet();
    all[id] = entry;
    const ids = Object.keys(all).sort((a, b) => (all[b].t || 0) - (all[a].t || 0));
    for (const extra of ids.slice(MAX_CACHE)) delete all[extra];
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(all)); } catch { /* full */ }
  };

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* A small markdown subset. The models write headings, bullets, bold and the
     occasional inline code; anything else stays a plain paragraph. */
  function md(src) {
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let out = '';
    let list = false;
    const closeList = () => { if (list) { out += '</ul>'; list = false; } };
    const inline = (s) =>
      esc(s)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*\*/g, '') // a stray marker the model left unpaired
        .replace(/`([^`]+)`/g, '<code>$1</code>');

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { closeList(); continue; }
      const heading = line.match(/^#{1,4}\s+(.*)$/);
      if (heading) { closeList(); out += `<h4>${inline(heading[1])}</h4>`; continue; }
      if (/^[-*•]\s+/.test(line)) {
        if (!list) { out += '<ul>'; list = true; }
        out += `<li>${inline(line.replace(/^[-*•]\s+/, ''))}</li>`;
        continue;
      }
      if (/^\d+[.)]\s+/.test(line)) {
        if (!list) { out += '<ul>'; list = true; }
        out += `<li>${inline(line.replace(/^\d+[.)]\s+/, ''))}</li>`;
        continue;
      }
      closeList();
      if (/^(س\s?\d*|السؤال)\s*[:：]/.test(line)) { out += `<p class="ai-q">${inline(line)}</p>`; continue; }
      if (/^(ج\s?\d*|الإجابة)\s*[:：]/.test(line)) { out += `<p class="ai-a">${inline(line)}</p>`; continue; }
      if (/^\*\*[^*]+\*\*$/.test(line)) { out += `<h4>${inline(line.replace(/\*\*/g, ''))}</h4>`; continue; }
      out += `<p>${inline(line)}</p>`;
    }
    closeList();
    return out;
  }

  const plain = (src) => String(src || '').replace(/\*\*/g, '').replace(/`/g, '').trim();
  const clock = (t) => {
    try {
      return new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
    } catch { return ''; }
  };

  /* ------------------------------------------------------------------ panel */

  let dom = null;
  let current = null; // {file, ctx, controller}
  let lastFocus = null;

  function build() {
    const scrim = document.createElement('div');
    scrim.className = 'ai-scrim';
    scrim.hidden = true;

    const panel = document.createElement('aside');
    panel.className = 'ai-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'شرح بالعربي');
    panel.hidden = true;
    panel.innerHTML = `
      <div class="ai-head">
        <div class="ai-head-main">
          <div class="ai-eyebrow"><span id="aiMeta">ملف</span></div>
          <div class="ai-title" id="aiTitle" dir="auto">—</div>
        </div>
        <button class="ai-close" id="aiClose" type="button" aria-label="اقفل">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.6 1.6l8.8 8.8M10.4 1.6l-8.8 8.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="ai-tabs" id="aiTabs" role="tablist"></div>
      <div class="ai-body" id="aiBody"></div>
      <div class="ai-foot">
        <div class="ai-chips" id="aiChips"></div>
        <span class="ai-stamp" id="aiStamp"></span>
        <button class="ai-btn" id="aiAgain" type="button">جديد</button>
        <button class="ai-btn" id="aiCopy" type="button">كوبي</button>
      </div>`;
    document.body.append(scrim, panel);

    dom = {
      scrim, panel,
      title: panel.querySelector('#aiTitle'),
      meta: panel.querySelector('#aiMeta'),
      tabs: panel.querySelector('#aiTabs'),
      body: panel.querySelector('#aiBody'),
      chips: panel.querySelector('#aiChips'),
      stamp: panel.querySelector('#aiStamp'),
      again: panel.querySelector('#aiAgain'),
      copy: panel.querySelector('#aiCopy'),
    };

    for (const t of TABS) {
      const b = document.createElement('button');
      b.className = 'ai-tab';
      b.type = 'button';
      b.dataset.tab = t.k;
      b.textContent = t.label;
      b.onclick = () => showTab(t.k);
      dom.tabs.append(b);
    }

    panel.querySelector('#aiClose').onclick = close;
    scrim.onclick = close;
    dom.again.onclick = () => { if (current) run(current.file, current.ctx, true); };
    dom.copy.onclick = copyTab;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel.classList.contains('is-open')) { e.preventDefault(); close(); }
    });
  }

  function openPanel() {
    lastFocus = document.activeElement;
    dom.scrim.hidden = false;
    dom.panel.hidden = false;
    // Force one layout pass so the slide-in transition actually runs.
    void dom.panel.offsetWidth;
    dom.scrim.classList.add('is-open');
    dom.panel.classList.add('is-open');
    document.documentElement.classList.add('ai-lock');
    dom.panel.querySelector('#aiClose').focus();
  }

  function close() {
    if (!dom) return;
    if (current && current.controller) current.controller.abort();
    current = null;
    dom.scrim.classList.remove('is-open');
    dom.panel.classList.remove('is-open');
    document.documentElement.classList.remove('ai-lock');
    setTimeout(() => {
      dom.scrim.hidden = true;
      dom.panel.hidden = true;
    }, 320);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function setTabs(active, available) {
    for (const b of dom.tabs.querySelectorAll('.ai-tab')) {
      b.classList.toggle('is-on', b.dataset.tab === active);
      b.disabled = !available || !available[b.dataset.tab];
    }
  }

  function showTab(key) {
    if (!current || !current.result) return;
    const secs = current.result.sections || {};
    if (!secs[key]) return;
    setTabs(key, secs);
    dom.body.innerHTML = md(secs[key]);
    dom.body.scrollTop = 0;
  }

  async function copyTab() {
    if (!current || !current.result) return;
    const key = current.tab || 'explain';
    const sec = current.result.sections[key];
    if (!sec) return;
    const label = (TABS.find((t) => t.k === key) || {}).label || '';
    const text = `${current.file.title} — ${label}\n\n${plain(sec)}`;
    try {
      await navigator.clipboard.writeText(text);
      dom.copy.textContent = 'اتكوبى';
      setTimeout(() => { dom.copy.textContent = 'كوبي'; }, 1400);
    } catch {
      dom.copy.textContent = 'مش قادر';
      setTimeout(() => { dom.copy.textContent = 'كوبي'; }, 1400);
    }
  }

  /* -------------------------------------------------------------- the fetch */

  function chipsFor(providers) {
    dom.chips.innerHTML = '';
    for (const p of providers) {
      const el = document.createElement('span');
      el.className = 'ai-chip';
      el.dataset.id = p.id;
      el.innerHTML = `<i></i>${esc(p.label || p.id)}`;
      dom.chips.append(el);
    }
  }

  function chip(id, state, note) {
    const el = dom.chips.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    el.dataset.state = state;
    if (note) el.title = note;
  }

  function statusLine(text, state) {
    const el = document.createElement('div');
    el.className = 'ai-status-line';
    el.dataset.state = state || 'run';
    el.innerHTML = `<span class="ai-dot"></span><span>${esc(text)}</span>`;
    return el;
  }

  async function getText(id) {
    const url = new URL('text/' + id + '.txt', document.baseURI).href;
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) return '';
    return (await res.text()) || '';
  }

  async function run(file, ctx, force) {
    if (!dom) build();
    const controller = new AbortController();
    current = { file, ctx, controller, result: null, tab: 'explain' };

    dom.title.textContent = file.title;
    dom.meta.textContent = [ctx.course, ctx.week, file.kind].filter(Boolean).join(' · ');
    dom.chips.innerHTML = '';
    dom.stamp.textContent = '';
    dom.again.disabled = true;
    dom.copy.disabled = true;
    setTabs('explain', null);
    dom.body.innerHTML =
      '<div class="ai-status" id="aiStatus"></div>' +
      '<div class="ai-skel"></div><div class="ai-skel"></div><div class="ai-skel"></div><div class="ai-skel"></div>';
    openPanel();

    const status = dom.body.querySelector('#aiStatus');

    const cached = cacheGet()[file.id];
    if (cached && cached.sections && !force) {
      paint(cached);
      return;
    }

    let text = '';
    try {
      text = await getText(file.id);
    } catch {
      text = '';
    }
    if (text.trim().length < MIN_TEXT) {
      dom.body.innerHTML =
        '<div class="ai-note"><b>الملف ده صور مش نص.</b><br>' +
        'المحاضرة دي محفوظة كصور (سكان أو مكتوبة بإيد)، فمفيش نص أقدر أشرح منه. ' +
        'تقدر تفتح الملف نفسه من زرار Open.</div>';
      dom.again.disabled = false;
      return;
    }

    const phases = [
      { id: 'gemini', label: 'Gemini' },
      { id: 'groq', label: 'Groq' },
      { id: 'openrouter', label: 'GLM' },
    ];
    chipsFor(phases);
    for (const p of phases) chip(p.id, 'run');
    status.append(statusLine('بيبعت المحاضرة للموديلات…', 'run'));

    let result = null;
    try {
      const res = await fetch(CFG.proxy, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-study-pass': CFG.pass },
        body: JSON.stringify({
          fileId: file.id,
          title: file.title,
          course: ctx.course || '',
          week: ctx.week || '',
          kind: file.kind || '',
          text,
        }),
      });

      if (!res.ok) {
        let msg = `خطأ ${res.status}`;
        try {
          const j = await res.json();
          if (j && j.error) msg = j.error;
        } catch { /* keep the status */ }
        throw new Error(msg);
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          let ev;
          try { ev = JSON.parse(line); } catch { continue; }

          if (ev.type === 'start') {
            chipsFor(ev.providers);
            for (const p of ev.providers) chip(p.id, 'run');
          } else if (ev.type === 'draft') {
            chip(ev.id, ev.ok ? 'ok' : 'bad', ev.ok ? `${Math.round(ev.ms / 100) / 10}s` : ev.error);
            const done = dom.chips.querySelectorAll('[data-state="ok"],[data-state="bad"]').length;
            if (done === 1) {
              const l = statusLine('الموديلات بترد…', 'run');
              status.append(l);
            }
          } else if (ev.type === 'stage') {
            status.append(statusLine(ev.label, ev.stage === 'merge-failed' ? 'bad' : 'run'));
          } else if (ev.type === 'error') {
            throw new Error(ev.error + (ev.detail ? ' — ' + ev.detail : ''));
          } else if (ev.type === 'result') {
            result = ev;
          }
        }
      }
      if (!result) throw new Error('الرد قطع قبل النهاية');
    } catch (err) {
      if (controller.signal.aborted) return;
      dom.body.innerHTML = `<div class="ai-note ai-err"><b>مش عارف أشرح دلوقتي.</b><br>${esc(
        err.message || err
      )}<br><br>لو المشكلة في الكود (bad passphrase) أو الحد اليومي، قول لأحمد.</div>`;
      dom.again.disabled = false;
      return;
    }

    const entry = {
      t: Date.now(),
      sections: result.sections || {},
      providers: result.providers || [],
      editor: result.editor || null,
      ms: result.ms || 0,
    };
    cacheSet(file.id, entry);
    paint(entry);
  }

  function paint(entry) {
    if (!current) return;
    current.result = entry;
    dom.body.innerHTML = '';
    const secs = entry.sections || {};
    const first = TABS.find((t) => secs[t.k]) || { k: 'explain' };
    current.tab = first.k;
    setTabs(first.k, secs);
    dom.body.innerHTML = md(secs[first.k] || '');

    const live = entry.providers || [];
    chipsFor(
      live.length
        ? live.map((p) => ({ id: p.id, label: p.label }))
        : [{ id: 'gemini', label: 'Gemini' }]
    );
    for (const p of live) chip(p.id, p.ok ? 'ok' : 'bad', p.ok ? `${Math.round(p.ms / 100) / 10}s` : p.error);

    const used = live.filter((p) => p.ok).length;
    dom.stamp.textContent = entry.t
      ? `${used}/${live.length || used} موديل · ${clock(entry.t)}`
      : '';
    dom.again.disabled = false;
    dom.copy.disabled = false;
  }

  /* ------------------------------------------------------------- entry point */

  function fileCtx(file) {
    const route = window.CW_ROUTE && window.CW_ROUTE();
    return route || { course: '', week: '' };
  }

  window.CW_AI = {
    enabled: true,
    open(file, ctx) {
      run(file, ctx || fileCtx(file), false);
    },
    clear() {
      try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
    },
  };

  // Each tab switch keeps the chosen section visible while the panel is open.
  document.addEventListener('click', (e) => {
    const tab = e.target.closest && e.target.closest('.ai-tab');
    if (!tab || !current) return;
    current.tab = tab.dataset.tab;
  }, true);
})();
