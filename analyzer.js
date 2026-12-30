(() => {
  const DEPTH = 16;
  const get = id => document.getElementById(id);

  let slots = new Array(DEPTH).fill(null);
  let rdPtr = 0;
  let wrPtr = 0;
  let count = 0;
  let enqueued = 0;
  let committed = 0;
  let nextTxSeq = 0;
  let lastMonSeq = null;
  let ready = true;
  let cycle = 0;

  let overflows = 0;
  let seqGaps = 0;
  let crcErrors = 0;
  let framingErrors = 0;
  let lastDroppedSeq = null;
  let lastEvent = 'init'; // 'init' | 'push' | 'commit' | 'overflow' | 'crc' | 'framing'
  const logs = [];

  function syncDiagram() {
    const active = {
      'svg-blk-rx': lastEvent === 'framing' || lastEvent === 'push',
      'svg-blk-dec': lastEvent === 'crc' || lastEvent === 'push',
      'svg-blk-fifo': count > 0 || lastEvent === 'overflow' || lastEvent === 'push',
      'svg-blk-mon': lastEvent === 'commit' || lastEvent === 'overflow' || lastEvent === 'crc' || lastEvent === 'framing',
    };
    const isFault = lastEvent === 'overflow' || lastEvent === 'crc' || lastEvent === 'framing';
    Object.entries(active).forEach(([id, on]) => {
      const el = get(id);
      if (!el) return;
      el.classList.toggle('is-lit', Boolean(on && !isFault));
      el.classList.toggle('is-fault', Boolean(on && isFault));
    });
    const wire = get('svg-wire-err');
    if (wire) wire.classList.toggle('is-fault', isFault);
  }

  function pushLog(kind, msg) {
    logs.push({ kind, text: `[cyc ${String(cycle).padStart(4, '0')}] ${msg}` });
    if (logs.length > 40) logs.shift();
  }

  // Single synchronous clock-cycle evaluation against pre-edge state.
  // Strict drop-on-full policy: if prevCount === DEPTH and incoming arrives while
  // ready === 1, the consumer drains rdPtr and the incoming packet is still dropped
  // (occupancy transitions 16 -> 15).
  function step(incoming, pulseReady = false) {
    cycle += 1;
    lastDroppedSeq = null;
    const prevCount = count;
    const effReady = ready || pulseReady;
    const pop = prevCount > 0 && effReady;
    const push = incoming !== null && prevCount < DEPTH;
    const drop = incoming !== null && prevCount === DEPTH;

    if (pop) {
      const item = slots[rdPtr];
      slots[rdPtr] = null;
      rdPtr = (rdPtr + 1) % DEPTH;
      count -= 1;
      committed += 1;

      const handshake = pulseReady && !ready ? 'ready_pulse=1' : 'valid && ready';
      if (lastMonSeq !== null) {
        const delta = (item.seq - lastMonSeq) & 0xFFFF;
        if (delta > 1 && delta < 0x8000) {
          seqGaps += delta - 1;
          pushLog('warn', `monitor commit seq=${String(item.seq).padStart(4, '0')} after ${String(lastMonSeq).padStart(4, '0')} -> seq_gap +${delta - 1} (total ${seqGaps}) · ${handshake}`);
        } else {
          pushLog('ok', `monitor commit seq=${String(item.seq).padStart(4, '0')} sample=0x${item.sample.toString(16).toUpperCase().padStart(3, '0')} · ${handshake}`);
        }
      } else {
        pushLog('ok', `monitor commit seq=${String(item.seq).padStart(4, '0')} sample=0x${item.sample.toString(16).toUpperCase().padStart(3, '0')} · ${handshake}`);
      }
      lastMonSeq = item.seq;
      lastEvent = 'commit';
    } else if (pulseReady && prevCount === 0) {
      pushLog('dim', 'ready pulse ignored: FIFO empty (valid = 0)');
    }

    if (push) {
      slots[wrPtr] = incoming;
      wrPtr = (wrPtr + 1) % DEPTH;
      count += 1;
      enqueued += 1;
      if (!pop) lastEvent = 'push';
      pushLog('dim', `decoder -> FIFO push seq=${String(incoming.seq).padStart(4, '0')} (occ ${count}/${DEPTH})`);
    } else if (drop) {
      overflows += 1;
      lastDroppedSeq = incoming.seq;
      lastEvent = 'overflow';
      pushLog('warn', `OVERFLOW (prev full=1): dropped incoming seq=${String(incoming.seq).padStart(4, '0')}, no overwrite, overflow_o=1 (total ${overflows})`);
    }

    console.assert(count >= 0 && count <= DEPTH, 'FIFO count out of range', { count, DEPTH });
    console.assert(enqueued - committed === count, 'FIFO accounting invariant violated', { enqueued, committed, count });
  }

  function makeFrame() {
    const seq = nextTxSeq;
    nextTxSeq = (seq + 1) & 0xFFFF;
    return { seq, sample: (seq * 3) & 0xFFF };
  }

  function pushFrames(amount = 1) {
    const wasEmpty = count === 0;
    for (let i = 0; i < amount; i++) step(makeFrame());
    // One arrival per edge. Show the final commit after an unimpeded burst.
    if (ready && wasEmpty) step(null);
  }

  // Set the input for the next edge without clocking the FIFO.
  function setReady(value) {
    ready = value;
    pushLog(ready ? 'ok' : 'warn', `next edge: ready_i = ${ready ? '1 (open)' : '0 (stalled)'}`);
  }

  function runOverflowPreset() {
    reset(true);
    setReady(false);
    pushFrames(18);
    setReady(true);
    while (count > 0) {
      step(null, false);
    }
    pushLog('dim', 'preset: sending next wire frame seq=0018 after drain');
    pushFrames();
    render();
  }

  function render() {
    const grid = get('fifo-grid');
    grid.textContent = '';
    for (let i = 0; i < DEPTH; i++) {
      const el = document.createElement('div');
      const item = slots[i];
      const cls = ['fifo-slot'];
      if (item) cls.push('occ');
      if (count > 0 && i === rdPtr) cls.push('head');
      if (count > 0 && i === ((wrPtr - 1 + DEPTH) % DEPTH)) cls.push('tail');
      el.className = cls.join(' ');
      const b = document.createElement('b');
      b.textContent = item ? String(item.seq).padStart(4, '0') : '--';
      const s = document.createElement('span');
      s.textContent = `s${String(i).padStart(2, '0')}${count > 0 && i === rdPtr ? ' rd' : ''}`;
      el.append(b, s);
      grid.appendChild(el);
    }

    const occEl = get('fifo-occ');
    occEl.textContent = `occupancy: ${count} / ${DEPTH} · rd_ptr=${rdPtr} wr_ptr=${wrPtr}`;
    const dropNote = get('fifo-drop-note');
    if (dropNote) {
      dropNote.textContent = lastDroppedSeq !== null
        ? `last rejected incoming: seq ${String(lastDroppedSeq).padStart(4, '0')} (no overwrite)`
        : '';
    }

    const fullEl = get('sig-full');
    fullEl.textContent = count === DEPTH ? '1 (FULL)' : '0';
    fullEl.className = count === DEPTH ? 'warn' : '';

    const rvEl = get('sig-rv');
    rvEl.textContent = `${count > 0 ? 1 : 0} / ${ready ? 1 : 0}`;
    rvEl.className = !ready ? 'warn' : (count > 0 ? 'hi' : '');

    get('cnt-acc').textContent = String(committed);
    const ovfEl = get('cnt-ovf');
    ovfEl.textContent = String(overflows);
    ovfEl.className = overflows > 0 ? 'warn' : '';

    const gapEl = get('cnt-gap');
    gapEl.textContent = String(seqGaps);
    gapEl.className = seqGaps > 0 ? 'warn' : '';

    const errEl = get('cnt-err');
    errEl.textContent = `${crcErrors} / ${framingErrors}`;
    errEl.className = (crcErrors + framingErrors) > 0 ? 'warn' : '';

    const stallBtn = get('btn-stall');
    stallBtn.setAttribute('aria-pressed', String(!ready));
    stallBtn.textContent = ready ? 'downstream ready: 1 (open)' : 'downstream ready: 0 (STALLED)';

    const gapBtn = get('btn-gap');
    const noBaseline = lastMonSeq === null;
    gapBtn.disabled = noBaseline;
    gapBtn.title = noBaseline
      ? 'push and commit at least 1 frame first to establish a sequence baseline'
      : 'skip 2 sequence numbers on the next pushed frame';

    const logEl = get('sim-log');
    logEl.textContent = '';
    const code = document.createElement('code');
    logs.forEach((ev, idx) => {
      const span = document.createElement('span');
      span.className = ev.kind === 'warn' ? 'ev-warn' : ev.kind === 'dim' ? 'ev-dim' : 'ev-ok';
      span.textContent = ev.text + (idx < logs.length - 1 ? '\n' : '');
      code.appendChild(span);
    });
    logEl.appendChild(code);
    logEl.scrollTop = logEl.scrollHeight;
    get('sim-status').textContent = logs[logs.length - 1].text;
    syncDiagram();
  }

  function reset(silent = false) {
    slots = new Array(DEPTH).fill(null);
    rdPtr = 0; wrPtr = 0; count = 0; enqueued = 0; committed = 0;
    nextTxSeq = 0; lastMonSeq = null;
    ready = true; cycle = 0; overflows = 0; seqGaps = 0;
    crcErrors = 0; framingErrors = 0; lastDroppedSeq = null;
    lastEvent = 'init';
    logs.length = 0;
    if (!silent) {
      pushLog('dim', 'reset complete · try "overflow test" or stall downstream ready=0 and burst past depth 16.');
      render();
    }
  }

  get('btn-push1').addEventListener('click', () => { pushFrames(); render(); });
  get('btn-burst6').addEventListener('click', () => { pushFrames(6); render(); });
  get('btn-drain').addEventListener('click', () => { step(null, true); render(); });
  get('btn-stall').addEventListener('click', () => {
    setReady(!ready);
    render();
  });
  get('btn-crc').addEventListener('click', () => {
    const lostSeq = makeFrame().seq;
    step(null);
    crcErrors += 1;
    lastEvent = 'crc';
    pushLog('warn', `packet_decoder: CRC-8 mismatch on transmitted seq=${String(lostSeq).padStart(4, '0')} -> crc_err=1 (total ${crcErrors}), frame not enqueued`);
    render();
  });
  get('btn-framing').addEventListener('click', () => {
    step(null);
    framingErrors += 1;
    lastEvent = 'framing';
    pushLog('warn', `uart_rx: stop bit sampled 0 (baud drift / line break) -> framing_err=1 (total ${framingErrors})`);
    render();
  });
  get('btn-gap').addEventListener('click', () => {
    if (lastMonSeq === null) return;
    pushLog('warn', `simulated wire loss: skipped seq ${String(nextTxSeq).padStart(4, '0')}..${String((nextTxSeq + 1) & 0xFFFF).padStart(4, '0')}`);
    nextTxSeq = (nextTxSeq + 2) & 0xFFFF;
    pushFrames();
    render();
  });
  get('btn-preset')?.addEventListener('click', runOverflowPreset);
  get('btn-reset').addEventListener('click', () => reset(false));

  get('sim-controls').hidden = false;
  reset(false);

  // Fig. 00 single-clock-edge drop-on-full exhibit (#fifo-edge)
  const feStepBtn = get('fe-step');
  const feCursor = get('fe-cursor');
  const feControls = get('fe-controls');
  if (feStepBtn && feCursor) {
    let clocked = false;
    function renderEdge() {
      feCursor.setAttribute('x1', clocked ? '354' : '242');
      feCursor.setAttribute('x2', clocked ? '354' : '242');
      feStepBtn.textContent = clocked ? 'reset to pre-edge ↺' : 'advance one clock →';
      feStepBtn.setAttribute('aria-pressed', String(clocked));
      const lbl = get('fe-edge-label');
      const occ = get('fe-occ');
      const head = get('fe-head');
      const inc = get('fe-in');
      const ovf = get('fe-ovf');
      const note = get('fe-note');
      if (lbl) lbl.textContent = clocked
        ? 'state: post-edge (t = n + 0) · head committed, incoming rejected'
        : 'state: pre-edge (t = n − 0) · FIFO full, ready asserted';
      if (occ) {
        occ.textContent = clocked ? '15 / 16 (not full)' : '16 / 16 (full)';
        occ.classList.toggle('hi', clocked);
        occ.classList.toggle('warn', !clocked);
      }
      if (head) {
        head.textContent = clocked ? 'committed (pop=1)' : 'queued (valid=1)';
        head.classList.toggle('hi', clocked);
      }
      if (inc) {
        inc.textContent = clocked ? 'dropped (push=0)' : 'pending on input';
        inc.classList.toggle('warn', clocked);
      }
      if (ovf) {
        ovf.textContent = clocked ? '1 (1-cycle strobe)' : '0 (idle)';
        ovf.classList.toggle('warn', clocked);
      }
      if (note) {
        note.textContent = clocked
          ? 'post-edge result: head seq 0000 drained over valid && ready while incoming seq 0016 was rejected because prevCount was 16 before the edge. occupancy drops 16 -> 15 and overflow_o pulses high for one clock so the monitor can distinguish this drop from upstream wire loss.'
          : 'strict drop-on-full evaluates against pre-edge occupancy: when prevCount == 16 and ready_i == 1, advancing one clock commits seq 0000, rejects seq 0016 without overwriting any slot, drops occupancy to 15/16, and strobes overflow_o = 1 for one cycle.';
      }
    }
    feStepBtn.addEventListener('click', () => {
      clocked = !clocked;
      renderEdge();
    });
    if (feControls) feControls.hidden = false;
    renderEdge();
  }
})();
