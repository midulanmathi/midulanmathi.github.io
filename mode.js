(() => {
  const KEY = 'site-mode';
  const root = document.documentElement;

  function readSaved() {
    try {
      return window.localStorage.getItem(KEY) === 'direct' ? 'direct' : 'crt';
    } catch {
      return 'crt';
    }
  }

  function save(mode) {
    try {
      if (mode === 'direct') window.localStorage.setItem(KEY, 'direct');
      else window.localStorage.removeItem(KEY);
    } catch {}
  }

  function current() {
    return root.dataset.mode === 'direct' ? 'direct' : 'crt';
  }

  function syncButtons(mode) {
    document.querySelectorAll('.mode-switch button[data-mode]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode));
    });
  }

  function setMode(mode) {
    const next = mode === 'direct' ? 'direct' : 'crt';
    if (next === 'direct') root.dataset.mode = 'direct';
    else delete root.dataset.mode;
    save(next);
    syncButtons(next);
    window.dispatchEvent(new CustomEvent('sitemodechange', { detail: { mode: next } }));
    return next;
  }

  if (!root.dataset.mode && readSaved() === 'direct') {
    root.dataset.mode = 'direct';
  }

  window.siteMode = {
    get: current,
    set: setMode,
    toggle: () => setMode(current() === 'direct' ? 'crt' : 'direct'),
  };

  function bindOrMountSwitch() {
    const existing = document.querySelectorAll('.mode-switch button[data-mode]');
    if (existing.length) {
      existing.forEach(btn => {
        btn.addEventListener('click', () => setMode(btn.dataset.mode));
      });
      syncButtons(current());
      return;
    }

    const nav = document.querySelector('.strip-nav, .front-nav');
    if (!nav) return;
    const wrap = document.createElement('span');
    wrap.className = 'mode-switch';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Display style');

    const crtBtn = document.createElement('button');
    crtBtn.type = 'button';
    crtBtn.dataset.mode = 'crt';
    crtBtn.textContent = 'visual';
    crtBtn.title = 'Visual CRT atmosphere and specimen';

    const dirBtn = document.createElement('button');
    dirBtn.type = 'button';
    dirBtn.dataset.mode = 'direct';
    dirBtn.textContent = 'minimal';
    dirBtn.title = 'Minimal high-contrast view without visual atmosphere';

    crtBtn.addEventListener('click', () => setMode('crt'));
    dirBtn.addEventListener('click', () => setMode('direct'));

    wrap.append(crtBtn, dirBtn);
    nav.appendChild(wrap);
    syncButtons(current());
  }

  function mountBenchClock() {
    const el = document.getElementById('bench-clock');
    if (!el || typeof Intl === 'undefined') return;
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Toronto',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    let timer = null;
    const tick = () => {
      el.textContent = `hamilton · ${fmt.format(new Date()).replace(/\s+/g, ' ')}`;
    };
    const syncTimer = () => {
      if (timer) { window.clearInterval(timer); timer = null; }
      tick();
      if (!document.hidden && current() !== 'direct') {
        timer = window.setInterval(tick, 30000);
      }
    };
    document.addEventListener('visibilitychange', syncTimer);
    window.addEventListener('sitemodechange', syncTimer);
    syncTimer();
  }

  bindOrMountSwitch();
  mountBenchClock();
})();
