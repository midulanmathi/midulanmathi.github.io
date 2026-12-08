(() => {
  const step = document.getElementById('clock-step');
  const cursor = document.getElementById('clock-cursor');
  const readout = document.getElementById('clock-state');
  function draw() {
    const cycle = step.valueAsNumber;
    // Sample the middle of each 10 µs cell, not the transition itself.
    const x = 93 + 26 * cycle;
    const time = 5 + 10 * cycle;
    const states = [2, 4, 8, 16].map(d => `÷${d} ${Math.floor(cycle / (d / 2)) % 2 ? 'low' : 'high'}`);
    const text = `${time} µs · ${states.join(' · ')}`;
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
