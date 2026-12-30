(() => {
  const host = document.getElementById('wave-field');
  if (!host) return;

  // Exact 1:1 coordinate lock matching 960x880 (12:11) media/specimen.webp
  const CW = 960;
  const CH = 880;
  const TILT = -0.14;
  const COS_T = Math.cos(TILT);
  const SIN_T = Math.sin(TILT);

  const CHLADNI_MODES = [
    [2, 3],
    [3, 5],
    [4, 7],
    [5, 6],
  ];

  // Measured bell crown & scalloped lower rim splines in normalized [0..1] coords
  const CROWN_PTS = [
    [0.055, 0.48], [0.09, 0.34], [0.16, 0.22], [0.26, 0.135], [0.38, 0.085],
    [0.49, 0.072], [0.61, 0.095], [0.72, 0.15], [0.80, 0.25], [0.825, 0.365],
  ];
  const RIM_PTS = [
    [0.055, 0.48], [0.095, 0.57], [0.18, 0.625], [0.28, 0.61], [0.38, 0.54],
    [0.49, 0.50], [0.61, 0.47], [0.72, 0.435], [0.79, 0.39], [0.825, 0.365],
  ];
  const ARM_PATHS = [
    [[0.34, 0.56], [0.39, 0.69], [0.49, 0.82], [0.64, 0.93], [0.72, 0.96]],
    [[0.49, 0.51], [0.57, 0.64], [0.69, 0.78], [0.80, 0.90], [0.84, 0.96]],
    [[0.62, 0.47], [0.71, 0.60], [0.82, 0.73], [0.89, 0.85]],
  ];

  // Crisp 3x3 pixel-glyph bitmaps
  const TYPE = {
    '.': [0, 0, 4],
    ':': [4, 0, 4],
    '-': [0, 0, 14],
    '=': [14, 0, 14],
    '/': [2, 4, 8],
    '\\': [8, 4, 2],
    '+': [4, 14, 4],
  };

  // 6 luminous cobalt-to-ice ink levels
  const INK_VISUAL = [
    'rgba(72, 122, 184, 0.46)',
    'rgba(96, 152, 218, 0.62)',
    'rgba(128, 184, 242, 0.76)',
    'rgba(166, 212, 255, 0.86)',
    'rgba(210, 236, 255, 0.94)',
    'rgba(240, 249, 255, 0.98)',
  ];
  const INK_MINIMAL = [
    'rgba(88, 142, 206, 0.56)',
    'rgba(116, 172, 235, 0.72)',
    'rgba(150, 202, 255, 0.84)',
    'rgba(186, 224, 255, 0.92)',
    'rgba(222, 242, 255, 0.97)',
    'rgba(248, 252, 255, 1.0)',
  ];

  const canvas = document.createElement('canvas');
  canvas.className = 'field-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = CW * dpr;
  canvas.height = CH * dpr;
  ctx.scale(dpr, dpr);

  host.appendChild(canvas);
  host.classList.add('has-canvas');

  const state = {
    mode: 'two-source', // 'two-source' | 'chladni'
    phase: 0.9,
    phaseOffsetDeg: 63,
    srcA: { u: 0.30, v: 0.52 },
    srcB: { u: 0.72, v: 0.44 },
    chladniIdx: 0,
    held: false,
    probing: false,
    probe: { u: 0.50, v: 0.48 },
    hoverPt: null,
    visible: true,
  };

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const directMode = () => document.documentElement.dataset.mode === 'direct';

  function sampleSpline(pts, t) {
    const n = pts.length - 1;
    const f = Math.max(0, Math.min(n - 0.0001, t * n));
    const i = f | 0;
    const s = f - i;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[Math.min(n, i + 1)];
    const p3 = pts[Math.min(n, i + 2)];
    const s2 = s * s;
    const s3 = s2 * s;
    const x = 0.5 * (
      (2 * p1[0]) +
      (-p0[0] + p2[0]) * s +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * s2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * s3
    );
    const y = 0.5 * (
      (2 * p1[1]) +
      (-p0[1] + p2[1]) * s +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * s2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * s3
    );
    return [x, y];
  }

  function bellBasePoint(u, v) {
    const [cx, cy] = sampleSpline(CROWN_PTS, u);
    const [rx, ry] = sampleSpline(RIM_PTS, u);
    // Gentle 3D dome curvature along v
    const arch = Math.sin(Math.PI * v) * Math.sin(Math.PI * u) * 0.024;
    const bx = cx * (1 - v) + rx * v + arch * SIN_T;
    const by = cy * (1 - v) + ry * v - arch * COS_T;
    return [bx, by];
  }

  function evalSurface(u, v, phase) {
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;
    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const mod = Math.cos(phase);
      const a = Math.cos(n * Math.PI * u) * Math.cos(m * Math.PI * v) * mod;
      const b = -Math.cos(m * Math.PI * u) * Math.cos(n * Math.PI * v) * mod;
      return { a, b, sum: a + b };
    }
    const da = Math.hypot((u - state.srcA.u) * 1.18, v - state.srcA.v);
    const db = Math.hypot((u - state.srcB.u) * 1.18, v - state.srcB.v);
    const a = Math.exp(-1.15 * da) * Math.sin(24.0 * da - phase);
    const b = Math.exp(-1.15 * db) * Math.sin(24.0 * db - phase + offRad);
    return { a, b, sum: a + b };
  }

  function surfaceToPx(u, v, phase) {
    const [bx, by] = bellBasePoint(u, v);
    const dome = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * v), 0.72);
    const { sum } = evalSurface(u, v, phase);
    const disp = 0.046 * dome * (sum * 0.5);
    const px = (bx + disp * SIN_T) * CW;
    const py = (by - disp * COS_T) * CH;
    return { px, py, sum, dome };
  }

  function nearestSurfaceUV(nx, ny) {
    let bestU = 0.5;
    let bestV = 0.5;
    let bestD2 = Infinity;
    for (let iv = 2; iv <= 22; iv++) {
      const v = iv / 24;
      for (let iu = 2; iu <= 28; iu++) {
        const u = iu / 30;
        const [bx, by] = bellBasePoint(u, v);
        const d2 = (bx - nx) * (bx - nx) + (by - ny) * (by - ny);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestU = u;
          bestV = v;
        }
      }
    }
    return { u: bestU, v: bestV, onBell: bestD2 < 0.008 };
  }

  function drawGlyph(cx, cy, ch, color) {
    const rows = TYPE[ch];
    if (!rows) return;
    ctx.fillStyle = color;
    const x0 = Math.round(cx - 2.2);
    const y0 = Math.round(cy - 2.2);
    for (let j = 0; j < 3; j++) {
      const bits = rows[j];
      if (!bits) continue;
      for (let i = 0; i < 3; i++) {
        if (bits & (8 >> i)) ctx.fillRect(x0 + i * 1.8, y0 + j * 1.8, 1.5, 1.5);
      }
    }
  }

  function strokeSpline(pts, color, width, dash = []) {
    ctx.save();
    ctx.beginPath();
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const [x, y] = sampleSpline(pts, i / steps);
      if (i === 0) ctx.moveTo(x * CW, y * CH);
      else ctx.lineTo(x * CW, y * CH);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore();
  }

  function renderField() {
    const isDirect = directMode();
    const palette = isDirect ? INK_MINIMAL : INK_VISUAL;
    ctx.clearRect(0, 0, CW, CH);

    // Minimal mode: draw delicate schematic jellyfish contour & oral arms
    if (isDirect) {
      strokeSpline(CROWN_PTS, 'rgba(148, 200, 252, 0.40)', 1.25);
      strokeSpline(RIM_PTS, 'rgba(148, 200, 252, 0.46)', 1.25, [4, 4]);
      for (const arm of ARM_PATHS) {
        strokeSpline(arm, 'rgba(130, 184, 242, 0.28)', 1.15, [3, 5]);
      }
    }

    // 3D hidden-surface skyline occlusion across bell-local horizontal bins
    const BIN_W = 4;
    const BINS = Math.ceil((CW * 1.4) / BIN_W);
    const skyline = new Float32Array(BINS);
    skyline.fill(Infinity);

    const ROWS = 27;
    const COLS = 104;

    for (let ri = 0; ri < ROWS; ri++) {
      // Sweep near-to-far (front scalloped rim v=0.95 -> back crown v=0.05)
      const v = 0.95 - (0.90 * ri) / (ROWS - 1);
      let prevPy = null;
      let prevVisPx = null;
      let prevVisPy = null;

      for (let ci = 0; ci <= COLS; ci++) {
        const u = 0.02 + (0.96 * ci) / COLS;
        const { px, py, sum, dome } = surfaceToPx(u, v, state.phase);

        // Rotate into bell-local coordinates for skyline occlusion
        const lx = px * COS_T + py * SIN_T + CW * 0.2;
        const ly = -px * SIN_T + py * COS_T;
        const bin = Math.max(0, Math.min(BINS - 1, Math.round(lx / BIN_W)));

        const slope = prevPy === null ? 0 : py - prevPy;
        prevPy = py;

        if (ly >= skyline[bin] - 1.2) {
          prevVisPx = null;
          continue;
        }
        skyline[bin] = ly;

        // Pick crisp ASCII glyph from slope & constructive amplitude
        let glyph = '.';
        if (slope < -1.15) glyph = '/';
        else if (slope > 1.15) glyph = '\\';
        else if (sum > 0.92 && dome > 0.25) glyph = '+';
        else if (sum > 0.45) glyph = '=';
        else if (sum > 0.05) glyph = '-';
        else if (sum > -0.35) glyph = ':';

        // Map crest height + depth to 6 ink levels
        const norm = Math.max(0, Math.min(1, (sum * 0.5 + 0.5) * 0.72 + dome * 0.28));
        const lvl = Math.min(5, Math.max(0, Math.floor(norm * 6)));

        // Subtle connecting glint on bright constructive ridges
        if (prevVisPx !== null && sum > 0.35 && Math.hypot(px - prevVisPx, py - prevVisPy) < 18) {
          ctx.beginPath();
          ctx.moveTo(prevVisPx, prevVisPy);
          ctx.lineTo(px, py);
          ctx.strokeStyle = isDirect ? 'rgba(182, 224, 255, 0.24)' : 'rgba(162, 212, 255, 0.20)';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
        prevVisPx = px;
        prevVisPy = py;

        // Stamp glyph every 2nd column so character cells breathe cleanly
        if (ci % 2 === 0 || sum > 0.55) {
          drawGlyph(px, py, glyph, palette[lvl]);
        }
      }
    }

    // Amber pacemaker / source markers
    const markers = [
      { pt: state.srcA, active: false },
    ];
    if (state.probing) markers.push({ pt: state.probe, active: true });
    else if (state.mode === 'two-source') markers.push({ pt: state.srcB, active: true });

    for (const { pt, active } of markers) {
      const { px, py } = surfaceToPx(pt.u, pt.v, state.phase);
      const rGlow = active ? 16 : 12;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rGlow);
      g.addColorStop(0, 'rgba(255, 226, 182, 0.96)');
      g.addColorStop(0.42, 'rgba(239, 201, 144, 0.36)');
      g.addColorStop(1, 'rgba(239, 201, 144, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rGlow, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe7c2';
      ctx.beginPath();
      ctx.arc(px, py, active ? 2.6 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hover probe reticle when moving cursor over bell without dragging
    if (state.hoverPt && !state.probing) {
      const { px, py } = surfaceToPx(state.hoverPt.u, state.hoverPt.v, state.phase);
      ctx.strokeStyle = 'rgba(239, 201, 144, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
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

    const ptsA = [];
    const ptsB = [];
    const ptsSum = [];
    const samples = 44;
    for (let i = 0; i <= samples; i++) {
      const ph = state.phase + (i / samples) * Math.PI * 2;
      const { a, b, sum } = evalSurface(state.probe.u, state.probe.v, ph);
      const px = ((i / samples) * 180).toFixed(1);
      ptsA.push(`${px},${(24 - a * 10).toFixed(1)}`);
      ptsB.push(`${px},${(24 - b * 10).toFixed(1)}`);
      ptsSum.push(`${px},${(24 - sum * 9).toFixed(1)}`);
    }
    scopeSvg.querySelector('.sc-a')?.setAttribute('points', ptsA.join(' '));
    scopeSvg.querySelector('.sc-b')?.setAttribute('points', ptsB.join(' '));
    scopeSvg.querySelector('.sc-sum')?.setAttribute('points', ptsSum.join(' '));

    const cur = evalSurface(state.probe.u, state.probe.v, state.phase);
    scopeText.textContent = `A=${cur.a.toFixed(2)}  B=${cur.b.toFixed(2)}  A+B=${cur.sum.toFixed(2)}`;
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
    if (readoutEl) {
      if (state.mode === 'chladni') {
        const [n, m] = CHLADNI_MODES[state.chladniIdx];
        readoutEl.textContent = `n=${n} m=${m}`;
      } else {
        const d = Math.hypot(state.srcB.u - state.srcA.u, state.srcB.v - state.srcA.v).toFixed(2);
        readoutEl.textContent = `d=${d} · Δφ=${state.phaseOffsetDeg}°`;
      }
    }
    if (holdBtn) {
      holdBtn.setAttribute('aria-pressed', String(state.held));
      holdBtn.classList.toggle('is-held', state.held);
      if (holdLabel) holdLabel.textContent = state.held ? 'paused' : 'pause';
    }
    modeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.waveMode === state.mode)));
    if (nextChladniBtn) nextChladniBtn.hidden = state.mode !== 'chladni';
    if (probeBtn) probeBtn.setAttribute('aria-pressed', String(state.probing));
    if (phaseSlider) phaseSlider.value = String(state.phaseOffsetDeg);
    if (phaseVal) phaseVal.textContent = `${state.phaseOffsetDeg}°`;
    if (sepSlider) {
      sepSlider.value = String(Math.round(state.srcB.u * 100));
      sepSlider.disabled = state.mode !== 'two-source';
    }
    if (sepVal) sepVal.textContent = `u=${state.srcB.u.toFixed(2)}`;
    updateScope();
  }

  let timer = null;
  let lastTick = 0;

  function stopLoop() {
    if (timer) { window.clearTimeout(timer); timer = null; }
  }

  function scheduleLoop() {
    stopLoop();
    if (state.held || reducedMotion() || document.hidden || !state.visible) return;
    const interval = directMode() ? 90 : 42;
    timer = window.setTimeout(() => {
      const now = performance.now();
      const dt = lastTick ? Math.min(250, now - lastTick) : interval;
      lastTick = now;
      state.phase = (state.phase + (dt / 10000) * Math.PI * 2) % (Math.PI * 2);
      renderField();
      updateScope();
      scheduleLoop();
    }, interval);
  }

  function pointerToUV(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    return nearestSurfaceUV(nx, ny);
  }

  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    const uv = pointerToUV(e);
    if (!uv || !uv.onBell) return;
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    if (state.probing) state.probe = { u: uv.u, v: uv.v };
    else if (state.mode === 'two-source') state.srcB = { u: uv.u, v: uv.v };
    renderField();
    syncUI();
  });

  canvas.addEventListener('pointermove', e => {
    const uv = pointerToUV(e);
    if (dragging && uv) {
      if (state.probing) state.probe = { u: uv.u, v: uv.v };
      else if (state.mode === 'two-source') state.srcB = { u: uv.u, v: uv.v };
      renderField();
      syncUI();
    } else {
      state.hoverPt = uv && uv.onBell ? { u: uv.u, v: uv.v } : null;
      if (state.held || reducedMotion()) renderField();
    }
  });

  const endDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    state.hoverPt = null;
    if (state.held || reducedMotion()) renderField();
  });

  holdBtn?.addEventListener('click', () => {
    state.held = !state.held;
    lastTick = 0;
    syncUI();
    renderField();
    scheduleLoop();
  });

  adjustBtn?.addEventListener('click', () => {
    if (!controlsPanel) return;
    const open = controlsPanel.hidden;
    controlsPanel.hidden = !open;
    adjustBtn.setAttribute('aria-expanded', String(open));
    syncUI();
    renderField();
  });

  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.waveMode;
      syncUI();
      renderField();
    });
  });

  nextChladniBtn?.addEventListener('click', () => {
    state.chladniIdx = (state.chladniIdx + 1) % CHLADNI_MODES.length;
    syncUI();
    renderField();
  });

  probeBtn?.addEventListener('click', () => {
    state.probing = !state.probing;
    syncUI();
    renderField();
  });

  phaseSlider?.addEventListener('input', () => {
    state.phaseOffsetDeg = Number(phaseSlider.value);
    syncUI();
    renderField();
  });

  sepSlider?.addEventListener('input', () => {
    state.srcB = { u: Number(sepSlider.value) / 100, v: state.srcB.v };
    syncUI();
    renderField();
  });

  function resetAll() {
    state.mode = 'two-source';
    state.phase = 0.9;
    state.phaseOffsetDeg = 63;
    state.srcA = { u: 0.30, v: 0.52 };
    state.srcB = { u: 0.72, v: 0.44 };
    state.chladniIdx = 0;
    state.held = false;
    state.probing = false;
    state.probe = { u: 0.50, v: 0.48 };
    lastTick = 0;
    syncUI();
    renderField();
    scheduleLoop();
  }
  resetBtn?.addEventListener('click', resetAll);

  window.waveInstrument = {
    setMode: m => {
      state.mode = m === 'chladni' ? 'chladni' : 'two-source';
      syncUI();
      renderField();
    },
    toggleHold: () => {
      state.held = !state.held;
      lastTick = 0;
      syncUI();
      renderField();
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
    lastTick = 0;
    renderField();
    scheduleLoop();
  });

  syncUI();
  renderField();
  scheduleLoop();
})();
