(() => {
  const target = document.getElementById('alias-text');
  const caret = document.getElementById('edit-caret');
  const badge = document.getElementById('buf-state');
  const toggle = document.getElementById('alias-toggle');
  const rest = document.getElementById('bio-rest');
  if (!target || !caret) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) return;

  // Phrases cycled as if someone is live-editing user.txt
  const phrases = [
    { text: 'midulan mathinathan', mono: false, hold: 3400 },
    { text: '0x6.mm', mono: true, hold: 2300 },
    { text: 'an EE student at mcmaster', mono: false, hold: 2400 },
    { text: 'building from signals to silicon', mono: false, hold: 2500 },
  ];

  let idx = 0;
  let pos = 0;
  let phase = 'intro'; // intro -> hold -> delete -> type -> hold ...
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
        // Subtle human keystroke cadence
        const jitter = cur.text[pos - 1] === ' ' ? 55 : (34 + ((pos * 19) % 24));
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
        timer = window.setTimeout(step, 26);
      }
    }
  }

  // Click the line to lock/resume live editing cleanly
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
      timer = window.setTimeout(step, 900);
    }
  });

  // Start immediately with live typing of "midulan mathinathan" + graceful reveal of bio
  if (rest) rest.classList.add('entering');
  renderSlice(phrases[0], 0);
  timer = window.setTimeout(step, 140);
})();
