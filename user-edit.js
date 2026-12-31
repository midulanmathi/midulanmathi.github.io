(() => {
  const target = document.getElementById('alias-text');
  const caret = document.getElementById('edit-caret');
  const badge = document.getElementById('buf-state');
  const toggle = document.getElementById('alias-toggle');

  // High-res CRT scan-in portrait modal
  const portraitBtn = document.getElementById('portrait-toggle');
  const modal = document.getElementById('portrait-modal');
  const modalClose = document.getElementById('portrait-close');
  const scanWrap = document.getElementById('portrait-scan');

  if (portraitBtn && modal && typeof modal.showModal === 'function') {
    portraitBtn.addEventListener('click', () => {
      if (scanWrap) {
        scanWrap.classList.remove('scanning');
        void scanWrap.offsetWidth;
        scanWrap.classList.add('scanning');
      }
      modal.showModal();
    });
    modalClose?.addEventListener('click', () => modal.close());
    modal.addEventListener('click', e => {
      if (e.target === modal) modal.close();
    });
  }

  if (!target || !caret) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) {
    // Replace inert button with static text for reduced-motion users
    if (toggle && toggle.parentNode) {
      const span = document.createElement('span');
      span.id = 'alias-text';
      span.textContent = target.textContent;
      toggle.replaceWith(span);
    }
    return;
  }

  // Full standalone phrases in one consistent serif font; stays on real name for 10s
  const phrases = [
    { text: 'i’m midulan mathinathan.', aside: false, hold: 10000 },
    { text: 'i’m 0x6.mm.', aside: false, hold: 2600 },
    { text: 'wait, are my personal files still on here?', aside: true, hold: 2800 },
    { text: 'building from signals to silicon.', aside: false, hold: 2600 },
  ];

  let idx = 0;
  let pos = 0;
  let phase = 'intro';
  let locked = false;
  let timer = null;

  function setEditing(isEditing, label) {
    caret.classList.toggle('active', isEditing);
    if (badge) {
      badge.classList.toggle('editing', isEditing);
      badge.textContent = label || (isEditing ? 'modified' : 'saved');
    }
  }

  function renderSlice(phrase, n) {
    target.textContent = phrase.text.slice(0, n);
    target.classList.toggle('alias-aside', Boolean(phrase.aside));
  }

  function step() {
    if (locked) return;
    const cur = phrases[idx];

    if (phase === 'intro' || phase === 'type') {
      setEditing(true, 'modified');
      pos += 1;
      renderSlice(cur, pos);
      if (pos >= cur.text.length) {
        phase = 'hold';
        setEditing(false, 'saved');
        timer = window.setTimeout(step, cur.hold);
      } else {
        const jitter = cur.text[pos - 1] === ' ' ? 50 : (30 + ((pos * 19) % 22));
        timer = window.setTimeout(step, jitter);
      }
      return;
    }

    if (phase === 'hold') {
      phase = 'delete';
      setEditing(true, 'modified');
      timer = window.setTimeout(step, 40);
      return;
    }

    if (phase === 'delete') {
      pos -= 1;
      renderSlice(cur, Math.max(0, pos));
      if (pos <= 0) {
        idx = (idx + 1) % phrases.length;
        phase = 'type';
        timer = window.setTimeout(step, 260);
      } else {
        timer = window.setTimeout(step, 22);
      }
    }
  }

  if (toggle) {
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => {
      locked = !locked;
      toggle.setAttribute('aria-pressed', String(locked));
      if (timer) window.clearTimeout(timer);
      if (locked) {
        renderSlice(phrases[0], phrases[0].text.length);
        setEditing(false, 'locked');
      } else {
        idx = 0;
        pos = phrases[0].text.length;
        phase = 'hold';
        setEditing(false, 'saved');
        timer = window.setTimeout(step, phrases[0].hold);
      }
    });
  }

  pos = phrases[0].text.length;
  phase = 'hold';
  renderSlice(phrases[0], pos);
  setEditing(false, 'saved');
  timer = window.setTimeout(step, phrases[0].hold);

  // Subtle -a flag toggle for hidden dotfiles on user.txt
  const lsToggle = document.getElementById('ls-all-toggle');
  const lsCmd = document.getElementById('ls-cmd');
  const dotEntry = document.getElementById('dot-entry');
  lsToggle?.addEventListener('click', () => {
    const show = Boolean(dotEntry?.hidden);
    if (dotEntry) dotEntry.hidden = !show;
    lsToggle.setAttribute('aria-pressed', String(show));
    if (lsCmd) lsCmd.textContent = show ? 'ls -la /home/midulan' : 'ls -l /home/midulan';
  });
})();
