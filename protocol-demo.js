(() => {
  const toggleBtn = document.getElementById('crc-prefix-toggle');
  const tapeEl = document.getElementById('crc-exhibit-tape');
  const verdictEl = document.getElementById('crc-exhibit-verdict');
  const summaryEl = document.getElementById('crc-exhibit-summary');
  if (!toggleBtn || !tapeEl || !verdictEl || !summaryEl) return;

  const FRAMES = [
    [0xAA, 0x00, 0x00, 0x00, 0x00, 0x2E],
    [0xAA, 0x01, 0x00, 0x03, 0x00, 0x07],
    [0xAA, 0x02, 0x00, 0x06, 0x00, 0x7C],
  ];
  const hex = b => (b & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  function crc8(bytes) {
    let r = 0;
    for (const byte of bytes) {
      r ^= byte & 0xFF;
      for (let i = 0; i < 8; i++) r = (r & 0x80) ? (((r << 1) ^ 0x07) & 0xFF) : ((r << 1) & 0xFF);
    }
    return r;
  }

  let withNoise = true;

  function render() {
    const wire = withNoise
      ? [
          { b: 0xAA, role: 'noise', grp: 'false' },
          { b: 0xD2, role: 'noise', grp: 'false' },
          ...FRAMES[0].map((b, i) => ({ b, role: i < 4 ? 'swallowed' : 'drop', grp: i < 4 ? 'false' : 'drop' })),
          ...FRAMES[1].map((b, i) => ({ b, role: i === 0 ? 'sync' : i === 5 ? 'crc' : 'f1', grp: 'ok' })),
          ...FRAMES[2].map((b, i) => ({ b, role: i === 0 ? 'sync' : i === 5 ? 'crc' : 'f2', grp: 'ok' })),
        ]
      : FRAMES.flatMap((f, fi) => f.map((b, i) => ({ b, role: i === 0 ? 'sync' : i === 5 ? 'crc' : `f${fi}`, grp: 'ok' })));

    const cand = wire.slice(0, 6).map(x => x.b);
    const calc = crc8(cand.slice(0, 5));
    const seq = cand[1] | (cand[2] << 8);

    toggleBtn.setAttribute('aria-pressed', String(withNoise));
    toggleBtn.textContent = withNoise ? 'noise prefix: AA D2 (active) · remove' : 'noise prefix: off · add AA D2';

    tapeEl.textContent = '';
    wire.forEach((cell, i) => {
      const span = document.createElement('span');
      const inWin = i < 6;
      span.className = `ex-byte ${cell.grp === 'false' ? 'ex-amber' : cell.grp === 'drop' ? 'ex-drop' : 'ex-ok'}${inWin ? ' ex-win' : ''}`;
      const b = document.createElement('b');
      b.textContent = hex(cell.b);
      const s = document.createElement('span');
      s.textContent = withNoise
        ? (i === 0 ? 'AA!' : i === 1 ? 'D2!' : i === 2 ? 'f0.0' : i === 3 ? 'f0.1' : i === 4 ? 'f0.2' : i === 5 ? 'crc=00' : i === 6 || i === 7 ? 'drop' : cell.role)
        : cell.role;
      span.append(b, s);
      tapeEl.appendChild(span);
    });

    if (withNoise) {
      verdictEl.className = 'ex-verdict warn';
      verdictEl.textContent = `accepted window [AA D2 AA 00 00 00] · CRC-8 = 0x${hex(calc)} (PASS) · seq = ${seq} · jump to seq=1 -> 21,806 missing · 0 invalid candidates`;
      summaryEl.textContent = 'two bytes of noise ahead of frame 0 satisfy CRC-8/SMBUS as 0x00, swallow genuine frame 0, discard trailing bytes 00 2E, and still pass byte conservation (20 / 20 B accounted).';
    } else {
      verdictEl.className = 'ex-verdict ok';
      verdictEl.textContent = `accepted window [AA 00 00 00 00 2E] · CRC-8 = 0x${hex(calc)} (PASS) · seq = ${seq} -> 1 -> 2 · 0 missing · 0 discarded`;
      summaryEl.textContent = 'without the AA D2 prefix, all three genuine frames align on 6-byte boundaries and decode cleanly (18 / 18 B accounted).';
    }
  }

  toggleBtn.addEventListener('click', () => {
    withNoise = !withNoise;
    render();
  });

  // Interactive packet-field inspector on fig. 02
  const fieldCells = [...document.querySelectorAll('.wire-cell[data-field-note]')];
  const fieldNote = document.getElementById('wire-field-note');
  if (fieldCells.length && fieldNote) {
    fieldCells.forEach(cell => {
      const activate = () => {
        fieldCells.forEach(c => c.classList.toggle('is-active', c === cell));
        fieldNote.textContent = cell.dataset.fieldNote;
      };
      cell.addEventListener('click', activate);
      cell.addEventListener('focus', activate);
    });
  }

  toggleBtn.hidden = false;
  render();
})();
