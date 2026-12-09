(() => {
  const DEPTH = 16;
  const get = id => document.getElementById(id);

  let slots = new Array(DEPTH).fill(null);
  let rdPtr = 0;
  let wrPtr = 0;
  let count = 0;
  let nextTxSeq = 0;
  let lastMonSeq = null;
  let ready = true;
  let cycle = 0;

  let accepted = 0;
  let overflows = 0;
  let seqGaps = 0;
  let crcErrors = 0;
  let framingErrors = 0;
  let lastDropFlash = false;
  const logs = [];

  function pushLog(kind, msg) {
    logs.push({ kind, text: `[cyc ${String(cycle).padStart(4, '0')}] ${msg}` });
    if (logs.length > 28) logs.shift();
  }

  function drainOne(manual) {
    if (count === 0) {
      if (manual) pushLog('dim', 'pop ignored: FIFO empty (valid = 0)');
      return false;
    }
    if (!ready && !manual) return false;
    const item = slots[rdPtr];
    slots[rdPtr] = null;
    rdPtr = (rdPtr + 1) % DEPTH;
    count -= 1;
    accepted += 1;

    if (lastMonSeq !== null) {
      const delta = (item.seq - lastMonSeq) & 0xFFFF;
      if (delta > 1 && delta < 0x8000) {
        seqGaps += delta - 1;
        pushLog('warn', `monitor commit seq=${String(item.seq).padStart(4, '0')} after ${String(lastMonSeq).padStart(4, '0')} -> seq_gap +${delta - 1} (total ${seqGaps})`);
      } else {
        pushLog('ok', `monitor commit seq=${String(item.seq).padStart(4, '0')} sample=0x${item.sample.toString(16).toUpperCase().padStart(3, '0')} · valid && ready`);
      }
    } else {
      pushLog('ok', `monitor commit seq=${String(item.seq).padStart(4, '0')} sample=0x${item.sample.toString(16).toUpperCase().padStart(3, '0')} · valid && ready`);
    }
    lastMonSeq = item.seq;
    return true;
  }

  function pushFrame(seqOverride) {
    cycle += 1;
    lastDropFlash = false;
    const seq = seqOverride !== undefined ? (seqOverride & 0xFFFF) : nextTxSeq;
    nextTxSeq = (seq + 1) & 0xFFFF;
    const sample = (seq * 3) & 0xFFF;

    if (count === DEPTH) {
      overflows += 1;
      lastDropFlash = true;
      pushLog('warn', `OVERFLOW (full=1): dropped newest seq=${String(seq).padStart(4, '0')}, preserved slots 0..15, overflow_pulse=1 (total ${overflows})`);
      return;
    }

    slots[wrPtr] = { seq, sample };
    wrPtr = (wrPtr + 1) % DEPTH;
    count += 1;
    pushLog('dim', `decoder -> FIFO push seq=${String(seq).padStart(4, '0')} (occ ${count}/${DEPTH})`);

    if (ready) {
      cycle += 1;
      drainOne(false);
    }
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
      if (lastDropFlash && count === DEPTH && i === ((wrPtr - 1 + DEPTH) % DEPTH)) cls.push('drop-flash');
      el.className = cls.join(' ');
      const b = document.createElement('b');
      b.textContent = item ? String(item.seq).padStart(4, '0') : '--';
      const s = document.createElement('span');
      s.textContent = `s${String(i).padStart(2, '0')}${count > 0 && i === rdPtr ? ' rd' : ''}`;
      el.append(b, s);
      grid.appendChild(el);
    }

    get('fifo-occ').textContent = `occupancy: ${count} / ${DEPTH} · rd_ptr=${rdPtr} wr_ptr=${wrPtr}`;
    const fullEl = get('sig-full');
    fullEl.textContent = count === DEPTH ? '1 (FULL)' : '0';
    fullEl.className = count === DEPTH ? 'warn' : '';

    const rvEl = get('sig-rv');
    rvEl.textContent = `${count > 0 ? 1 : 0} / ${ready ? 1 : 0}`;
    rvEl.className = !ready ? 'warn' : (count > 0 ? 'hi' : '');

    get('cnt-acc').textContent = String(accepted);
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
  }

  function reset() {
    slots = new Array(DEPTH).fill(null);
    rdPtr = 0; wrPtr = 0; count = 0; nextTxSeq = 0; lastMonSeq = null;
    ready = true; cycle = 0; accepted = 0; overflows = 0; seqGaps = 0;
    crcErrors = 0; framingErrors = 0; lastDropFlash = false;
    logs.length = 0;
    pushLog('dim', 'reset complete · try toggling downstream ready=0, then burst 6 frames three times to hit drop-newest overflow.');
    render();
  }

  get('btn-push1').addEventListener('click', () => { pushFrame(); render(); });
  get('btn-burst6').addEventListener('click', () => { for (let i = 0; i < 6; i++) pushFrame(); render(); });
  get('btn-drain').addEventListener('click', () => { cycle += 1; lastDropFlash = false; drainOne(true); render(); });
  get('btn-stall').addEventListener('click', () => {
    ready = !ready;
    lastDropFlash = false;
    cycle += 1;
    pushLog(ready ? 'ok' : 'warn', ready ? 'downstream ready_i = 1 (draining enabled)' : 'downstream ready_i = 0 (backpressure stalled — FIFO will accumulate)');
    render();
  });
  get('btn-crc').addEventListener('click', () => {
    cycle += 1; lastDropFlash = false; crcErrors += 1;
    pushLog('warn', `packet_decoder: CRC-8 mismatch on candidate frame -> crc_err pulse (total ${crcErrors}), not enqueued`);
    render();
  });
  get('btn-framing').addEventListener('click', () => {
    cycle += 1; lastDropFlash = false; framingErrors += 1;
    pushLog('warn', `uart_rx: stop bit sampled 0 (baud drift / line break) -> framing_err pulse (total ${framingErrors})`);
    render();
  });
  get('btn-gap').addEventListener('click', () => {
    const skipped = (nextTxSeq + 2) & 0xFFFF;
    pushLog('warn', `simulated wire loss: skipped seq ${String(nextTxSeq).padStart(4, '0')}..${String((nextTxSeq + 1) & 0xFFFF).padStart(4, '0')}`);
    pushFrame(skipped);
    render();
  });
  get('btn-reset').addEventListener('click', reset);

  get('sim-controls').hidden = false;
  reset();
})();
