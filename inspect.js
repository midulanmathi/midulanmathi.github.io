(() => {
  const SYNC = 0xAA;
  const PACKET_SIZE = 6;
  const hex = b => (b & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  const get = id => document.getElementById(id);

  // Exact port of host/protocol.py and Core/Src/protocol.c (CRC-8/SMBUS, poly 0x07)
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

  // Exact port of host/stream.py StreamParser + SequenceTracker with wire provenance
  function runStream(wireItems, chunkSize) {
    const buffer = [];
    let discarded = 0;
    let invalidCandidates = 0;
    const accepted = [];
    const events = [];
    const fates = wireItems.map(() => ({ cls: 'b-discard', tag: 'drop' }));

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

    let chunksFed = 0;
    for (let offset = 0; offset < wireItems.length; offset += chunkSize) {
      chunksFed += 1;
      const slice = wireItems.slice(offset, offset + chunkSize);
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
    }

    for (const rem of buffer) {
      fates[rem.idx] = { cls: 'b-discard', tag: 'buf' };
    }

    return {
      accepted,
      missing,
      duplicates,
      stale,
      invalidCandidates,
      discarded,
      buffered: buffer.length,
      totalFed: wireItems.length,
      chunksFed,
      fates,
      events,
    };
  }

  function buildScenario(name) {
    const baseFrames = Array.from({ length: 6 }, (_, i) => encodePacket(i, i * 3));
    if (name === 'clean') {
      const bytes = baseFrames.flat().map((val, idx) => ({ val, fault: false, idx }));
      return {
        note: 'six deterministic C-encoder frames (seq 0..5, sample = seq × 3). every byte resolves cleanly regardless of chunk split.',
        wire: bytes,
      };
    }
    if (name === 'flip') {
      const mod = baseFrames.map(f => f.slice());
      mod[2][3] ^= 0x01; // mirrors test_fault_recovery["flip"]
      const flat = mod.flat();
      return {
        note: 'bit 0 flipped in frame 2 sample byte (offset 15). CRC-8 fails, parser drops 1 byte at a time across the damaged frame, resyncs on frame 3, and reports missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 15, idx })),
      };
    }
    if (name === 'delete') {
      const mod = baseFrames.map(f => f.slice());
      mod[2].splice(3, 1); // mirrors test_fault_recovery["delete"]
      const flat = mod.flat();
      return {
        note: 'one byte deleted from frame 2 (offset 15). the remaining stream shifts by 1 byte; CRC rejects the malformed 6-byte window, parser slides byte-by-byte until frame 3 0xAA, and reports missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 14 || idx === 15, idx })),
      };
    }
    if (name === 'insert') {
      const mod = baseFrames.map(f => f.slice());
      mod[2].splice(3, 0, 0x99); // mirrors test_fault_recovery["insert"]
      const flat = mod.flat();
      return {
        note: 'spurious byte 0x99 inserted inside frame 2 (offset 15). CRC fails, damaged bytes are discarded, and resync locks onto frame 3 with missing = 1.',
        wire: flat.map((val, idx) => ({ val, fault: idx === 15, idx })),
      };
    }
    if (name === 'false-sync') {
      // Prepends noise including duplicated 0xAA bytes + stray 0xAA mid-stream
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
        note: 'noise containing false 0xAA headers (11 AA AA 99 before frame 0, plus stray AA before frame 3). because CRC failure drops only 1 byte instead of 6, zero real frames are swallowed (decoded = 6, missing = 0).',
        wire: pieces.map((x, idx) => ({ ...x, idx })),
      };
    }
    // Exact test_sequence_tracking vector: [65534, 65535, 0, 2, 2, 1, 3]
    const seqs = [65534, 65535, 0, 2, 2, 1, 3];
    const frames = seqs.map((s, i) => encodePacket(s, (i + 1) * 100));
    const flat = frames.flat();
    return {
      note: 'exact tests/test_protocol.py sequence vector: [65534, 65535, 0, 2, 2, 1, 3]. proves 65535 → 0 rollover succeeds while separating gap at 1 (missing = 1), duplicate 2 (duplicates = 1), and late 1 (stale = 1).',
      wire: flat.map((val, idx) => ({ val, fault: idx >= 18 && idx < 36, idx })),
    };
  }

  let currentScenario = 'clean';
  const chunkSelect = get('chunk-size');
  const scenarioBtns = [...document.querySelectorAll('.fault-btn[data-scenario]')];

  function renderStream() {
    const chunkSize = parseInt(chunkSelect.value, 10) || 17;
    const { note, wire } = buildScenario(currentScenario);
    const res = runStream(wire, chunkSize);

    get('scenario-note').textContent = note;
    get('tape-meta').textContent = `${res.totalFed} bytes · ${res.chunksFed} chunk${res.chunksFed === 1 ? '' : 's'} of ≤${chunkSize} B`;

    const tape = get('wire-tape');
    tape.textContent = '';
    wire.forEach((item, i) => {
      const fate = res.fates[i];
      const cell = document.createElement('span');
      cell.className = `byte-cell ${fate.cls}${item.fault ? ' b-fault' : ''}`.trim();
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
    const inv = get('invariant');
    inv.innerHTML = `<span>byte conservation: discarded (${res.discarded}) + decoded×6 (${res.accepted.length * PACKET_SIZE}) + buffered (${res.buffered}) = ${accounted} / ${res.totalFed} fed</span><strong>${pass ? 'INVARIANT PASS' : 'INVARIANT FAIL'}</strong>`;

    const log = get('trace-log');
    log.textContent = '';
    const code = document.createElement('code');
    res.events.forEach((ev, idx) => {
      const line = document.createElement('span');
      line.className = ev.kind === 'warn' ? 'ev-warn' : ev.kind === 'dim' ? 'ev-dim' : 'ev-ok';
      line.textContent = ev.text + (idx < res.events.length - 1 ? '\n' : '');
      code.appendChild(line);
    });
    log.appendChild(code);
  }

  scenarioBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      currentScenario = btn.dataset.scenario;
      scenarioBtns.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      renderStream();
    });
  });
  chunkSelect.addEventListener('change', renderStream);

  // Panel 02: 48-bit single-frame CRC probe
  const fixtures = [
    encodePacket(0, 0),       // AA 00 00 00 00 2E
    encodePacket(1, 3),       // AA 01 00 03 00 07
    encodePacket(2, 6),       // AA 02 00 06 00 7C
    encodePacket(3, 9),       // AA 03 00 09 00 A9
    encodePacket(5000, 50000) // AA 88 13 50 C3 FB (test_known_packet)
  ];
  const byteLabels = ['byte 0 · sync', 'byte 1 · seq lo', 'byte 2 · seq hi', 'byte 3 · sample lo', 'byte 4 · sample hi', 'byte 5 · wire crc'];

  const frameSelect = get('frame');
  const flipMask = [0, 0, 0, 0, 0, 0];

  function renderProbe() {
    const base = fixtures[parseInt(frameSelect.value, 10) || 0];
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

    const matrix = get('bit-matrix');
    matrix.textContent = '';
    let totalFlips = 0;

    data.forEach((byteVal, byteIdx) => {
      const box = document.createElement('div');
      box.className = 'byte-box';
      const head = document.createElement('header');
      head.innerHTML = `<span>${byteLabels[byteIdx]}</span><strong>0x${hex(byteVal)}</strong>`;
      const row = document.createElement('div');
      row.className = 'bit-row';

      for (let bit = 7; bit >= 0; bit--) {
        const bitVal = (byteVal >> bit) & 1;
        const isFlipped = ((flipMask[byteIdx] >> bit) & 1) === 1;
        if (isFlipped) totalFlips += 1;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `bit-btn${isFlipped ? ' flipped' : ''}`;
        btn.textContent = String(bitVal);
        btn.setAttribute('aria-label', `${byteLabels[byteIdx]} bit ${bit}, value ${bitVal}${isFlipped ? ', flipped' : ''}`);
        btn.setAttribute('aria-pressed', String(isFlipped));
        btn.addEventListener('click', () => {
          flipMask[byteIdx] ^= (1 << bit);
          renderProbe();
        });
        row.appendChild(btn);
      }

      box.append(head, row);
      matrix.appendChild(box);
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
    flipMask[3] ^= 1;
    renderProbe();
  });
  get('reset-bits').addEventListener('click', () => {
    flipMask.fill(0);
    renderProbe();
  });

  // Reveal progressive controls & render initial state
  get('stream-controls').hidden = false;
  get('chunk-controls').hidden = false;
  get('probe-controls').hidden = false;
  renderStream();
  renderProbe();
})();
