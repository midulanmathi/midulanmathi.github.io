(() => {
  const root = document.getElementById('carry-71');
  if (!root) return;

  // Explanatory cycle model around the verified Icarus Verilog DIV=7 cycle-71 receipt.
  // Cycles 68..73 illustrate the exact 09 -> 10 (expected) vs 09 -> 00 (carry removed) tick at cycle 71.
  const STATES = [
    { cyc: 68, tick: 0, exp: '09', bug: '09', note: 'divider counting toward DIV=7 terminal count; both counters hold 09.' },
    { cyc: 69, tick: 0, exp: '09', bug: '09', note: 'still between divider ticks; removing the decade carry has produced zero observable error yet.' },
    { cyc: 70, tick: 0, exp: '09', bug: '09', note: 'final input cycle before the 10th divider pulse; ones digit is armed at 9.' },
    { cyc: 71, tick: 1, exp: '10', bug: '00', fault: true, note: 'literal Icarus Verilog failure: tick=1 fires, ones wraps 9 -> 0, and missing carry leaves tens stuck at 0 (got 00, expected 10).' },
    { cyc: 72, tick: 0, exp: '10', bug: '00', note: 'post-tick hold: both models stay quiet again, carrying a permanent 10-count offset.' },
    { cyc: 73, tick: 0, exp: '10', bug: '00', note: 'without a self-checking scoreboard asserting tens on cycle 71, the waveform looks superficially clean.' },
  ];

  // Seven-segment bitmasks: a, b, c, d, e, f, g
  const SEGS = {
    '0': [1, 1, 1, 1, 1, 1, 0],
    '1': [0, 1, 1, 0, 0, 0, 0],
    '9': [1, 1, 1, 1, 0, 1, 1],
  };

  let idx = 3; // open directly on cycle 71
  let carryRemoved = true;

  const prevBtn = document.getElementById('c71-prev');
  const nextBtn = document.getElementById('c71-next');
  const modeBtn = document.getElementById('c71-mode');
  const cycEl = document.getElementById('c71-cyc');
  const tickEl = document.getElementById('c71-tick');
  const expEl = document.getElementById('c71-exp');
  const gotEl = document.getElementById('c71-got');
  const verdictEl = document.getElementById('c71-verdict');
  const noteEl = document.getElementById('c71-note');
  const cursorLine = document.getElementById('c71-cursor');
  const segHost = document.getElementById('c71-segs');

  function makeDigitSVG(ch, warn) {
    const on = SEGS[ch] || SEGS['0'];
    const strokeOn = warn ? '#f2cf9b' : '#cfe6ff';
    const strokeOff = '#172a4a';
    const segs = [
      'M6 4h14',       // a
      'M22 6v12',      // b
      'M22 22v12',     // c
      'M6 36h14',      // d
      'M4 22v12',      // e
      'M4 6v12',       // f
      'M6 20h14',      // g
    ];
    const paths = segs.map((d, i) => `<path d="${d}" stroke="${on[i] ? strokeOn : strokeOff}" stroke-width="3" stroke-linecap="square"/>`).join('');
    return `<svg viewBox="0 0 26 40" width="26" height="40" aria-hidden="true">${paths}</svg>`;
  }

  function render() {
    const st = STATES[idx];
    const actual = carryRemoved ? st.bug : st.exp;
    const mismatch = actual !== st.exp;

    if (cycEl) cycEl.textContent = `cycle ${st.cyc}`;
    if (tickEl) tickEl.textContent = `tick = ${st.tick}`;
    if (expEl) expEl.textContent = st.exp;
    if (gotEl) {
      gotEl.textContent = actual;
      gotEl.classList.toggle('warn', mismatch);
    }
    if (modeBtn) {
      modeBtn.setAttribute('aria-pressed', String(carryRemoved));
      modeBtn.textContent = carryRemoved ? 'decade carry: removed (fault)' : 'decade carry: restored (pass)';
    }
    if (verdictEl) {
      verdictEl.textContent = mismatch
        ? `MISMATCH @ cycle ${st.cyc}: expected ${st.exp}, got ${actual} (tick=${st.tick})`
        : `MATCH @ cycle ${st.cyc}: ${actual} (tick=${st.tick})`;
      verdictEl.className = mismatch ? 'c71-verdict warn' : 'c71-verdict ok';
    }
    if (noteEl) {
      noteEl.textContent = carryRemoved
        ? st.note
        : (st.cyc === 71
          ? 'with the decade carry restored, ones wraps 9 -> 0 and tens increments 0 -> 1 cleanly on cycle 71.'
          : st.note);
    }
    if (cursorLine) {
      const x = 116 + idx * 72;
      cursorLine.setAttribute('x1', String(x));
      cursorLine.setAttribute('x2', String(x));
    }
    if (segHost) {
      segHost.innerHTML =
        `<div class="seg-pair"><span>expected</span><div class="seg-box">${makeDigitSVG(st.exp[0], false)}${makeDigitSVG(st.exp[1], false)}</div></div>` +
        `<div class="seg-pair"><span>${carryRemoved ? 'carry removed' : 'carry restored'}</span><div class="seg-box${mismatch ? ' is-warn' : ''}">${makeDigitSVG(actual[0], mismatch)}${makeDigitSVG(actual[1], false)}</div></div>`;
    }
    if (prevBtn) prevBtn.disabled = idx === 0;
    if (nextBtn) nextBtn.disabled = idx === STATES.length - 1;
  }

  prevBtn?.addEventListener('click', () => { if (idx > 0) { idx -= 1; render(); } });
  nextBtn?.addEventListener('click', () => { if (idx < STATES.length - 1) { idx += 1; render(); } });
  modeBtn?.addEventListener('click', () => { carryRemoved = !carryRemoved; render(); });

  root.addEventListener('keydown', e => {
    if (e.key === '[') { if (idx > 0) { idx -= 1; render(); } }
    else if (e.key === ']') { if (idx < STATES.length - 1) { idx += 1; render(); } }
  });

  const controls = document.getElementById('c71-controls');
  if (controls) controls.hidden = false;
  render();
})();
