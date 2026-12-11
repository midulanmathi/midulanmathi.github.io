(() => {
  const step = document.getElementById('clock-step');
  const cursor = document.getElementById('clock-cursor');
  const readout = document.getElementById('clock-state');
  function draw() {
    const cycle = step.valueAsNumber;
    // Sample the middle of each 10 µs cell, not the transition itself.
    const x = 93 + 26 * cycle;
    const time = 5 + 10 * cycle;
    const bits = [16, 8, 4, 2].map(d => (Math.floor(cycle / (d / 2)) % 2 ? 0 : 1));
    const word = bits.join('');
    const states = [2, 4, 8, 16].map((d, i) => `÷${d} ${bits[3 - i] ? 'high' : 'low'}`);
    const text = `${time} µs · ÷16..÷2 = ${word} · ${states.join(' · ')}`;
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    readout.value = text;
    step.setAttribute('aria-valuetext', text);
  }
  step.addEventListener('input', draw);
  draw();
  cursor.setAttribute('visibility', 'visible');
  step.closest('.clock-control').hidden = false;
})();
