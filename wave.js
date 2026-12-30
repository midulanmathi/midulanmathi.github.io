(() => {
  const host = document.getElementById('wave-field');
  if (!host) return;

  // Unified 5:4 coordinate system matching specimen.webp crop (660, 164, 700, 560).
  const COLS = 140;
  const ROWS = 112;
  const CELL = 4;
  const W = COLS * CELL; // 560
  const H = ROWS * CELL; // 448
  const CROP = { sx: 660, sy: 164, sw: 700, sh: 560 };

  const INK = [
    [0, 0, 0, 0],
    [46, 82, 134, 150],
    [66, 110, 168, 175],
    [94, 146, 204, 205],
    [134, 182, 228, 225],
    [176, 212, 244, 242],
    [214, 234, 252, 255],
    [239, 201, 144, 255], // 7: warm amber pacemaker / probe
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

  const isLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const packRGBA = (r, g, b, a) => (
    isLE
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
  );
  const PAL32 = INK.map(([r, g, b, a]) => packRGBA(r, g, b, a));
  const GHOST32 = INK.map(([r, g, b, a]) => packRGBA(r, g, b, a ? 40 : 0));

  const N = COLS * ROWS;
  const mask = new Uint8Array(N);
  const lum = new Float32Array(N);
  const distEdge = new Float32Array(N);
  const distA = new Float32Array(N);
  const distB = new Float32Array(N);
  const qField = new Float32Array(N);
  const maskCells = [];

  const state = {
    mode: 'two-source', // 'two-source' | 'chladni'
    phase: 0.7,
    phaseOffsetDeg: 63,
    srcA: { x: -0.58, y: 0.24 }, // normalized [-1..1] inside bell crop
    srcB: { x: 0.56, y: -0.18 },
    chladniIdx: 0,
    held: false,
    probing: false,
    probe: { x: 0.02, y: -0.08 },
    ghostUntil: 0,
    visible: true,
  };

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const directMode = () => document.documentElement.dataset.mode === 'direct';

  function buildGeometricFallbackMask() {
    mask.fill(0);
    lum.fill(0);
    for (let y = 0; y < ROWS; y++) {
      const ny = (y / (ROWS - 1)) * 2 - 1;
      for (let x = 0; x < COLS; x++) {
        const nx = (x / (COLS - 1)) * 2 - 1;
        // Tilted dome approximation inside crop
        const u = (nx - 0.06) / 0.78;
        const v = (ny + 0.04) / 0.68;
        const r = Math.hypot(u, v);
        if (r <= 1 && v <= 0.58) {
          const i = y * COLS + x;
          mask[i] = 1;
          lum[i] = Math.max(0.15, 0.85 * Math.cos(r * Math.PI * 0.48));
        }
      }
    }
  }

  function buildBellMaskFromImage(img) {
    try {
      const off = document.createElement('canvas');
      off.width = COLS;
      off.height = ROWS;
      const octx = off.getContext('2d');
      if (!octx) throw new Error('no 2d ctx');
      octx.drawImage(img, CROP.sx, CROP.sy, CROP.sw, CROP.sh, 0, 0, COLS, ROWS);
      const px = octx.getImageData(0, 0, COLS, ROWS).data;

      const rawLum = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const p = i * 4;
        rawLum[i] = (0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2]) / 255;
      }

      // 1-cell box blur for smooth silhouette & luminance gradients
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          let sum = 0;
          let cnt = 0;
          for (let ky = -1; ky <= 1; ky++) {
            const yy = Math.max(0, Math.min(ROWS - 1, y + ky));
            for (let kx = -1; kx <= 1; kx++) {
              const xx = Math.max(0, Math.min(COLS - 1, x + kx));
              sum += rawLum[yy * COLS + xx];
              cnt++;
            }
          }
          lum[y * COLS + x] = sum / cnt;
        }
      }

      // Trace enclosed bell canopy: threshold luminance + upper/lower bell canopy bounds
      mask.fill(0);
      for (let y = 0; y < ROWS; y++) {
        const ny = y / (ROWS - 1);
        for (let x = 0; x < COLS; x++) {
          const nx = x / (COLS - 1);
          // Exclude faint lower tentacles & upper-left stray jelly outside foreground canopy
          const u = (nx - 0.54) / 0.44;
          const v = (ny - 0.46) / 0.40;
          if (u * u + v * v > 1.05 || v > 0.62) continue;
          if (lum[y * COLS + x] > 0.115) mask[y * COLS + x] = 1;
        }
      }

      // Horizontal + vertical morphological close so translucent interior pockets fill cleanly
      const closed = new Uint8Array(N);
      for (let y = 0; y < ROWS; y++) {
        let first = -1;
        let last = -1;
        for (let x = 0; x < COLS; x++) {
          if (mask[y * COLS + x]) {
            if (first === -1) first = x;
            last = x;
          }
        }
        if (first !== -1 && last - first > 4) {
          for (let x = first; x <= last; x++) closed[y * COLS + x] = 1;
        }
      }
      for (let i = 0; i < N; i++) mask[i] = closed[i];

      if (mask.reduce((a, b) => a + b, 0) < 400) buildGeometricFallbackMask();
    } catch {
      buildGeometricFallbackMask();
    }
  }

  function finalizeGeometry() {
    maskCells.length = 0;
    distEdge.fill(0);
    const queue = new Int32Array(N);
    let head = 0;
    let tail = 0;

    // Seed BFS from visible outer bell outline (exclude artificial right crop edge x >= COLS - 2)
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x;
        if (!mask[i]) continue;
        maskCells.push(i);
        const onArtificialRight = x >= COLS - 2;
        const isVisibleBorder = !onArtificialRight && (
          x === 0 || y === 0 || y === ROWS - 1 ||
          !mask[i - 1] || !mask[i + 1] || !mask[i - COLS] || !mask[i + COLS]
        );
        if (isVisibleBorder) {
          distEdge[i] = 1;
          queue[tail++] = i;
        } else {
          distEdge[i] = 9999;
        }
      }
    }

    while (head < tail) {
      const i = queue[head++];
      const dNext = distEdge[i] + 1;
      const x = i % COLS;
      const y = (i / COLS) | 0;
      if (x > 0) { const n = i - 1; if (mask[n] && distEdge[n] > dNext) { distEdge[n] = dNext; queue[tail++] = n; } }
      if (x + 1 < COLS) { const n = i + 1; if (mask[n] && distEdge[n] > dNext) { distEdge[n] = dNext; queue[tail++] = n; } }
      if (y > 0) { const n = i - COLS; if (mask[n] && distEdge[n] > dNext) { distEdge[n] = dNext; queue[tail++] = n; } }
      if (y + 1 < ROWS) { const n = i + COLS; if (mask[n] && distEdge[n] > dNext) { distEdge[n] = dNext; queue[tail++] = n; } }
    }
  }

  function snapNormToMask(pt) {
    const gx = Math.max(0, Math.min(COLS - 1, Math.round(((pt.x + 1) * 0.5) * (COLS - 1))));
    const gy = Math.max(0, Math.min(ROWS - 1, Math.round(((pt.y + 1) * 0.5) * (ROWS - 1))));
    const directIdx = gy * COLS + gx;
    if (mask[directIdx] && gx < COLS - 2) return { gx, gy, idx: directIdx };

    let bestIdx = maskCells[0] || 0;
    let bestD2 = Infinity;
    for (let k = 0; k < maskCells.length; k++) {
      const idx = maskCells[k];
      const x = idx % COLS;
      if (x >= COLS - 2) continue;
      const y = (idx / COLS) | 0;
      const d2 = (x - gx) * (x - gx) + (y - gy) * (y - gy);
      if (d2 < bestD2) { bestD2 = d2; bestIdx = idx; }
    }
    return { gx: bestIdx % COLS, gy: (bestIdx / COLS) | 0, idx: bestIdx };
  }

  function computeSourceDistances(pt, outArr) {
    outArr.fill(9999);
    if (!maskCells.length) return;
    const seed = snapNormToMask(pt);
    const queue = new Int32Array(N);
    let head = 0;
    let tail = 0;
    outArr[seed.idx] = 0;
    queue[tail++] = seed.idx;

    while (head < tail) {
      const i = queue[head++];
      const dNext = outArr[i] + 1;
      const x = i % COLS;
      const y = (i / COLS) | 0;
      if (x > 0) { const n = i - 1; if (mask[n] && outArr[n] > dNext) { outArr[n] = dNext; queue[tail++] = n; } }
      if (x + 1 < COLS) { const n = i + 1; if (mask[n] && outArr[n] > dNext) { outArr[n] = dNext; queue[tail++] = n; } }
      if (y > 0) { const n = i - COLS; if (mask[n] && outArr[n] > dNext) { outArr[n] = dNext; queue[tail++] = n; } }
      if (y + 1 < ROWS) { const n = i + COLS; if (mask[n] && outArr[n] > dNext) { outArr[n] = dNext; queue[tail++] = n; } }
    }
  }

  function rebuildSourceFields() {
    computeSourceDistances(state.srcA, distA);
    computeSourceDistances(state.srcB, distB);
  }

  function stamp(buf, gx, gy, glyph, ink) {
    if (gx < 0 || gx >= COLS || gy < 0 || gy >= ROWS) return;
    const rows = TYPE[glyph];
    const baseX = gx * CELL;
    const baseY = gy * CELL;
    for (let j = 0; j < 3; j++) {
      const bits = rows[j];
      if (!bits) continue;
      const rowOff = (baseY + j) * W + baseX;
      for (let i = 0; i < 3; i++) {
        if (bits & (8 >> i)) buf[rowOff + i] = ink;
      }
    }
  }

  function evalABAtCell(idx, phase) {
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;
    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const x = (idx % COLS) / (COLS - 1);
      const y = ((idx / COLS) | 0) / (ROWS - 1);
      const a = Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) * Math.cos(phase);
      const b = -Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y) * Math.cos(phase);
      return { a, b, sum: (a + b) * 0.62 };
    }
    const a = Math.sin(0.42 * distA[idx] - phase);
    const b = Math.sin(0.42 * distB[idx] - phase + offRad);
    return { a, b, sum: 0.5 * (a + b) };
  }

  function renderField(now = 0) {
    const showGhost = !reducedMotion() && !directMode() && now < state.ghostUntil;
    currPixels.fill(0);
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;

    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const mod = Math.cos(state.phase);
      for (let k = 0; k < maskCells.length; k++) {
        const i = maskCells[k];
        const x = (i % COLS) / (COLS - 1);
        const y = ((i / COLS) | 0) / (ROWS - 1);
        const ch = (Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) - Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y)) * mod;
        qField[i] = distEdge[i] / 3.8 + 0.55 * ch;
      }
    } else {
      for (let k = 0; k < maskCells.length; k++) {
        const i = maskCells[k];
        const a = Math.sin(0.42 * distA[i] - state.phase);
        const b = Math.sin(0.42 * distB[i] - state.phase + offRad);
        qField[i] = distEdge[i] / 3.5 + 0.30 * (a + b);
      }
    }

    for (let k = 0; k < maskCells.length; k++) {
      const i = maskCells[k];
      if (distEdge[i] < 1.5) continue;
      const x = i % COLS;
      const y = (i / COLS) | 0;
      const q = qField[i];
      const distContour = Math.abs(q - Math.round(q));
      if (distContour >= 0.105) continue;

      // Tangent direction from finite differences of qField
      const qx = (x + 1 < COLS && mask[i + 1] ? qField[i + 1] : q) - (x > 0 && mask[i - 1] ? qField[i - 1] : q);
      const qy = (y + 1 < ROWS && mask[i + COLS] ? qField[i + COLS] : q) - (y > 0 && mask[i - COLS] ? qField[i - COLS] : q);

      let glyph = '-';
      if (Math.abs(qx) > Math.abs(qy) * 0.45) {
        glyph = (qx * qy >= 0) ? '/' : '\\';
      }
      const { sum } = evalABAtCell(i, state.phase);
      const strength = Math.abs(sum);
      const l = lum[i];
      const ink = Math.min(6, Math.max(1, Math.round(1.6 + l * 3.1 + strength * 2.1 - distContour * 6)));

      if (ink <= 1) glyph = '.';
      else if (strength > 0.78 && (x + y) % 5 === 0) glyph = '+';
      else if (ink === 2 && (x + y) % 3 === 0) glyph = ':';

      stamp(currPixels, x, y, glyph, ink);
    }

    // Subtle amber markers on the two rhopalia pacemaker seeds (or active probe)
    const sA = snapNormToMask(state.srcA);
    stamp(currPixels, sA.gx, sA.gy, '+', 7);
    if (state.probing) {
      const pr = snapNormToMask(state.probe);
      stamp(currPixels, pr.gx, pr.gy, '+', 7);
    } else if (state.mode === 'two-source') {
      const sB = snapNormToMask(state.srcB);
      stamp(currPixels, sB.gx, sB.gy, '+', 7);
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
      prevPixels[i] = c;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  // Controls & readout elements
  const citeEl = document.getElementById('field-cite');
  const readoutEl = document.getElementById('field-readout');
  const holdBtn = document.getElementById('field-hold');
  const holdLabel = holdBtn?.querySelector('.hold-label');
  const adjustBtn = document.getElementById('field-adjust');
  const controlsPanel = document.getElementById('field-controls');
  const modeBtns = [...document.querySelectorAll('.fc-btn[data-wave-mode]')];
  const nextChladniBtn = document.getElementById('wave-chladni-next');
  const probeBtn = document.getElementById('wave-probe');
  const resetBtn = document.getElementById('wave-reset');
  const phaseSlider = document.getElementById('wave-phase');
  const phaseVal = document.getElementById('wave-phase-val');
  const sepSlider = document.getElementById('wave-sep');
  const sepVal = document.getElementById('wave-sep-val');
  const scopeWrap = document.getElementById('wave-scope');
  const scopeSvg = document.getElementById('wave-scope-svg');
  const scopeText = document.getElementById('wave-scope-text');

  function updateScope() {
    if (!scopeWrap || !scopeSvg || !scopeText) return;
    const showScope = state.probing && controlsPanel && !controlsPanel.hidden;
    scopeWrap.hidden = !showScope;
    if (!showScope) return;

    const pCell = snapNormToMask(state.probe);
    const ptsA = [];
    const ptsB = [];
    const ptsSum = [];
    const samples = 44;
    for (let i = 0; i <= samples; i++) {
      const ph = state.phase + (i / samples) * Math.PI * 2;
      const { a, b, sum } = evalABAtCell(pCell.idx, ph);
      const px = ((i / samples) * 180).toFixed(1);
      ptsA.push(`${px},${(24 - a * 11).toFixed(1)}`);
      ptsB.push(`${px},${(24 - b * 11).toFixed(1)}`);
      ptsSum.push(`${px},${(24 - sum * 16).toFixed(1)}`);
    }
    scopeSvg.querySelector('.sc-a')?.setAttribute('points', ptsA.join(' '));
    scopeSvg.querySelector('.sc-b')?.setAttribute('points', ptsB.join(' '));
    scopeSvg.querySelector('.sc-sum')?.setAttribute('points', ptsSum.join(' '));

    const cur = evalABAtCell(pCell.idx, state.phase);
    scopeText.textContent = `A=${cur.a.toFixed(2)}  B=${cur.b.toFixed(2)}  A+B=${cur.sum.toFixed(2)}`;
  }

  function syncUI() {
    if (citeEl) {
      if (state.mode === 'chladni') {
        const [n, m] = CHLADNI_MODES[state.chladniIdx];
        citeEl.textContent = `chladni eigenmode (${n}, ${m})`;
      } else {
        citeEl.textContent = 'rhopalia-inspired interference';
      }
    }
    if (readoutEl) {
      if (state.mode === 'chladni') {
        const [n, m] = CHLADNI_MODES[state.chladniIdx];
        readoutEl.textContent = `n=${n} m=${m}`;
      } else {
        const d = Math.hypot(state.srcB.x - state.srcA.x, state.srcB.y - state.srcA.y).toFixed(2);
        readoutEl.textContent = `d=${d} · Δφ=${state.phaseOffsetDeg}°`;
      }
    }
    if (holdBtn) {
      holdBtn.setAttribute('aria-pressed', String(state.held));
      holdBtn.classList.toggle('is-held', state.held);
      if (holdLabel) holdLabel.textContent = state.held ? 'held' : 'hold';
    }
    modeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.waveMode === state.mode)));
    if (nextChladniBtn) nextChladniBtn.hidden = state.mode !== 'chladni';
    if (probeBtn) probeBtn.setAttribute('aria-pressed', String(state.probing));
    if (phaseSlider) phaseSlider.value = String(state.phaseOffsetDeg);
    if (phaseVal) phaseVal.textContent = `${state.phaseOffsetDeg}°`;
    if (sepSlider) {
      sepSlider.value = String(Math.round(state.srcB.x * 100));
      sepSlider.disabled = state.mode !== 'two-source';
    }
    if (sepVal) sepVal.textContent = `x=${state.srcB.x.toFixed(2)}`;
    updateScope();
  }

  // Unified animation scheduler: ~16s per 2π cycle at 5 fps (200 ms interval)
  let timer = null;
  let lastTick = 0;

  function stopLoop() {
    if (timer) { window.clearTimeout(timer); timer = null; }
  }

  function scheduleLoop() {
    stopLoop();
    if (state.held || reducedMotion() || directMode() || document.hidden || !state.visible) return;
    timer = window.setTimeout(() => {
      const now = performance.now();
      const dt = lastTick ? Math.min(350, now - lastTick) : 200;
      lastTick = now;
      state.phase = (state.phase + (dt / 16000) * Math.PI * 2) % (Math.PI * 2);
      renderField(now);
      updateScope();
      scheduleLoop();
    }, 200);
  }

  function triggerGhost() {
    state.ghostUntil = performance.now() + 180;
  }

  function handlePointer(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    const snapped = snapNormToMask({
      x: Math.max(-0.95, Math.min(0.95, nx)),
      y: Math.max(-0.95, Math.min(0.95, ny)),
    });
    const pt = {
      x: (snapped.gx / (COLS - 1)) * 2 - 1,
      y: (snapped.gy / (ROWS - 1)) * 2 - 1,
    };
    if (state.probing) {
      state.probe = pt;
    } else if (state.mode === 'two-source') {
      state.srcB = pt;
      computeSourceDistances(state.srcB, distB);
    }
    triggerGhost();
    renderField(performance.now());
    syncUI();
  }

  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    handlePointer(e);
  });
  canvas.addEventListener('pointermove', e => { if (dragging) handlePointer(e); });
  const endDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  holdBtn?.addEventListener('click', () => {
    state.held = !state.held;
    lastTick = 0;
    syncUI();
    renderField(performance.now());
    scheduleLoop();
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
      state.mode = btn.dataset.waveMode;
      triggerGhost();
      syncUI();
      renderField(performance.now());
    });
  });

  nextChladniBtn?.addEventListener('click', () => {
    state.chladniIdx = (state.chladniIdx + 1) % CHLADNI_MODES.length;
    triggerGhost();
    syncUI();
    renderField(performance.now());
  });

  probeBtn?.addEventListener('click', () => {
    state.probing = !state.probing;
    syncUI();
    renderField(performance.now());
  });

  phaseSlider?.addEventListener('input', () => {
    state.phaseOffsetDeg = Number(phaseSlider.value);
    syncUI();
    renderField(performance.now());
  });

  sepSlider?.addEventListener('input', () => {
    state.srcB.x = Number(sepSlider.value) / 100;
    computeSourceDistances(state.srcB, distB);
    syncUI();
    renderField(performance.now());
  });

  function resetAll() {
    state.mode = 'two-source';
    state.phase = 0.7;
    state.phaseOffsetDeg = 63;
    state.srcA = { x: -0.58, y: 0.24 };
    state.srcB = { x: 0.56, y: -0.18 };
    state.chladniIdx = 0;
    state.held = false;
    state.probing = false;
    state.probe = { x: 0.02, y: -0.08 };
    lastTick = 0;
    rebuildSourceFields();
    triggerGhost();
    syncUI();
    renderField(performance.now());
    scheduleLoop();
  }
  resetBtn?.addEventListener('click', resetAll);

  window.waveInstrument = {
    setMode: m => {
      state.mode = m === 'chladni' ? 'chladni' : 'two-source';
      triggerGhost();
      syncUI();
      renderField(performance.now());
    },
    toggleHold: () => {
      state.held = !state.held;
      lastTick = 0;
      syncUI();
      renderField(performance.now());
      scheduleLoop();
      return state.held;
    },
    reset: resetAll,
  };

  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(entries => {
      state.visible = Boolean(entries[0]?.isIntersecting);
      if (state.visible) { lastTick = 0; scheduleLoop(); }
      else stopLoop();
    }, { threshold: 0.05 });
    io.observe(host);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else { lastTick = 0; scheduleLoop(); }
  });
  window.addEventListener('sitemodechange', () => {
    if (directMode()) stopLoop();
    else { lastTick = 0; renderField(performance.now()); scheduleLoop(); }
  });

  const img = host.querySelector('.specimen-crop');
  function initWithImage() {
    if (img && img.complete && img.naturalWidth > 0) buildBellMaskFromImage(img);
    else buildGeometricFallbackMask();
    finalizeGeometry();
    rebuildSourceFields();
    syncUI();
    renderField(0);
    scheduleLoop();
  }

  if (img && !img.complete) {
    buildGeometricFallbackMask();
    finalizeGeometry();
    rebuildSourceFields();
    syncUI();
    renderField(0);
    img.addEventListener('load', initWithImage, { once: true });
    img.addEventListener('error', scheduleLoop, { once: true });
  } else {
    initWithImage();
  }
})();
