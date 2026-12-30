(() => {
  const root = document.getElementById('scope-compare');
  if (!root) return;

  // Strictly the four scope-measured extrema from the ELECENG 3FK4 bench table — no fabricated interpolation.
  const DROPS = {
    north: { label: 'north-down', p1: 2.91, p2: -3.31, dt: 53.2 },
    rev: { label: 'reversed', p1: -2.80, p2: 3.58, dt: 53.8 },
  };

  let view = 'overlay'; // 'north' | 'rev' | 'overlay'
  const btns = [...root.querySelectorAll('[data-drop-view]')];
  const svg = document.getElementById('scope-peaks-svg');
  const noteEl = document.getElementById('scope-peaks-note');
  if (!svg || !noteEl) return;

  // Map voltage [-4.0 .. +4.0] -> y [170 .. 22] (0 V at y = 96)
  const vy = v => (96 - (v / 4.0) * 74).toFixed(1);
  // Peak 1 aligned at x = 132; Peak 2 at x = 132 + dt * 4.2 (~356, leaving ample label room)
  const tx = ms => (132 + ms * 4.2).toFixed(1);

  function drawDrop(key, color, dashed) {
    const d = DROPS[key];
    const x1 = tx(0), y1 = vy(d.p1);
    const x2 = tx(d.dt), y2 = vy(d.p2);
    const dash = dashed ? ' stroke-dasharray="4 3"' : '';
    const sign1 = d.p1 > 0 ? `+${d.p1.toFixed(2)} V` : `−${Math.abs(d.p1).toFixed(2)} V`;
    const sign2 = d.p2 > 0 ? `+${d.p2.toFixed(2)} V` : `−${Math.abs(d.p2).toFixed(2)} V`;
    const ly1 = d.p1 > 0 ? Number(y1) - 10 : Number(y1) + 17;
    const ly2 = d.p2 > 0 ? Number(y2) - 10 : Number(y2) + 17;
    return `
      <g class="peak-series">
        <line x1="${x1}" y1="96" x2="${x1}" y2="${y1}" stroke="${color}" stroke-width="2"${dash}/>
        <circle cx="${x1}" cy="${y1}" r="4.5" fill="${color}"/>
        <text x="${Number(x1) + (key === 'north' ? -6 : 8)}" y="${ly1}" fill="${color}" font-size="11.5" text-anchor="${key === 'north' ? 'end' : 'start'}">${sign1}</text>
        <line x1="${x2}" y1="96" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2.4"${dash}/>
        <circle cx="${x2}" cy="${y2}" r="5" fill="${color}"/>
        <text x="${Number(x2) + 9}" y="${ly2}" fill="${color}" font-size="11.5">${sign2} (${d.dt} ms)</text>
      </g>`;
  }

  function render() {
    btns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dropView === view)));
    const layer = svg.querySelector('#scope-peaks-layer');
    if (!layer) return;

    let markup = '';
    if (view === 'north') {
      markup = drawDrop('north', '#9ec8fa', false);
      const pct = (((3.31 - 2.91) / 2.91) * 100).toFixed(1);
      noteEl.textContent = `north-down drop: +2.91 V -> −3.31 V across 53.2 ms. second peak is ${pct}% larger in magnitude.`;
    } else if (view === 'rev') {
      markup = drawDrop('rev', '#f2cf9b', false);
      const pct = (((3.58 - 2.80) / 2.80) * 100).toFixed(1);
      noteEl.textContent = `reversed drop: −2.80 V -> +3.58 V across 53.8 ms. polarity flips cleanly; second peak is ${pct}% larger in magnitude.`;
    } else {
      markup = drawDrop('north', '#9ec8fa', false) + drawDrop('rev', '#f2cf9b', true);
      noteEl.textContent = 'overlay aligned to peak 1 (t = 0 ms): north-down (blue) vs. reversed (amber). polarity flips cleanly across ~53.5 ms, and peak 2 stays larger on both drops (+13.7% and +27.9%).';
    }
    layer.innerHTML = markup;
  }

  btns.forEach(b => b.addEventListener('click', () => { view = b.dataset.dropView; render(); }));
  const ctrl = document.getElementById('scope-compare-controls');
  if (ctrl) ctrl.hidden = false;
  render();
})();
