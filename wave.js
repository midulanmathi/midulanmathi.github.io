(() => {
  const host = document.getElementById('wave-field');
  if (!host) return;

  // Exact 1:1 coordinate lock matching 960x880 (12:11) media/specimen.webp & 240x220 media/bell-mask.png
  const CW = 960;
  const CH = 880;
  const MW = 240;
  const MH = 220;
  const TILT = -0.14;
  const COS_T = Math.cos(TILT);
  const SIN_T = Math.sin(TILT);

  const CHLADNI_MODES = [
    [2, 3],
    [3, 5],
    [4, 7],
    [5, 6],
  ];

  // Smooth hemisphere center & radii covering the full masked bell dome
  const BELL = { cx: 0.445, cy: 0.355, rx: 0.415, ry: 0.335 };

  // Back-side underside bell lip tracing the real lower-left lobe & subumbrella margin
  const BACK_LIP_PTS = [
    [0.068, 0.562],
    [0.100, 0.635],
    [0.155, 0.675],
    [0.215, 0.684],
    [0.280, 0.664],
    [0.345, 0.618],
    [0.415, 0.558],
    [0.490, 0.508],
    [0.575, 0.470],
    [0.660, 0.436],
    [0.730, 0.408],
    [0.768, 0.382],
  ];

  // Paired fluted oral arms trailing from the subumbrella
  const ORAL_ARMS = [
    [
      [[0.345, 0.585], [0.395, 0.690], [0.475, 0.775], [0.590, 0.855], [0.690, 0.935]],
      [[0.365, 0.595], [0.425, 0.685], [0.510, 0.775], [0.620, 0.850], [0.705, 0.925]],
    ],
    [
      [[0.475, 0.515], [0.555, 0.635], [0.650, 0.755], [0.745, 0.860], [0.835, 0.945]],
      [[0.498, 0.525], [0.585, 0.635], [0.680, 0.755], [0.775, 0.855], [0.848, 0.935]],
    ],
    [
      [[0.575, 0.470], [0.660, 0.585], [0.750, 0.700], [0.845, 0.760], [0.935, 0.785]],
      [[0.598, 0.478], [0.685, 0.585], [0.775, 0.695], [0.865, 0.750], [0.942, 0.775]],
    ],
  ];

  // Gossamer margin tentacles sweeping down and right along the real tendrils
  const TENTACLES = [
    [[0.185, 0.665], [0.220, 0.742], [0.258, 0.812], [0.278, 0.868]],
    [[0.235, 0.668], [0.272, 0.748], [0.308, 0.822], [0.335, 0.882]],
    [[0.285, 0.648], [0.322, 0.732], [0.368, 0.808], [0.412, 0.872]],
    [[0.425, 0.540], [0.470, 0.630], [0.525, 0.715], [0.585, 0.785]],
    [[0.640, 0.440], [0.698, 0.535], [0.762, 0.612], [0.832, 0.662]],
    [[0.700, 0.415], [0.758, 0.508], [0.825, 0.582], [0.888, 0.628]],
    [[0.748, 0.395], [0.805, 0.478], [0.868, 0.542], [0.918, 0.578]],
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
    'rgba(78, 132, 198, 0.50)',
    'rgba(104, 162, 228, 0.66)',
    'rgba(138, 194, 248, 0.80)',
    'rgba(176, 222, 255, 0.90)',
    'rgba(222, 243, 255, 0.97)',
    'rgba(255, 255, 255, 1.0)',
  ];
  const INK_MINIMAL = [
    'rgba(84, 134, 194, 0.34)',
    'rgba(108, 160, 220, 0.48)',
    'rgba(136, 188, 242, 0.62)',
    'rgba(166, 210, 250, 0.74)',
    'rgba(196, 228, 255, 0.84)',
    'rgba(218, 238, 255, 0.90)',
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

  // Exact pixel-bell alpha mask loaded from media/bell-mask.png (240x220)
  // R = 32px inward distance feather, G = crisp bell silhouette for minimal contour & hit-testing
  const fadeMask = new Float32Array(MW * MH);
  const solidMask = new Float32Array(MW * MH);
  const rimPts = [];
  let hasMask = false;

  const state = {
    mode: 'two-source', // 'two-source' | 'chladni'
    phase: 0.9,
    phaseOffsetDeg: 63,
    wavenumber: 24,
    srcA: { u: 0.30, v: 0.52 },
    srcB: { u: 0.72, v: 0.44 },
    chladniIdx: 0,
    held: false,
    probing: false,
    probe: { u: 0.50, v: 0.48 },
    hoverPt: null,
    dragging: false,
    impulse: null,
    visible: true,
  };

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const directMode = () => document.documentElement.dataset.mode === 'direct';
  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  function buildFallbackMask() {
    for (let y = 0; y < MH; y++) {
      const ny = y / MH;
      for (let x = 0; x < MW; x++) {
        const nx = x / MW;
        const dx = (nx - BELL.cx) / BELL.rx;
        const dy = (ny - BELL.cy) / BELL.ry;
        const u = dx * COS_T + dy * SIN_T;
        const v = -dx * SIN_T + dy * COS_T;
        const r = Math.hypot(u, v);
        const m = (1 - smoothstep(0.84, 1.0, r)) * (1 - smoothstep(0.32, 0.78, v));
        fadeMask[y * MW + x] = m;
        solidMask[y * MW + x] = m;
      }
    }
    hasMask = false;
  }

  function loadMaskFromImage(img) {
    try {
      const off = document.createElement('canvas');
      off.width = MW;
      off.height = MH;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.drawImage(img, 0, 0, MW, MH);
      const src = octx.getImageData(0, 0, MW, MH).data;
      for (let i = 0; i < MW * MH; i++) {
        fadeMask[i] = src[i * 4] / 255;
        solidMask[i] = src[i * 4 + 1] / 255;
      }
      rimPts.length = 0;
      for (let y = 1; y < MH - 1; y++) {
        for (let x = 1; x < MW - 1; x++) {
          const i = y * MW + x;
          if (solidMask[i] < 0.45) continue;
          if (
            solidMask[i - 1] < 0.45 || solidMask[i + 1] < 0.45 ||
            solidMask[i - MW] < 0.45 || solidMask[i + MW] < 0.45
          ) {
            rimPts.push([x / MW, y / MH]);
          }
        }
      }
      hasMask = true;
      renderField();
    } catch {
      buildFallbackMask();
    }
  }

  function sampleChannel(buf, nx, ny) {
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return 0;
    const fx = Math.max(0, Math.min(MW - 1.001, nx * (MW - 1)));
    const fy = Math.max(0, Math.min(MH - 1.001, ny * (MH - 1)));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * MW + x0;
    return (
      buf[i00] * (1 - tx) * (1 - ty) +
      buf[i00 + 1] * tx * (1 - ty) +
      buf[i00 + MW] * (1 - tx) * ty +
      buf[i00 + MW + 1] * tx * ty
    );
  }
  const sampleFade = (nx, ny) => sampleChannel(fadeMask, nx, ny);
  const sampleSolid = (nx, ny) => sampleChannel(solidMask, nx, ny);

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

  // Smooth curved hemisphere mapping (u,v in [0..1]) -> normalized canvas coords (bx, by)
  function bellBasePoint(u, v) {
    const su = (u - 0.5) * 2.0; // [-1..1]
    const sv = (v - 0.48) * 2.0; // [-0.96..1.04]
    const arch = Math.cos(su * Math.PI * 0.42) * 0.085;
    const lu = su * BELL.rx;
    const lv = (sv * BELL.ry) - arch;
    const bx = BELL.cx + lu * COS_T - lv * SIN_T;
    const by = BELL.cy + lu * SIN_T + lv * COS_T;
    return [bx, by];
  }

  function evalImpulse(u, v, now) {
    if (!state.impulse) return 0;
    const age = (now - state.impulse.start) / 1000;
    if (age < 0 || age > state.impulse.dur) {
      state.impulse = null;
      return 0;
    }
    const r = Math.hypot((u - state.impulse.u) * 1.18, v - state.impulse.v);
    const front = age * 0.92;
    const ring = Math.exp(-Math.pow((r - front) / 0.11, 2));
    const decay = Math.exp(-age * 1.5);
    return 0.95 * ring * decay * Math.cos(28 * (r - front));
  }

  function evalSurface(u, v, phase, now = performance.now()) {
    const offRad = (state.phaseOffsetDeg * Math.PI) / 180;
    const imp = evalImpulse(u, v, now);
    if (state.mode === 'chladni') {
      const [n, m] = CHLADNI_MODES[state.chladniIdx];
      const mod = Math.cos(phase);
      const a = Math.cos(n * Math.PI * u) * Math.cos(m * Math.PI * v) * mod;
      const b = -Math.cos(m * Math.PI * u) * Math.cos(n * Math.PI * v) * mod;
      return { a, b, sum: a + b + imp };
    }
    const da = Math.hypot((u - state.srcA.u) * 1.18, v - state.srcA.v);
    const db = Math.hypot((u - state.srcB.u) * 1.18, v - state.srcB.v);
    const k = state.wavenumber;
    const a = Math.exp(-1.15 * da) * Math.sin(k * da - phase);
    const b = Math.exp(-1.15 * db) * Math.sin(k * db - phase + offRad);
    return { a, b, sum: a + b + imp };
  }

  function surfaceToPx(u, v, phase, now = performance.now()) {
    const [bx, by] = bellBasePoint(u, v);
    const fBase = sampleFade(bx, by);
    const { sum } = evalSurface(u, v, phase, now);
    const disp = 0.036 * fBase * (sum * 0.5);
    const px = (bx + disp * SIN_T) * CW;
    const py = (by - disp * COS_T) * CH;
    return { px, py, sum, fBase };
  }

  function pointerToUV(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const onBell = sampleSolid(nx, ny) > 0.25;
    const dx = nx - BELL.cx;
    const dy = ny - BELL.cy;
    const lu = dx * COS_T + dy * SIN_T;
    const lv = -dx * SIN_T + dy * COS_T;
    const su = lu / BELL.rx;
    const arch = Math.cos(Math.max(-1, Math.min(1, su)) * Math.PI * 0.42) * 0.085;
    const sv = (lv + arch) / BELL.ry;
    const u = Math.max(0.06, Math.min(0.94, su * 0.5 + 0.5));
    const v = Math.max(0.08, Math.min(0.92, sv * 0.5 + 0.48));
    return { u, v, onBell };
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

  function strokeFadedSpline(pts, colorStart, colorEnd, width, dash = []) {
    if (!pts.length) return;
    ctx.save();
    ctx.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const [x, y] = sampleSpline(pts, i / steps);
      if (i === 0) ctx.moveTo(x * CW, y * CH);
      else ctx.lineTo(x * CW, y * CH);
    }
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];
    const grad = ctx.createLinearGradient(x0 * CW, y0 * CH, x1 * CW, y1 * CH);
    grad.addColorStop(0, colorStart);
    grad.addColorStop(0.65, colorStart);
    grad.addColorStop(1, colorEnd);
    ctx.strokeStyle = grad;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore();
  }

  function renderField() {
    const isDirect = directMode();
    const palette = isDirect ? INK_MINIMAL : INK_VISUAL;
    const now = performance.now();
    ctx.clearRect(0, 0, CW, CH);

    // Minimal mode: draw pixel-exact bell contour, back underside lip, and trailing oral arms/tentacles
    if (isDirect) {
      strokeFadedSpline(
        BACK_LIP_PTS,
        'rgba(140, 192, 246, 0.24)',
        'rgba(132, 184, 242, 0.14)',
        1.05,
        [2, 4]
      );
      if (rimPts.length) {
        ctx.fillStyle = 'rgba(140, 192, 246, 0.32)';
        for (let i = 0; i < rimPts.length; i++) {
          const [rx, ry] = rimPts[i];
          ctx.fillRect(rx * CW - 0.8, ry * CH - 0.8, 1.6, 1.6);
        }
      }
      for (const [primary, secondary] of ORAL_ARMS) {
        strokeFadedSpline(primary, 'rgba(130, 184, 242, 0.24)', 'rgba(130, 184, 242, 0.03)', 1.15, [3, 5]);
        strokeFadedSpline(secondary, 'rgba(120, 174, 232, 0.14)', 'rgba(120, 174, 232, 0.02)', 0.9, [2, 6]);
      }
      for (const tentacle of TENTACLES) {
        strokeFadedSpline(tentacle, 'rgba(124, 178, 236, 0.16)', 'rgba(124, 178, 236, 0.01)', 0.75, [1.5, 4.5]);
      }
    }

    // 3D hidden-surface skyline occlusion across bell-local horizontal bins
    const BIN_W = 4;
    const BINS = Math.ceil((CW * 1.4) / BIN_W);
    const skyline = new Float32Array(BINS);
    skyline.fill(Infinity);

    const ROWS = 30;
    const COLS = 112;

    for (let ri = 0; ri < ROWS; ri++) {
      const v = 1.0 - (0.98 * ri) / (ROWS - 1);
      let prevPy = null;
      let prevVisPx = null;
      let prevVisPy = null;

      for (let ci = 0; ci <= COLS; ci++) {
        const u = (1.0 * ci) / COLS;
        const { px, py, sum } = surfaceToPx(u, v, state.phase, now);

        // Exact inward distance feather sampled at the displaced screen coordinate
        const f = sampleFade(px / CW, py / CH);
        const alpha = isDirect ? Math.pow(f, 0.85) * 0.82 : Math.pow(f, 0.85);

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

        if (f < 0.03) {
          prevVisPx = null;
          continue;
        }

        let glyph = '.';
        if (slope < -1.15) glyph = '/';
        else if (slope > 1.15) glyph = '\\';
        else if (sum > 0.92 && f > 0.45) glyph = '+';
        else if (sum > 0.45) glyph = '=';
        else if (sum > 0.05) glyph = '-';
        else if (sum > -0.35) glyph = ':';

        const norm = Math.max(0, Math.min(1, (sum * 0.5 + 0.5) * 0.72 + f * 0.28));
        const lvl = Math.min(5, Math.max(0, Math.floor(norm * 6)));

        ctx.globalAlpha = alpha;

        if (prevVisPx !== null && sum > 0.34 && f > 0.22 && Math.hypot(px - prevVisPx, py - prevVisPy) < 18) {
          ctx.beginPath();
          ctx.moveTo(prevVisPx, prevVisPy);
          ctx.lineTo(px, py);
          ctx.strokeStyle = isDirect ? 'rgba(176, 218, 252, 0.18)' : 'rgba(182, 226, 255, 0.30)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        prevVisPx = px;
        prevVisPy = py;

        if (ci % 2 === 0 || sum > 0.55) {
          drawGlyph(px, py, glyph, palette[lvl]);
        }
      }
    }

    ctx.globalAlpha = 1;

    // Whisper-thin baseline vector A -- B while dragging source B
    if (state.dragging && !state.probing && state.mode === 'two-source') {
      const pA = surfaceToPx(state.srcA.u, state.srcA.v, state.phase, now);
      const pB = surfaceToPx(state.srcB.u, state.srcB.v, state.phase, now);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pA.px, pA.py);
      ctx.lineTo(pB.px, pB.py);
      ctx.strokeStyle = 'rgba(239, 201, 144, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // Amber pacemaker / source markers
    const markers = [{ pt: state.srcA, active: false }];
    if (state.probing) markers.push({ pt: state.probe, active: true });
    else if (state.mode === 'two-source') markers.push({ pt: state.srcB, active: true });

    for (const { pt, active } of markers) {
      const { px, py } = surfaceToPx(pt.u, pt.v, state.phase, now);
      const rGlow = active ? 16 : 12;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rGlow);
      g.addColorStop(0, isDirect ? 'rgba(255, 226, 182, 0.82)' : 'rgba(255, 226, 182, 0.96)');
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

    if (state.hoverPt && !state.probing) {
      const { px, py } = surfaceToPx(state.hoverPt.u, state.hoverPt.v, state.phase, now);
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
  const noteBtn = document.getElementById('field-note-btn');
  const notePop = document.getElementById('field-note');
  const holdBtn = document.getElementById('field-hold');
  const holdLabel = holdBtn?.querySelector('.hold-label');
  const adjustBtn = document.getElementById('field-adjust');
  const controlsPanel = document.getElementById('field-controls');
  const modeBtns = [...document.querySelectorAll('.fc-btn[data-wave-mode]')];
  const nextChladniBtn = document.getElementById('wave-chladni-next');
  const cancelBtn = document.getElementById('wave-cancel');
  const pulseBtn = document.getElementById('wave-pulse');
  const probeBtn = document.getElementById('wave-probe');
  const resetBtn = document.getElementById('wave-reset');
  const phaseSlider = document.getElementById('wave-phase');
  const phaseVal = document.getElementById('wave-phase-val');
  const kSlider = document.getElementById('wave-k');
  const kVal = document.getElementById('wave-k-val');
  const sepSlider = document.getElementById('wave-sep');
  const sepVal = document.getElementById('wave-sep-val');
  const scopeWrap = document.getElementById('wave-scope');
  const scopeSvg = document.getElementById('wave-scope-svg');
  const scopeText = document.getElementById('wave-scope-text');

  function activeProbeUV() {
    if (state.probing) return state.probe;
    if (state.hoverPt) return state.hoverPt;
    return state.probe;
  }

  function updateScope() {
    if (!scopeWrap || !scopeSvg || !scopeText) return;
    const isOpen = controlsPanel && !controlsPanel.hidden;
    scopeWrap.hidden = !isOpen;
    if (!isOpen) return;

    const uv = activeProbeUV();
    const ptsA = [];
    const ptsB = [];
    const ptsSum = [];
    const samples = 44;
    for (let i = 0; i <= samples; i++) {
      const ph = state.phase + (i / samples) * Math.PI * 2;
      const { a, b, sum } = evalSurface(uv.u, uv.v, ph);
      const px = ((i / samples) * 180).toFixed(1);
      ptsA.push(`${px},${(24 - a * 10).toFixed(1)}`);
      ptsB.push(`${px},${(24 - b * 10).toFixed(1)}`);
      ptsSum.push(`${px},${(24 - sum * 9).toFixed(1)}`);
    }
    scopeSvg.querySelector('.sc-a')?.setAttribute('points', ptsA.join(' '));
    scopeSvg.querySelector('.sc-b')?.setAttribute('points', ptsB.join(' '));
    scopeSvg.querySelector('.sc-sum')?.setAttribute('points', ptsSum.join(' '));

    const cur = evalSurface(uv.u, uv.v, state.phase);
    const tag = state.probing ? 'locked' : (state.hoverPt ? 'hover' : 'center');
    scopeText.textContent = `${tag} · A=${cur.a.toFixed(2)}  B=${cur.b.toFixed(2)}  A+B=${cur.sum.toFixed(2)}`;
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
    if (cancelBtn) cancelBtn.setAttribute('aria-pressed', String(state.phaseOffsetDeg === 180));
    if (probeBtn) probeBtn.setAttribute('aria-pressed', String(state.probing));
    if (phaseSlider) phaseSlider.value = String(state.phaseOffsetDeg);
    if (phaseVal) phaseVal.textContent = `${state.phaseOffsetDeg}°`;
    if (kSlider) {
      kSlider.value = String(state.wavenumber);
      kSlider.disabled = state.mode !== 'two-source';
    }
    if (kVal) kVal.textContent = String(state.wavenumber);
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
    const hasImpulse = Boolean(state.impulse);
    if ((state.held && !hasImpulse) || reducedMotion() || document.hidden || !state.visible) return;
    const interval = directMode() ? 90 : 42;
    timer = window.setTimeout(() => {
      const now = performance.now();
      const dt = lastTick ? Math.min(250, now - lastTick) : interval;
      lastTick = now;
      if (!state.held) {
        state.phase = (state.phase + (dt / 10000) * Math.PI * 2) % (Math.PI * 2);
      }
      renderField();
      updateScope();
      scheduleLoop();
    }, interval);
  }

  function fireImpulse(u, v) {
    state.impulse = { u, v, start: performance.now(), dur: 2.6 };
    lastTick = 0;
    renderField();
    scheduleLoop();
  }

  let downClient = null;
  let moved = false;

  canvas.addEventListener('pointerdown', e => {
    const uv = pointerToUV(e);
    if (!uv || !uv.onBell) return;
    state.dragging = true;
    downClient = { x: e.clientX, y: e.clientY, uv };
    moved = false;
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener('pointermove', e => {
    const uv = pointerToUV(e);
    if (state.dragging && uv) {
      if (downClient && Math.hypot(e.clientX - downClient.x, e.clientY - downClient.y) > 5) {
        moved = true;
      }
      if (moved) {
        if (state.probing) state.probe = { u: uv.u, v: uv.v };
        else if (state.mode === 'two-source') state.srcB = { u: uv.u, v: uv.v };
        renderField();
        syncUI();
      }
    } else {
      state.hoverPt = uv && uv.onBell ? { u: uv.u, v: uv.v } : null;
      if (controlsPanel && !controlsPanel.hidden) updateScope();
      if (state.held || reducedMotion()) renderField();
    }
  });

  const endDrag = () => {
    if (state.dragging && !moved && downClient) {
      if (state.probing) {
        state.probe = { u: downClient.uv.u, v: downClient.uv.v };
        syncUI();
      } else {
        fireImpulse(downClient.uv.u, downClient.uv.v);
      }
    }
    state.dragging = false;
    downClient = null;
    if (state.held || reducedMotion()) renderField();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    state.hoverPt = null;
    if (controlsPanel && !controlsPanel.hidden) updateScope();
    if (state.held || reducedMotion()) renderField();
  });

  holdBtn?.addEventListener('click', () => {
    state.held = !state.held;
    lastTick = 0;
    syncUI();
    renderField();
    scheduleLoop();
  });

  function setNoteOpen(open) {
    if (!noteBtn || !notePop) return;
    notePop.hidden = !open;
    noteBtn.setAttribute('aria-expanded', String(open));
  }

  noteBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const open = notePop?.hidden;
    if (open && controlsPanel && !controlsPanel.hidden) {
      controlsPanel.hidden = true;
      adjustBtn?.setAttribute('aria-expanded', 'false');
    }
    setNoteOpen(Boolean(open));
  });

  document.addEventListener('click', e => {
    if (notePop && !notePop.hidden && !notePop.contains(e.target) && e.target !== noteBtn) {
      setNoteOpen(false);
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && notePop && !notePop.hidden) {
      setNoteOpen(false);
      noteBtn?.focus();
    }
  });

  adjustBtn?.addEventListener('click', () => {
    if (!controlsPanel) return;
    const open = controlsPanel.hidden;
    if (open) setNoteOpen(false);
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

  cancelBtn?.addEventListener('click', () => {
    state.phaseOffsetDeg = state.phaseOffsetDeg === 180 ? 63 : 180;
    syncUI();
    renderField();
  });

  pulseBtn?.addEventListener('click', () => {
    fireImpulse(0.50, 0.48);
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

  kSlider?.addEventListener('input', () => {
    state.wavenumber = Number(kSlider.value);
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
    state.wavenumber = 24;
    state.srcA = { u: 0.30, v: 0.52 };
    state.srcB = { u: 0.72, v: 0.44 };
    state.chladniIdx = 0;
    state.held = false;
    state.probing = false;
    state.probe = { u: 0.50, v: 0.48 };
    state.impulse = null;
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

  buildFallbackMask();
  const maskImg = new Image();
  maskImg.onload = () => loadMaskFromImage(maskImg);
  maskImg.src = 'media/bell-mask.png?v=2';

  syncUI();
  renderField();
  scheduleLoop();
})();
