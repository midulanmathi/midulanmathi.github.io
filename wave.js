(() => {
  const host = document.getElementById('wave-field');
  if (!host) return;

  // Exact 1:1 coordinate lock matching 720x600 (6:5) media/specimen.webp
  const CW = 720;
  const CH = 600;
  const MW = 180;
  const MH = 150;
  const WW = 360;
  const WH = 300;

  const CHLADNI_MODES = [
    [2, 3],
    [3, 5],
    [4, 7],
    [5, 6],
  ];

  // 3x3 pixel-glyph bitmaps for sparse ASCII crest accents
  const TYPE = {
    '.': [0, 0, 4],
    ':': [4, 0, 4],
    '-': [0, 0, 14],
    '/': [2, 4, 8],
    '\\': [8, 4, 2],
    '+': [4, 14, 4],
  };

  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  canvas.className = 'field-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  host.appendChild(canvas);
  host.classList.add('has-canvas');

  const waveCanvas = document.createElement('canvas');
  waveCanvas.width = WW;
  waveCanvas.height = WH;
  const wctx = waveCanvas.getContext('2d');
  if (!wctx) return;
  const wImg = wctx.createImageData(WW, WH);
  const wData = wImg.data;

  const lum = new Float32Array(MW * MH);
  const bellMask = new Float32Array(MW * MH);
  const rimPoints = [];

  const state = {
    mode: 'two-source', // 'two-source' | 'chladni'
    phase: 0.9,
    phaseOffsetDeg: 63,
    srcA: { x: 0.24, y: 0.50 },
    srcB: { x: 0.69, y: 0.37 },
    chladniIdx: 0,
    held: false,
    probing: false,
    probe: { x: 0.46, y: 0.40 },
    visible: true,
  };

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const directMode = () => document.documentElement.dataset.mode === 'direct';

  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  // Bell canopy envelope coordinates inside 720x600 frame
  const BELL = { cx: 0.465, cy: 0.415, rx: 0.37, ry: 0.32, tilt: -0.14 };
  const COS_T = Math.cos(BELL.tilt);
  const SIN_T = Math.sin(BELL.tilt);

  function buildFallbackField() {
    for (let y = 0; y < MH; y++) {
      const ny = y / MH;
      for (let x = 0; x < MW; x++) {
        const nx = x / MW;
        const dx = (nx - BELL.cx) / BELL.rx;
        const dy = (ny - BELL.cy) / BELL.ry;
        const u = dx * COS_T + dy * SIN_T;
        const v = -dx * SIN_T + dy * COS_T;
        const r = Math.hypot(u, v);
        const envRadial = 1.0 - smoothstep(0.76, 1.06, r);
        const envBottom = 1.0 - smoothstep(0.46, 0.90, v);
        const dome = Math.max(0, 0.85 * Math.cos(Math.min(1, r) * Math.PI * 0.48));
        lum[y * MW + x] = dome * envRadial;
        bellMask[y * MW + x] = envRadial * envBottom;
      }
    }
  }

  function buildFieldFromImage(img) {
    try {
      const off = document.createElement('canvas');
      off.width = MW;
      off.height = MH;
      const octx = off.getContext('2d');
      if (!octx) throw new Error('no 2d');
      octx.drawImage(img, 0, 0, MW, MH);
      const src = octx.getImageData(0, 0, MW, MH).data;
      const raw = new Float32Array(MW * MH);
      for (let i = 0; i < MW * MH; i++) {
        const p = i * 4;
        raw[i] = (0.2126 * src[p] + 0.7152 * src[p + 1] + 0.0722 * src[p + 2]) / 255;
      }

      // 2-cell box blur for smooth dome height proxy & clean silhouette mask
      for (let y = 0; y < MH; y++) {
        for (let x = 0; x < MW; x++) {
          let sum = 0;
          let cnt = 0;
          for (let ky = -2; ky <= 2; ky++) {
            const yy = Math.max(0, Math.min(MH - 1, y + ky));
            for (let kx = -2; kx <= 2; kx++) {
              const xx = Math.max(0, Math.min(MW - 1, x + kx));
              sum += raw[yy * MW + xx];
              cnt++;
            }
          }
          lum[y * MW + x] = sum / cnt;
        }
      }

      let mass = 0;
      for (let y = 0; y < MH; y++) {
        const ny = y / MH;
        for (let x = 0; x < MW; x++) {
          const nx = x / MW;
          const dx = (nx - BELL.cx) / BELL.rx;
          const dy = (ny - BELL.cy) / BELL.ry;
          const u = dx * COS_T + dy * SIN_T;
          const v = -dx * SIN_T + dy * COS_T;
          const r = Math.hypot(u, v);
          const envRadial = 1.0 - smoothstep(0.76, 1.06, r);
          const envBottom = 1.0 - smoothstep(0.46, 0.90, v);
          const lMask = smoothstep(0.085, 0.26, lum[y * MW + x]);
          const m = lMask * envRadial * envBottom;
          bellMask[y * MW + x] = m;
          mass += m;
        }
      }

      if (mass < 600) buildFallbackField();
    } catch {
      buildFallbackField();
    }

    // Cache bell canopy outline points for photo-free direct mode silhouette trace
    rimPoints.length = 0;
    for (let y = 1; y < MH - 1; y += 2) {
      for (let x = 1; x < MW - 1; x += 2) {
        const i = y * MW + x;
        if (bellMask[i] < 0.22) continue;
        const edge =
          bellMask[i - 1] < 0.14 || bellMask[i + 1] < 0.14 ||
          bellMask[i - MW] < 0.14 || bellMask[i + MW] < 0.14;
        if (edge) rimPoints.push([x / MW, y / MH]);
      }
    }
  }

  function sampleField(nx, ny) {
    const fx = Math.max(0, Math.min(MW - 1.001, nx * (MW - 1)));
    const fy = Math.max(0, Math.min(MH - 1.001, ny * (MH - 1)));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * MW + x0;
    const m =
      bellMask[i00] * (1 - tx) * (1 - ty) +
      bellMask[i00 + 1] * tx * (1 - ty) +
      bellMask[i00 + MW] * (1 - tx) * ty +
      bellMask[i00 + MW + 1] * tx * ty;
    const l =
      lum[i00] * (1 - tx) * (1 - ty) +
      lum[i00 + 1] * tx * (1 - ty) +
      lum[i00 + MW] * (1 - tx) * ty +
      lum[i00 + MW + 1] * tx * ty;
    return { m, l };
  }

  function snapToBell(pt) {
    const nx = Math.max(0.05, Math.min(0.95, pt.x));
    const ny = Math.max(0.05, Math.min(0.95, pt.y));
    if (sampleField(nx, ny).m > 0.12) return { x: nx, y: ny };

    let best = { x: BELL.cx, y: BELL.cy };
    let bestD2 = Infinity;
    for (let y = 0; y < MH; y += 2) {
      for (let x = 0; x < MW; x += 2) {
        if (bellMask[y * MW + x] <= 0.18) continue;
        const px = x / MW;
        const py = y / MH;
        const d2 = (px - nx) * (px - nx) + (py - ny) * (py - ny);
        if (d2 < bestD2) { bestD2 = d2; best = { x: px, y: py }; }
      }
    }
    return best;
  }

  function evalWave(nx, ny, l, phase) {
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;
    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const dx = (nx - BELL.cx) / BELL.rx;
      const dy = (ny - BELL.cy) / BELL.ry;
      const u = (dx * COS_T + dy * SIN_T + 1) * 0.5;
      const v = (-dx * SIN_T + dy * COS_T + 1) * 0.5;
      const mod = Math.cos(phase);
      const a = Math.cos(n * Math.PI * u) * Math.cos(m * Math.PI * v) * mod;
      const b = -Math.cos(m * Math.PI * u) * Math.cos(n * Math.PI * v) * mod;
      return { a, b, sum: (a + b) * 0.62 };
    }
    const da = Math.hypot(nx - state.srcA.x, (ny - state.srcA.y) * 1.16) - 0.055 * l;
    const db = Math.hypot(nx - state.srcB.x, (ny - state.srcB.y) * 1.16) - 0.055 * l;
    const k = 54.0;
    const a = Math.sin(k * da - phase);
    const b = Math.sin(k * db - phase + offRad);
    return { a, b, sum: 0.5 * (a + b) };
  }

  function drawAsciiGlyph(cx, cy, ch, alpha) {
    const rows = TYPE[ch];
    if (!rows) return;
    ctx.fillStyle = `rgba(206, 234, 255, ${alpha.toFixed(3)})`;
    const bx = Math.round(cx) - 2;
    const by = Math.round(cy) - 2;
    for (let j = 0; j < 3; j++) {
      const bits = rows[j];
      if (!bits) continue;
      for (let i = 0; i < 3; i++) {
        if (bits & (8 >> i)) ctx.fillRect(bx + i * 1.5, by + j * 1.5, 1.3, 1.3);
      }
    }
  }

  function renderField() {
    const isDirect = directMode();

    // Layer A: Silky glowing isophase interference wavefronts on 360x300
    wData.fill(0);
    for (let y = 0; y < WH; y++) {
      const ny = y / WH;
      for (let x = 0; x < WW; x++) {
        const nx = x / WW;
        const { m, l } = sampleField(nx, ny);
        if (m < 0.015) continue;

        const { sum } = evalWave(nx, ny, l, state.phase);
        const ridge = Math.pow(Math.max(0, Math.cos(sum * Math.PI * 0.95)), 10);
        const carrier = Math.pow(Math.max(0, sum), 2) * 0.36;
        const lumBoost = isDirect ? 0.85 : (0.45 + 0.72 * l);
        const alpha = Math.min(1, (ridge * 0.58 + carrier) * m * lumBoost);

        const idx = (y * WW + x) * 4;
        wData[idx] = 148;
        wData[idx + 1] = 212;
        wData[idx + 2] = 255;
        wData[idx + 3] = Math.round(alpha * (isDirect ? 175 : 210));
      }
    }
    wctx.putImageData(wImg, 0, 0);

    ctx.clearRect(0, 0, CW, CH);
    ctx.save();
    ctx.globalCompositeOperation = isDirect ? 'source-over' : 'screen';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(waveCanvas, 0, 0, CW, CH);

    // Layer B1: Curved geodesic latitude arcs warped by bell height & wave
    const lines = 18;
    const steps = 88;
    for (let li = 0; li < lines; li++) {
      const v0 = -0.82 + (1.40 * li) / (lines - 1);
      ctx.beginPath();
      let started = false;
      for (let si = 0; si <= steps; si++) {
        const u = -0.96 + (1.92 * si) / steps;
        if (u * u + v0 * v0 > 0.96) { started = false; continue; }
        const rxu = u * COS_T - v0 * SIN_T;
        const ryv = u * SIN_T + v0 * COS_T;
        const nx = BELL.cx + rxu * BELL.rx;
        const nyBase = BELL.cy + ryv * BELL.ry;
        const { m, l } = sampleField(nx, nyBase);
        if (m < 0.08) { started = false; continue; }
        const { sum } = evalWave(nx, nyBase, l, state.phase);
        const px = nx * CW;
        const py = (nyBase - 0.020 * l - 0.010 * sum * m) * CH;
        if (!started) { ctx.moveTo(px, py); started = true; }
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = isDirect ? 'rgba(170, 214, 255, 0.24)' : 'rgba(175, 220, 255, 0.20)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Layer B2: Sparse ASCII pixel-glyph accents along constructive wave crests
    for (let li = 0; li < lines; li++) {
      const v0 = -0.82 + (1.40 * li) / (lines - 1);
      let prevPy = null;
      for (let si = 0; si <= steps; si += 2) {
        const u = -0.96 + (1.92 * si) / steps;
        if (u * u + v0 * v0 > 0.94) { prevPy = null; continue; }
        const rxu = u * COS_T - v0 * SIN_T;
        const ryv = u * SIN_T + v0 * COS_T;
        const nx = BELL.cx + rxu * BELL.rx;
        const nyBase = BELL.cy + ryv * BELL.ry;
        const { m, l } = sampleField(nx, nyBase);
        if (m < 0.16) { prevPy = null; continue; }
        const { sum } = evalWave(nx, nyBase, l, state.phase);
        const px = nx * CW;
        const py = (nyBase - 0.020 * l - 0.010 * sum * m) * CH;
        const slope = prevPy === null ? 0 : py - prevPy;
        prevPy = py;
        if (sum < 0.24) continue;
        let glyph = slope < -0.55 ? '/' : slope > 0.55 ? '\\' : '-';
        if (sum > 0.72 && (li + si) % 6 === 0) glyph = '+';
        else if (sum < 0.36) glyph = ':';
        const alpha = Math.min(0.72, (sum - 0.14) * m * 0.78);
        drawAsciiGlyph(px, py, glyph, alpha);
      }
    }

    // In photo-free direct mode, trace a whisper-quiet bell silhouette rim
    if (isDirect && rimPoints.length) {
      ctx.fillStyle = 'rgba(150, 198, 248, 0.28)';
      for (let i = 0; i < rimPoints.length; i++) {
        const [rxp, ryp] = rimPoints[i];
        ctx.fillRect(rxp * CW - 0.75, ryp * CH - 0.75, 1.5, 1.5);
      }
    }

    // Layer C: Warm amber rhopalia pacemaker nodes (and active probe)
    const markers = [state.srcA];
    if (state.probing) markers.push(state.probe);
    else if (state.mode === 'two-source') markers.push(state.srcB);

    for (const p of markers) {
      const px = p.x * CW;
      const py = p.y * CH;
      const g = ctx.createRadialGradient(px, py, 0, px, py, 12);
      g.addColorStop(0, 'rgba(255, 224, 178, 0.95)');
      g.addColorStop(0.38, 'rgba(239, 201, 144, 0.42)');
      g.addColorStop(1, 'rgba(239, 201, 144, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe7c2';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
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

    const { l } = sampleField(state.probe.x, state.probe.y);
    const ptsA = [];
    const ptsB = [];
    const ptsSum = [];
    const samples = 44;
    for (let i = 0; i <= samples; i++) {
      const ph = state.phase + (i / samples) * Math.PI * 2;
      const { a, b, sum } = evalWave(state.probe.x, state.probe.y, l, ph);
      const px = ((i / samples) * 180).toFixed(1);
      ptsA.push(`${px},${(24 - a * 11).toFixed(1)}`);
      ptsB.push(`${px},${(24 - b * 11).toFixed(1)}`);
      ptsSum.push(`${px},${(24 - sum * 16).toFixed(1)}`);
    }
    scopeSvg.querySelector('.sc-a')?.setAttribute('points', ptsA.join(' '));
    scopeSvg.querySelector('.sc-b')?.setAttribute('points', ptsB.join(' '));
    scopeSvg.querySelector('.sc-sum')?.setAttribute('points', ptsSum.join(' '));

    const cur = evalWave(state.probe.x, state.probe.y, l, state.phase);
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

  // Unified scheduler: ~12 fps in CRT mode (~14s cycle), calm 4 fps in direct mode
  let timer = null;
  let lastTick = 0;

  function stopLoop() {
    if (timer) { window.clearTimeout(timer); timer = null; }
  }

  function scheduleLoop() {
    stopLoop();
    if (state.held || reducedMotion() || document.hidden || !state.visible) return;
    const interval = directMode() ? 250 : 85;
    timer = window.setTimeout(() => {
      const now = performance.now();
      const dt = lastTick ? Math.min(350, now - lastTick) : interval;
      lastTick = now;
      state.phase = (state.phase + (dt / 14000) * Math.PI * 2) % (Math.PI * 2);
      renderField();
      updateScope();
      scheduleLoop();
    }, interval);
  }

  function handlePointer(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pt = snapToBell({
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    });
    if (state.probing) state.probe = pt;
    else if (state.mode === 'two-source') state.srcB = pt;
    renderField();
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
    const targetX = Number(sepSlider.value) / 100;
    state.srcB = snapToBell({ x: targetX, y: state.srcB.y });
    syncUI();
    renderField();
  });

  function resetAll() {
    state.mode = 'two-source';
    state.phase = 0.9;
    state.phaseOffsetDeg = 63;
    state.srcA = { x: 0.24, y: 0.50 };
    state.srcB = { x: 0.69, y: 0.37 };
    state.chladniIdx = 0;
    state.held = false;
    state.probing = false;
    state.probe = { x: 0.46, y: 0.40 };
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

  const img = host.querySelector('.specimen-crop');
  function initWithImage() {
    if (img && img.complete && img.naturalWidth > 0) buildFieldFromImage(img);
    else buildFallbackField();
    syncUI();
    renderField();
    scheduleLoop();
  }

  if (img && !img.complete) {
    buildFallbackField();
    syncUI();
    renderField();
    img.addEventListener('load', initWithImage, { once: true });
    img.addEventListener('error', scheduleLoop, { once: true });
  } else {
    initWithImage();
  }
})();
