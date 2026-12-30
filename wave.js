(() => {
  const host = document.getElementById('wave-field');
  if (!host) return;

  const W = 512;
  const H = 272;
  const COLS_N = 77;
  const ROWS_N = 23;
  const INK = [
    [0, 0, 0, 0],
    [40, 72, 119, 255],
    [54, 92, 146, 255],
    [73, 122, 177, 255],
    [102, 152, 203, 255],
    [148, 188, 224, 255],
    [193, 220, 243, 255],
    [242, 207, 155, 255], // 7: amber probe / source marker
  ];
  const TYPE = {
    '.': [0, 0, 4],
    ':': [4, 0, 4],
    '-': [0, 0, 14],
    '/': [2, 4, 8],
    '\\': [8, 4, 2],
    '+': [4, 14, 4],
    '=': [14, 0, 14],
  };

  const CHLADNI_MODES = [
    [2, 3],
    [3, 5],
    [4, 7],
    [5, 6],
  ];

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.className = 'field-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  host.appendChild(canvas);
  host.classList.add('has-canvas');

  const imgData = ctx.createImageData(W, H);
  const data32 = new Uint32Array(imgData.data.buffer);
  const prevPixels = new Uint8Array(W * H);
  const currPixels = new Uint8Array(W * H);

  // Pack RGBA into little-endian uint32 for fast blitting.
  const isLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const packRGBA = (r, g, b, a) => (
    isLE
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
  );
  const PAL32 = INK.map(([r, g, b, a]) => packRGBA(r, g, b, a));
  const GHOST32 = INK.map(([r, g, b, a]) => packRGBA(r, g, b, a ? 42 : 0));

  const state = {
    mode: 'two-source', // 'two-source' | 'chladni'
    phase: 0,
    phaseOffsetDeg: 63, // matches original 1.1 rad (~63 deg)
    srcA: { x: -0.45, y: 0.16 },
    srcB: { x: 0.46, y: -0.18 },
    chladniIdx: 0,
    held: false,
    probing: false,
    probe: { x: 0.05, y: -0.04 },
    ghostUntil: 0,
  };

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const directMode = () => document.documentElement.dataset.mode === 'direct';

  function stamp(buf, gx, gy, glyph, ink) {
    if (gx < 0 || gx >= W / 4 || gy < 0 || gy >= H / 4) return;
    const rows = TYPE[glyph];
    const baseX = gx * 4;
    const baseY = gy * 4;
    for (let j = 0; j < 3; j++) {
      const bits = rows[j];
      if (!bits) continue;
      const rowOff = (baseY + j) * W + baseX;
      for (let i = 0; i < 3; i++) {
        if (bits & (8 >> i)) buf[rowOff + i] = ink;
      }
    }
  }

  function evalPoint(x, y, phase) {
    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const pi = Math.PI;
      const sx = (x + 1) * 0.5;
      const sy = (y + 1) * 0.5;
      const a = Math.cos(n * pi * sx) * Math.cos(m * pi * sy);
      const b = -Math.cos(m * pi * sx) * Math.cos(n * pi * sy);
      const mod = Math.cos(phase);
      const val = (a + b) * 0.62 * mod;
      return { a: a * mod, b: b * mod, sum: val };
    }
    const da = Math.hypot(x - state.srcA.x, (y - state.srcA.y) * 0.79);
    const db = Math.hypot(x - state.srcB.x, (y - state.srcB.y) * 0.79);
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;
    const a = Math.exp(-1.35 * da) * Math.sin(10.7 * da - phase);
    const b = Math.exp(-1.35 * db) * Math.sin(10.7 * db - phase + offRad);
    return { a, b, sum: a + b };
  }

  function renderField(now = 0) {
    const showGhost = !reducedMotion() && !directMode() && now < state.ghostUntil;
    currPixels.fill(0);
    const skyline = new Int16Array(W / 4);
    skyline.fill(-1);

    for (let row = 0; row < ROWS_N; row++) {
      const y = -1 + row / 11;
      let last = null;
      for (let col = 0; col < COLS_N; col++) {
        const x = -1 + col / 38;
        const { sum: wave } = evalPoint(x, y, state.phase);
        const u = Math.round(63 + 38 * x + 20 * y);
        const v = Math.round(34 + 7 * x - 19 * y - 12 * wave);
        const slope = last === null ? 0 : v - last;
        last = v;
        if (u < 0 || u >= skyline.length) continue;
        const lower = skyline[u];
        if (v < 0 || v >= H / 4 || (lower !== -1 && v >= lower)) continue;
        skyline[u] = v;
        const ink = Math.min(6, Math.max(1, Math.round(3.7 - 1.6 * y + 2 * wave - slope)));
        const hatchMax = Math.min(lower === -1 ? v : lower, v + 4);
        for (let h = v + 1; h < hatchMax; h++) {
          if ((col + h) % 3 === 0) stamp(currPixels, u, h, '.', Math.max(1, ink - 2));
        }
        let glyph = slope < 0 ? '/' : slope > 0 ? '\\' : '-';
        if (ink === 1) glyph = '.';
        else if (col % 8 === 0) glyph = ink < 4 ? ':' : '+';
        stamp(currPixels, u, v, glyph, ink);
      }
    }

    // Highlight active source B or probe point in amber when interacting.
    if (controlsPanel && !controlsPanel.hidden) {
      if (state.probing) {
        const { sum } = evalPoint(state.probe.x, state.probe.y, state.phase);
        const pu = Math.round(63 + 38 * state.probe.x + 20 * state.probe.y);
        const pv = Math.round(34 + 7 * state.probe.x - 19 * state.probe.y - 12 * sum);
        stamp(currPixels, pu, pv, '+', 7);
      } else if (state.mode === 'two-source') {
        const { sum } = evalPoint(state.srcB.x, state.srcB.y, state.phase);
        const bu = Math.round(63 + 38 * state.srcB.x + 20 * state.srcB.y);
        const bv = Math.round(34 + 7 * state.srcB.x - 19 * state.srcB.y - 12 * sum);
        stamp(currPixels, bu, bv, '+', 7);
      }
    }

    for (let i = 0; i < currPixels.length; i++) {
      const c = currPixels[i];
      if (c) {
        data32[i] = PAL32[c];
      } else if (showGhost && prevPixels[i]) {
        data32[i] = GHOST32[prevPixels[i]];
      } else {
        data32[i] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    renderProbeScope();
  }

  function snapshotGhost() {
    if (reducedMotion() || directMode()) return;
    prevPixels.set(currPixels);
    state.ghostUntil = performance.now() + 180;
  }

  // Controls & readouts
  const citeEl = document.getElementById('field-cite');
  const readEl = document.getElementById('field-readout');
  const holdBtn = document.getElementById('field-hold');
  const adjustBtn = document.getElementById('field-adjust');
  const controlsPanel = document.getElementById('field-controls');
  const modeBtns = [...document.querySelectorAll('[data-wave-mode]')];
  const phaseRange = document.getElementById('wave-phase');
  const phaseVal = document.getElementById('wave-phase-val');
  const sepRange = document.getElementById('wave-sep');
  const sepVal = document.getElementById('wave-sep-val');
  const chladniBtn = document.getElementById('wave-chladni-next');
  const probeBtn = document.getElementById('wave-probe');
  const resetBtn = document.getElementById('wave-reset');
  const scopeBox = document.getElementById('wave-scope');
  const scopeSvg = document.getElementById('wave-scope-svg');
  const scopeText = document.getElementById('wave-scope-text');

  function renderProbeScope() {
    if (!scopeBox || !scopeSvg || !scopeText || scopeBox.hidden) return;
    const ptsA = [], ptsB = [], ptsS = [];
    const samples = 48;
    for (let i = 0; i <= samples; i++) {
      const ph = state.phase + (i / samples) * Math.PI * 2;
      const { a, b, sum } = evalPoint(state.probe.x, state.probe.y, ph);
      const x = (i / samples) * 180;
      ptsA.push(`${x.toFixed(1)},${(24 - a * 11).toFixed(1)}`);
      ptsB.push(`${x.toFixed(1)},${(24 - b * 11).toFixed(1)}`);
      ptsS.push(`${x.toFixed(1)},${(24 - sum * 9).toFixed(1)}`);
    }
    const lineA = scopeSvg.querySelector('.sc-a');
    const lineB = scopeSvg.querySelector('.sc-b');
    const lineS = scopeSvg.querySelector('.sc-sum');
    if (lineA) lineA.setAttribute('points', ptsA.join(' '));
    if (lineB) lineB.setAttribute('points', ptsB.join(' '));
    if (lineS) lineS.setAttribute('points', ptsS.join(' '));
    const cur = evalPoint(state.probe.x, state.probe.y, state.phase);
    const amp = Math.hypot(
      evalPoint(state.probe.x, state.probe.y, state.phase).sum,
      evalPoint(state.probe.x, state.probe.y, state.phase + Math.PI / 2).sum
    );
    const nodeNote = amp < 0.22 ? ' · near node' : '';
    scopeText.textContent = `probe (${state.probe.x.toFixed(2)}, ${state.probe.y.toFixed(2)}) · A=${cur.a.toFixed(2)} B=${cur.b.toFixed(2)} A+B=${cur.sum.toFixed(2)}${nodeNote}`;
  }

  function syncUI() {
    if (citeEl) {
      if (state.mode === 'chladni') {
        const [n, m] = CHLADNI_MODES[state.chladniIdx];
        citeEl.textContent = `chladni eigenmode (${n}, ${m})`;
      } else {
        citeEl.textContent = 'two-source interference';
      }
    }
    if (readEl) {
      const sep = Math.hypot(state.srcB.x - state.srcA.x, state.srcB.y - state.srcA.y);
      readEl.textContent = state.mode === 'chladni'
        ? `model · n=${CHLADNI_MODES[state.chladniIdx][0]} m=${CHLADNI_MODES[state.chladniIdx][1]}${state.held ? ' · HOLD' : ''}`
        : `model · d=${sep.toFixed(2)} · Δφ=${state.phaseOffsetDeg}°${state.held ? ' · HOLD' : ''}`;
    }
    if (holdBtn) {
      holdBtn.setAttribute('aria-pressed', String(state.held));
      holdBtn.classList.toggle('is-held', state.held);
      const lbl = holdBtn.querySelector('.hold-label');
      if (lbl) lbl.textContent = state.held ? 'HOLD' : 'hold';
    }
    modeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.waveMode === state.mode)));
    if (phaseRange) {
      phaseRange.value = String(state.phaseOffsetDeg);
      phaseRange.disabled = state.mode === 'chladni';
    }
    if (phaseVal) phaseVal.textContent = `${state.phaseOffsetDeg}°`;
    if (sepRange) {
      sepRange.value = String(Math.round(state.srcB.x * 100));
      sepRange.disabled = state.mode === 'chladni';
    }
    if (sepVal) sepVal.textContent = `x=${state.srcB.x.toFixed(2)}`;
    if (chladniBtn) chladniBtn.hidden = state.mode !== 'chladni';
    if (probeBtn) probeBtn.setAttribute('aria-pressed', String(state.probing));
    if (scopeBox) scopeBox.hidden = !(controlsPanel && !controlsPanel.hidden && state.probing);
  }

  function pointerToField(e) {
    const rect = canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    return {
      x: Math.max(-0.85, Math.min(0.85, nx * 0.92)),
      y: Math.max(-0.8, Math.min(0.8, ny * 0.85)),
    };
  }

  let dragging = false;
  function handlePoint(e) {
    const pt = pointerToField(e);
    snapshotGhost();
    if (state.probing) {
      state.probe = pt;
    } else if (state.mode === 'two-source') {
      state.srcB = pt;
    } else {
      state.chladniIdx = (state.chladniIdx + 1) % CHLADNI_MODES.length;
    }
    if (controlsPanel && controlsPanel.hidden) {
      controlsPanel.hidden = false;
      adjustBtn?.setAttribute('aria-expanded', 'true');
    }
    syncUI();
    renderField(performance.now());
  }

  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    handlePoint(e);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (state.mode === 'chladni' && !state.probing) return;
    handlePoint(e);
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });

  holdBtn?.addEventListener('click', () => {
    state.held = !state.held;
    syncUI();
    renderField(performance.now());
  });

  adjustBtn?.addEventListener('click', () => {
    if (!controlsPanel) return;
    const open = controlsPanel.hidden;
    controlsPanel.hidden = !open;
    adjustBtn.setAttribute('aria-expanded', String(open));
    syncUI();
    renderField(performance.now());
  });

  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      snapshotGhost();
      state.mode = btn.dataset.waveMode;
      syncUI();
      renderField(performance.now());
    });
  });

  phaseRange?.addEventListener('input', () => {
    snapshotGhost();
    state.phaseOffsetDeg = phaseRange.valueAsNumber;
    syncUI();
    renderField(performance.now());
  });

  sepRange?.addEventListener('input', () => {
    snapshotGhost();
    state.srcB.x = sepRange.valueAsNumber / 100;
    syncUI();
    renderField(performance.now());
  });

  chladniBtn?.addEventListener('click', () => {
    snapshotGhost();
    state.chladniIdx = (state.chladniIdx + 1) % CHLADNI_MODES.length;
    syncUI();
    renderField(performance.now());
  });

  probeBtn?.addEventListener('click', () => {
    state.probing = !state.probing;
    syncUI();
    renderField(performance.now());
  });

  function resetAll() {
    snapshotGhost();
    state.mode = 'two-source';
    state.phase = 0;
    state.phaseOffsetDeg = 63;
    state.srcA = { x: -0.45, y: 0.16 };
    state.srcB = { x: 0.46, y: -0.18 };
    state.chladniIdx = 0;
    state.held = false;
    state.probing = false;
    state.probe = { x: 0.05, y: -0.04 };
    syncUI();
    renderField(performance.now());
  }
  resetBtn?.addEventListener('click', resetAll);

  // Public hook for console.js commands (`wave chladni`, `wave hold`, `wave reset`)
  window.waveInstrument = {
    setMode(m) {
      snapshotGhost();
      state.mode = m === 'chladni' ? 'chladni' : 'two-source';
      if (controlsPanel) { controlsPanel.hidden = false; adjustBtn?.setAttribute('aria-expanded', 'true'); }
      syncUI(); renderField(performance.now());
    },
    toggleHold() {
      state.held = !state.held;
      syncUI(); renderField(performance.now());
      return state.held;
    },
    reset: resetAll,
  };

  // Synchronous frame-0 paint (zero boot delay).
  syncUI();
  renderField(0);

  let raf = 0;
  let lastTick = 0;
  const STEP_MS = 200; // matches original 5 fps (48 frames / 9.6 s)

  function loop(now) {
    raf = 0;
    if (document.hidden || reducedMotion() || directMode()) return;
    const needGhost = now < state.ghostUntil;
    if (!state.held && now - lastTick >= STEP_MS) {
      lastTick = now;
      state.phase = (state.phase + (Math.PI * 2) / 48) % (Math.PI * 2);
      renderField(now);
    } else if (needGhost) {
      renderField(now);
    }
    if (!state.held || needGhost) {
      raf = window.requestAnimationFrame(loop);
    }
  }

  function kick() {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    renderField(performance.now());
    if (!document.hidden && !reducedMotion() && !directMode()) {
      raf = window.requestAnimationFrame(loop);
    }
  }

  document.addEventListener('visibilitychange', kick);
  window.addEventListener('sitemodechange', kick);
  holdBtn?.addEventListener('click', kick);
  kick();
})();
