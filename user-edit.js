(() => {
  const target = document.getElementById('alias-text');
  const caret = document.getElementById('edit-caret');
  const badge = document.getElementById('buf-state');
  const toggle = document.getElementById('alias-toggle');
  const rest = document.getElementById('bio-rest');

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
  if (reduceMotion) return;

  // Full standalone phrases so grammar never breaks across edits; stays on real name for 10s
  const phrases = [
    { text: 'i’m midulan mathinathan.', mono: false, hold: 10000 },
    { text: 'i’m 0x6.mm.', mono: true, hold: 2600 },
    { text: 'wait, are my personal files still on here?', mono: true, hold: 2800 },
    { text: 'building from signals to silicon.', mono: false, hold: 2600 },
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
    target.classList.toggle('alias-mono', Boolean(phrase.mono));
  }

  function step() {
    if (locked) return;
    const cur = phrases[idx];

    if (phase === 'intro' || phase === 'type') {
      setEditing(true, 'modified');
      pos += 1;
      renderSlice(cur, pos);
      if (pos >= cur.text.length) {
        if (phase === 'intro' && rest) {
          rest.classList.remove('entering');
        }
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

  toggle?.addEventListener('click', () => {
    locked = !locked;
    if (timer) window.clearTimeout(timer);
    if (locked) {
      renderSlice(phrases[0], phrases[0].text.length);
      if (rest) rest.classList.remove('entering');
      setEditing(false, 'locked');
    } else {
      idx = 0;
      pos = phrases[0].text.length;
      phase = 'hold';
      setEditing(false, 'saved');
      timer = window.setTimeout(step, 1200);
    }
  });

  if (rest) rest.classList.add('entering');
  renderSlice(phrases[0], 0);
  timer = window.setTimeout(step, 120);
})();
