(() => {
  const SYNC = 0xAA;
  const PACKET_SIZE = 6;
  const hex = b => (b & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  const get = id => document.getElementById(id);

  // Port of host/protocol.py and Core/Src/protocol.c (CRC-8/SMBUS, poly 0x07)
  function crc8(bytes) {
    let r = 0;
    for (const byte of bytes) {
      r ^= byte & 0xFF;
      for (let i = 0; i < 8; i++) {
        r = (r & 0x80) ? (((r << 1) ^ 0x07) & 0xFF) : ((r << 1) & 0xFF);
      }
    }
    return r;
  }

  function encodePacket(seq, sample) {
    const s = seq & 0xFFFF;
    const v = sample & 0xFFFF;
    const body = [SYNC, s & 0xFF, (s >> 8) & 0xFF, v & 0xFF, (v >> 8) & 0xFF];
    body.push(crc8(body));
    return body;
  }

  function decodePacket(bytes) {
    if (bytes.length !== PACKET_SIZE || bytes[0] !== SYNC) return null;
    if (crc8(bytes.slice(0, 5)) !== bytes[5]) return null;
    return {
      seq: bytes[1] | (bytes[2] << 8),
      sample: bytes[3] | (bytes[4] << 8),
      crc: bytes[5],
    };
  }

  // Independent literal bytes emitted by Core/Src/protocol.c (test_encoder.c / test_known_packet)
  const C_FIXTURES = [
    [0xAA, 0x00, 0x00, 0x00, 0x00, 0x2E], // seq=0, sample=0
    [0xAA, 0x01, 0x00, 0x03, 0x00, 0x07], // seq=1, sample=3
    [0xAA, 0x02, 0x00, 0x06, 0x00, 0x7C], // seq=2, sample=6
    [0xAA, 0x03, 0x00, 0x09, 0x00, 0xA9], // seq=3, sample=9
    [0xAA, 0x04, 0x00, 0x0C, 0x00, 0x8A], // seq=4, sample=12
    [0xAA, 0x05, 0x00, 0x0F, 0x00, 0xA3], // seq=5, sample=15
  ];
  const KNOWN_PACKET = [0xAA, 0x88, 0x13, 0x50, 0xC3, 0xFB]; // seq=5000, sample=50000 (16-bit serialization test)

  // Startup oracle self-check against independent SMBUS vector & C-encoded literal fixture
  const smbusCheck = crc8([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39]) === 0xF4;
  const knownDecoded = decodePacket(KNOWN_PACKET);
  const knownEncoded = encodePacket(5000, 50000);
  const oracleOk = smbusCheck
    && knownDecoded?.seq === 5000
    && knownDecoded?.sample === 50000
    && KNOWN_PACKET.every((b, i) => b === knownEncoded[i]);
  console.assert(oracleOk, 'Protocol oracle self-check failed');
  const oracleWarn = get('oracle-warn');
  if (oracleWarn && !oracleOk) {
    oracleWarn.hidden = false;
    oracleWarn.textContent = 'self-check failed: browser CRC/packet port diverged from C fixture.';
  }

  // Exact port of host/stream.py StreamParser + SequenceTracker with incremental chunk stepping
  function runStream(wireItems, chunkSize, maxChunks = Infinity) {
    const buffer = [];
    let discarded = 0;
    let invalidCandidates = 0;
    const accepted = [];
    const events = [];
    const fates = wireItems.map(() => ({ cls: 'b-pending', tag: 'wait' }));
    const chunkStarts = new Set();

    let last = null;
    let missing = 0;
    let duplicates = 0;
    let stale = 0;

    function observeSeq(seq, sample, crcByte, startIdx) {
      if (last === null) {
        last = seq;
        events.push({ kind: 'ok', text: `[ok] @${String(startIdx).padStart(2, '0')} seq=${String(seq).padStart(4, '0')} sample=${String(sample).padStart(4, '0')} crc=${hex(crcByte)}` });
        return;
      }
      const delta = (seq - last) & 0xFFFF;
      if (delta === 0) {
        duplicates += 1;
        events.push({ kind: 'warn', text: `[dup] @${String(startIdx).padStart(2, '0')} seq=${String(seq).padStart(4, '0')} repeats last=${String(last).padStart(4, '0')} -> duplicates=${duplicates}` });
        return;
      }
      if (delta >= 0x8000) {
        stale += 1;
        events.push({ kind: 'warn', text: `[stale] @${String(startIdx).padStart(2, '0')} seq=${String(seq).padStart(4, '0')} behind last=${String(last).padStart(4, '0')} (delta=0x${delta.toString(16).toUpperCase()}) -> stale=${stale}` });
        return;
      }
      if (delta > 1) {
        missing += delta - 1;
        events.push({ kind: 'warn', text: `[gap] @${String(startIdx).padStart(2, '0')} seq=${String(seq).padStart(4, '0')} after ${String(last).padStart(4, '0')} -> missing +${delta - 1} (total ${missing})` });
      } else if (last === 0xFFFF && seq === 0) {
        events.push({ kind: 'ok', text: `[wrap] @${String(startIdx).padStart(2, '0')} seq=0000 after 65535 -> clean u16 rollover, sample=${String(sample).padStart(4, '0')}` });
      } else {
        events.push({ kind: 'ok', text: `[ok] @${String(startIdx).padStart(2, '0')} seq=${String(seq).padStart(4, '0')} sample=${String(sample).padStart(4, '0')} crc=${hex(crcByte)}` });
      }
      last = seq;
    }

    const totalChunks = Math.ceil(wireItems.length / chunkSize);
    const limitChunks = Math.min(totalChunks, maxChunks);
    let totalFed = 0;

    for (let c = 0; c < limitChunks; c++) {
      const offset = c * chunkSize;
      chunkStarts.add(offset);
      const slice = wireItems.slice(offset, offset + chunkSize);
      totalFed += slice.length;
      for (const item of slice) buffer.push(item);

      while (true) {
        const start = buffer.findIndex(x => x.val === SYNC);
        if (start === -1) {
          for (const dropped of buffer) {
            fates[dropped.idx] = { cls: 'b-discard', tag: 'noise' };
          }
          discarded += buffer.length;
          if (buffer.length > 0) {
            events.push({ kind: 'dim', text: `[drop] ${buffer.length} non-sync byte${buffer.length > 1 ? 's' : ''} discarded` });
          }
          buffer.length = 0;
          break;
        }

        if (start > 0) {
          for (let i = 0; i < start; i++) {
            fates[buffer[i].idx] = { cls: 'b-discard', tag: 'noise' };
          }
          discarded += start;
          events.push({ kind: 'dim', text: `[sync] skipped ${start} leading byte${start > 1 ? 's' : ''} before 0xAA @${String(buffer[start].idx).padStart(2, '0')}` });
          buffer.splice(0, start);
        }

        if (buffer.length < PACKET_SIZE) break;

        const candItems = buffer.slice(0, PACKET_SIZE);
        const candBytes = candItems.map(x => x.val);
        const pkt = decodePacket(candBytes);

        if (!pkt) {
          invalidCandidates += 1;
          discarded += 1;
          const bad = buffer.shift();
          fates[bad.idx] = { cls: 'b-bad-sync', tag: 'badAA' };
          const calc = crc8(candBytes.slice(0, 5));
          events.push({ kind: 'warn', text: `[crc fail] @${String(bad.idx).padStart(2, '0')} sent=${hex(candBytes[5])} calc=${hex(calc)} -> drop 1 B (del buffer[0]), rescan` });
          continue;
        }

        accepted.push(pkt);
        const roles = ['sync', 'seq', 'seq', 'smp', 'smp', 'crc'];
        const classes = ['b-sync', '', '', '', '', 'b-crc'];
        candItems.forEach((it, j) => {
          fates[it.idx] = { cls: classes[j], tag: roles[j] };
        });
        observeSeq(pkt.seq, pkt.sample, pkt.crc, candItems[0].idx);
        buffer.splice(0, PACKET_SIZE);
      }

      if (maxChunks !== Infinity) {
        events.push({
          kind: 'dim',
          text: `[read ${String(c + 1).padStart(2, '0')}] fed ${totalFed}/${wireItems.length} B -> decoded ${accepted.length}, buffered ${buffer.length} B`,
        });
      }
    }

    for (const rem of buffer) {
      fates[rem.idx] = { cls: 'b-buffered', tag: 'buf' };
    }

    return {
      accepted,
      missing,
      duplicates,
      stale,
      invalidCandidates,
      discarded,
      buffered: buffer.length,
      totalFed,
      totalBytes: wireItems.length,
      chunksFed: limitChunks,
      totalChunks,
      chunkStarts,
      fates,
      events,
    };
  }

  function buildScenario(name) {
    const baseFrames = C_FIXTURES.map(f => f.slice());
    if (name === 'clean') {
      const bytes = baseFrames.flat().map((val, idx) => ({ val, fault: false, idx }));
      return {
        note: 'six literal C-encoder frames (seq 0..5, sample = seq × 3). click "reset" then "feed next chunk" to watch partial frames wait in the rolling buffer across misaligned reads.',
        wire: bytes,
      };
    }
    if (name === 'flip') {
      const mod = baseFrames.map(f => f.slice());
      mod[2][3] ^= 0x01;
      const flat = mod.flat();
      return {
        note: 'bit 0 flipped in frame 2 sample byte (offset 15). CRC-8 fails, parser drops 1 byte at a time across the damaged frame, resyncs on frame 3, and reports missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 15, idx })),
      };
    }
    if (name === 'delete') {
      const mod = baseFrames.map(f => f.slice());
      mod[2].splice(3, 1);
      const flat = mod.flat();
      return {
        note: 'one byte deleted from frame 2 (offset 15). the remaining stream shifts by 1 byte; CRC rejects the malformed 6-byte window, parser slides byte-by-byte until frame 3 0xAA, and reports missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 14 || idx === 15, idx })),
      };
    }
    if (name === 'insert') {
      const mod = baseFrames.map(f => f.slice());
      mod[2].splice(3, 0, 0x99);
      const flat = mod.flat();
      return {
        note: 'spurious byte 0x99 inserted inside frame 2 (offset 15). CRC fails, damaged bytes are discarded, and resync locks onto frame 3 with missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 15, idx })),
      };
    }
    if (name === 'false-sync') {
      const lead = [0x11, 0xAA, 0xAA, 0x99];
      const pieces = [
        ...lead.map(v => ({ val: v, fault: true })),
        ...baseFrames[0].map(v => ({ val: v, fault: false })),
        ...baseFrames[1].map(v => ({ val: v, fault: false })),
        ...baseFrames[2].map(v => ({ val: v, fault: false })),
        { val: 0xAA, fault: true },
        ...baseFrames[3].map(v => ({ val: v, fault: false })),
        ...baseFrames[4].map(v => ({ val: v, fault: false })),
        ...baseFrames[5].map(v => ({ val: v, fault: false })),
      ];
      return {
        note: 'noise containing false 0xAA headers (11 AA AA 99 before frame 0, plus stray AA before frame 3). because CRC failure drops 1 byte instead of 6, these overlapping candidates reject cleanly and all 6 real frames decode.',
        wire: pieces.map((x, idx) => ({ ...x, idx })),
      };
    }
    if (name === 'crc-collision') {
      // Concrete counterexample: 2-byte noise AA D2 before genuine frame 0 (AA 00 00 00 00 2E)
      // produces AA D2 AA 00 00 00 whose CRC-8/SMBUS is 0x00, swallowing frame 0 with 0 invalid candidates!
      const pieces = [
        { val: 0xAA, fault: true },
        { val: 0xD2, fault: true },
        ...baseFrames[0].map(v => ({ val: v, fault: false })),
        ...baseFrames[1].map(v => ({ val: v, fault: false })),
        ...baseFrames[2].map(v => ({ val: v, fault: false })),
      ];
      return {
        note: 'prefix frame 0 with AA D2 and the first six bytes (AA D2 AA 00 00 00) pass CRC. the parser accepts a false sequence of 43730 and loses frame 0. the jump to 1 looks like 21,806 missing frames — even though every byte is accounted for.',
        wire: pieces.map((x, idx) => ({ ...x, idx })),
      };
    }
    // Exact test_sequence_tracking vector: [65534, 65535, 0, 2, 2, 1, 3]
    const seqs = [65534, 65535, 0, 2, 2, 1, 3];
    const frames = seqs.map((s, i) => encodePacket(s, (i + 1) * 100));
    const flat = frames.flat();
    return {
      note: 'exact tests/test_protocol.py sequence vector: [65534, 65535, 0, 2, 2, 1, 3]. verifies 65535 → 0 rollover while separating gap at 1 (missing = 1), duplicate 2 (duplicates = 1), and late 1 (stale = 1).',
      wire: flat.map((val, idx) => ({ val, fault: idx >= 18 && idx < 36, idx })),
    };
  }

  const HASH_MAP = {
    'clean': 'clean',
    'flip': 'flip',
    'delete': 'delete',
    'insert': 'insert',
    'false-sync': 'false-sync',
    'crc-collision': 'crc-collision',
    'wrap': 'sequence',
    'sequence': 'sequence',
  };

  let currentScenario = 'clean';
  let stepLimit = Infinity;
  const chunkSelect = get('chunk-size');
  const scenarioBtns = [...document.querySelectorAll('.fault-btn[data-scenario]')];
  const stepNextBtn = get('step-next');
  const stepAllBtn = get('step-all');
  const stepResetBtn = get('step-reset');

  function syncScenarioButtons() {
    scenarioBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scenario === currentScenario)));
  }

  function renderStream() {
    const chunkSize = parseInt(chunkSelect.value, 10) || 17;
    const { note, wire } = buildScenario(currentScenario);
    const res = runStream(wire, chunkSize, stepLimit);

    get('scenario-note').textContent = note;
    get('tape-meta').textContent = stepLimit === Infinity
      ? `${res.totalFed} bytes · ${res.chunksFed} chunk${res.chunksFed === 1 ? '' : 's'} of ≤${chunkSize} B`
      : `step ${res.chunksFed}/${res.totalChunks} · fed ${res.totalFed}/${res.totalBytes} B · buffered ${res.buffered} B`;

    const done = res.chunksFed === res.totalChunks;
    const moveFocus = done && (document.activeElement === stepNextBtn || document.activeElement === stepAllBtn);
    stepNextBtn.disabled = stepAllBtn.disabled = done;
    if (moveFocus) stepResetBtn.focus({ preventScroll: true });

    const tape = get('wire-tape');
    tape.textContent = '';
    wire.forEach((item, i) => {
      const fate = res.fates[i];
      const cell = document.createElement('span');
      const chunkMark = res.chunkStarts.has(i) && i > 0 ? ' b-chunk-start' : '';
      cell.className = `byte-cell ${fate.cls}${item.fault ? ' b-fault' : ''}${chunkMark}`.trim();
      cell.title = `byte ${i}: 0x${hex(item.val)} (${fate.tag})`;
      const b = document.createElement('b');
      b.textContent = hex(item.val);
      const s = document.createElement('span');
      s.textContent = fate.tag;
      cell.append(b, s);
      tape.appendChild(cell);
    });

    const setMetric = (id, val, warnOnPos) => {
      const el = get(id);
      el.textContent = String(val);
      el.classList.toggle('warn', Boolean(warnOnPos && val > 0));
    };
    setMetric('m-decoded', res.accepted.length, false);
    setMetric('m-missing', res.missing, true);
    setMetric('m-dup', res.duplicates, true);
    setMetric('m-stale', res.stale, true);
    setMetric('m-invalid', res.invalidCandidates, true);
    setMetric('m-discard', res.discarded, true);

    const accounted = res.discarded + res.accepted.length * PACKET_SIZE + res.buffered;
    const pass = accounted === res.totalFed;
    get('byte-sum').textContent = `${res.discarded} discarded + ${res.accepted.length} × ${PACKET_SIZE} decoded + ${res.buffered} buffered = ${accounted} / ${res.totalFed} B fed`;
    get('byte-check').textContent = pass ? 'INVARIANT PASS' : 'INVARIANT FAIL';

    const log = get('trace-log');
    log.textContent = '';
    const code = document.createElement('code');
    if (res.events.length === 0) {
      const line = document.createElement('span');
      line.className = 'ev-dim';
      line.textContent = '[ready] 0 chunks fed — click "feed next chunk" or "run all".';
      code.appendChild(line);
    } else {
      res.events.forEach((ev, idx) => {
        const line = document.createElement('span');
        line.className = ev.kind === 'warn' ? 'ev-warn' : ev.kind === 'dim' ? 'ev-dim' : 'ev-ok';
        line.textContent = ev.text + (idx < res.events.length - 1 ? '\n' : '');
        code.appendChild(line);
      });
    }
    log.appendChild(code);
    log.scrollTop = log.scrollHeight;
  }

  function selectScenario(name, updateHash = false) {
    currentScenario = name;
    stepLimit = Infinity;
    syncScenarioButtons();
    renderStream();
    if (updateHash && window.history?.replaceState) {
      const frag = name === 'sequence' ? 'wrap' : name;
      const url = new URL(window.location.href);
      url.hash = frag === 'clean' ? '' : frag;
      window.history.replaceState(null, '', url.href);
    }
  }

  scenarioBtns.forEach(btn => {
    btn.addEventListener('click', () => selectScenario(btn.dataset.scenario, true));
  });
  chunkSelect.addEventListener('change', () => {
    if (stepLimit !== Infinity) stepLimit = 0;
    renderStream();
  });
  stepNextBtn.addEventListener('click', () => {
    stepLimit += 1;
    renderStream();
  });
  stepAllBtn.addEventListener('click', () => {
    stepLimit = Infinity;
    renderStream();
  });
  stepResetBtn.addEventListener('click', () => {
    stepLimit = 0;
    renderStream();
    stepNextBtn.focus({ preventScroll: true });
  });

  function applyHash() {
    const raw = window.location.hash.replace(/^#/, '').toLowerCase();
    selectScenario(Object.hasOwn(HASH_MAP, raw) ? HASH_MAP[raw] : 'clean');
  }
  window.addEventListener('hashchange', applyHash);

  // Panel 02: 48-bit single-frame CRC probe (in-place DOM updates preserve focus & animation state)
  const probeFixtures = [
    C_FIXTURES[0],
    C_FIXTURES[1],
    C_FIXTURES[2],
    C_FIXTURES[3],
    KNOWN_PACKET,
  ];
  const byteLabels = ['byte 0 · sync', 'byte 1 · seq lo', 'byte 2 · seq hi', 'byte 3 · sample lo', 'byte 4 · sample hi', 'byte 5 · wire crc'];

  const frameSelect = get('frame');
  const flipMask = [0, 0, 0, 0, 0, 0];
  const byteHexEls = [];
  const bitBtnMatrix = [];

  function initProbeMatrix() {
    const matrix = get('bit-matrix');
    matrix.textContent = '';
    for (let byteIdx = 0; byteIdx < PACKET_SIZE; byteIdx++) {
      const box = document.createElement('div');
      box.className = 'byte-box';
      const head = document.createElement('header');
      const lbl = document.createElement('span');
      lbl.textContent = byteLabels[byteIdx];
      const hexStrong = document.createElement('strong');
      head.append(lbl, hexStrong);
      byteHexEls.push(hexStrong);

      const row = document.createElement('div');
      row.className = 'bit-row';
      const rowBtns = [];

      for (let bit = 7; bit >= 0; bit--) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bit-btn';
        btn.addEventListener('click', () => {
          flipMask[byteIdx] ^= (1 << bit);
          renderProbe();
        });
        row.appendChild(btn);
        rowBtns.push({ bit, btn });
      }

      bitBtnMatrix.push(rowBtns);
      box.append(head, row);
      matrix.appendChild(box);
    }
  }

  function renderProbe() {
    const base = probeFixtures[parseInt(frameSelect.value, 10) || 0];
    const data = base.map((b, i) => b ^ flipMask[i]);
    const calc = crc8(data.slice(0, 5));
    const syncOk = data[0] === SYNC;
    const crcOk = data[5] === calc;
    const valid = syncOk && crcOk;

    const syncEl = get('sync');
    const seqEl = get('seq');
    const smpEl = get('sample');
    const wireEl = get('wire');
    syncEl.textContent = hex(data[0]);
    seqEl.textContent = `${hex(data[1])} ${hex(data[2])}`;
    smpEl.textContent = `${hex(data[3])} ${hex(data[4])}`;
    wireEl.textContent = hex(data[5]);
    syncEl.classList.toggle('changed', flipMask[0] !== 0);
    seqEl.classList.toggle('changed', (flipMask[1] | flipMask[2]) !== 0);
    smpEl.classList.toggle('changed', (flipMask[3] | flipMask[4]) !== 0);
    wireEl.classList.toggle('changed', flipMask[5] !== 0);

    let totalFlips = 0;
    data.forEach((byteVal, byteIdx) => {
      byteHexEls[byteIdx].textContent = `0x${hex(byteVal)}`;
      bitBtnMatrix[byteIdx].forEach(({ bit, btn }) => {
        const bitVal = (byteVal >> bit) & 1;
        const isFlipped = ((flipMask[byteIdx] >> bit) & 1) === 1;
        if (isFlipped) totalFlips += 1;
        btn.textContent = String(bitVal);
        btn.classList.toggle('flipped', isFlipped);
        btn.setAttribute('aria-label', `${byteLabels[byteIdx]} bit ${bit}, value ${bitVal}${isFlipped ? ', flipped' : ''}`);
        btn.setAttribute('aria-pressed', String(isFlipped));
      });
    });

    const out = get('result');
    const seqVal = data[1] | (data[2] << 8);
    const smpVal = data[3] | (data[4] << 8);
    if (valid) {
      out.value = `VALID FRAME · sent CRC ${hex(data[5])} / calculated ${hex(calc)} · decoded (seq=${seqVal}, sample=${smpVal}) · ${totalFlips} bits flipped`;
    } else if (!syncOk) {
      out.value = `SYNC MISMATCH · byte 0 is 0x${hex(data[0])} (expected 0xAA) · calc CRC ${hex(calc)} vs wire ${hex(data[5])} · ${totalFlips} bit${totalFlips === 1 ? '' : 's'} flipped`;
    } else {
      out.value = `CRC MISMATCH · wire ${hex(data[5])} / calculated ${hex(calc)} · ${totalFlips} bit${totalFlips === 1 ? '' : 's'} flipped (rejected by decode_packet)`;
    }
    out.classList.toggle('mismatch', !valid);
  }

  frameSelect.addEventListener('change', () => {
    flipMask.fill(0);
    renderProbe();
  });
  get('flip-bit0').addEventListener('click', () => {
    flipMask[3] ^= 0x01;
    renderProbe();
  });
  get('reset-bits').addEventListener('click', () => {
    flipMask.fill(0);
    renderProbe();
  });

  get('stream-controls').hidden = false;
  get('chunk-controls').hidden = false;
  get('probe-controls').hidden = false;
  initProbeMatrix();
  applyHash();
  renderProbe();
})();
