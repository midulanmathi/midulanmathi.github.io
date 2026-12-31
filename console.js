(() => {
  const shell = document.getElementById('console-shell');
  const input = document.getElementById('shell-in');
  const out = document.getElementById('shell-out');
  const triggers = [
    document.getElementById('cursor-trigger'),
    document.getElementById('console-toggle'),
  ].filter(Boolean);

  if (!shell || !input || !out) return;

  let lastOpener = null;
  const history = [];
  let histPos = 0;

  function setOpen(open, opener = null) {
    shell.hidden = !open;
    triggers.forEach(t => t.setAttribute('aria-expanded', String(open)));
    if (open) {
      lastOpener ??= opener || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      input.focus();
      if (!out.dataset.seeded) {
        out.dataset.seeded = '1';
        renderLines([
          { kind: 'dim', text: 'local console ready — type "ls -a" to list hidden directories, or "help".' },
        ]);
      }
    } else {
      const returnTarget = lastOpener;
      lastOpener = null;
      if (returnTarget && returnTarget.isConnected) {
        returnTarget.focus();
      } else if (document.activeElement === input) {
        input.blur();
      }
    }
  }

  function renderLines(items) {
    out.textContent = '';
    items.forEach((item, i) => {
      if (item.links) {
        const row = document.createElement('span');
        row.className = 'sh-links';
        item.links.forEach(lk => {
          if (lk.href) {
            const a = document.createElement('a');
            a.href = lk.href;
            a.textContent = lk.label;
            if (lk.cls) a.className = lk.cls;
            row.appendChild(a);
          } else if (lk.cmd) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `sh-link-btn ${lk.cls || ''}`.trim();
            b.textContent = lk.label;
            b.addEventListener('click', () => run(lk.cmd));
            row.appendChild(b);
          }
        });
        out.appendChild(row);
      } else {
        const s = document.createElement('span');
        s.className = item.kind ? `sh-${item.kind}` : '';
        s.textContent = item.text;
        out.appendChild(s);
      }
      if (i < items.length - 1) out.appendChild(document.createTextNode('\n'));
    });
  }

  function run(raw) {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    input.value = '';
    if (!trimmed) return;

    if (history[history.length - 1] !== trimmed) history.push(trimmed);
    histPos = history.length;

    const cmd = trimmed.toLowerCase().replace(/\s+/g, ' ').replace(/\/+$/, '');

    if (cmd === 'exit' || cmd === 'quit' || cmd === 'q') {
      setOpen(false);
      return;
    }
    if (cmd === 'clear') {
      renderLines([{ kind: 'dim', text: 'cleared. try: ls -a · crc AA 00 00 00 00 · mode minimal · wave chladni · help' }]);
      return;
    }
    if (cmd === 'help' || cmd === '?') {
      renderLines([
        { kind: 'ok', text: 'nav : ls  ls -a  projects  coursework  stm32  fpga  resume  cat user.txt  cd .personal' },
        { kind: 'ok', text: 'lab : inspect collision  fifo overflow  carry 71  trace reverse  crc <hex bytes>' },
        { kind: 'dim', text: 'crt : mode minimal | visual  ·  wave chladni | two-source | hold | reset  ·  neofetch  exit' },
      ]);
      return;
    }
    if (cmd.startsWith('crc ')) {
      const tokens = cmd.slice(4).trim().split(/[\s,]+/).filter(Boolean);
      if (!tokens.length || tokens.some(t => !/^(?:0x)?[0-9a-f]{1,2}$/i.test(t))) {
        renderLines([{ kind: 'amber', text: 'usage: crc <hex bytes>  (e.g. crc AA 00 00 00 00 -> 0x2E)' }]);
        return;
      }
      const bytes = tokens.map(t => parseInt(t, 16) & 0xFF);
      let r = 0;
      for (const b of bytes) {
        r ^= b;
        for (let i = 0; i < 8; i++) r = (r & 0x80) ? (((r << 1) ^ 0x07) & 0xFF) : ((r << 1) & 0xFF);
      }
      const hexBytes = bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
      const hexOut = r.toString(16).toUpperCase().padStart(2, '0');
      renderLines([{ kind: 'ok', text: `CRC-8/SMBUS (0x07) [${hexBytes}] -> 0x${hexOut}` }]);
      return;
    }
    if (cmd === 'mode direct' || cmd === 'mode plain' || cmd === 'mode minimal' || cmd === 'direct' || cmd === 'minimal') {
      window.siteMode?.set('direct');
      renderLines([{ kind: 'ok', text: 'display style -> minimal (high-contrast, zero atmosphere)' }]);
      return;
    }
    if (cmd === 'mode crt' || cmd === 'mode visual' || cmd === 'crt' || cmd === 'visual') {
      window.siteMode?.set('crt');
      renderLines([{ kind: 'ok', text: 'display style -> visual (CRT phosphor + specimen)' }]);
      return;
    }
    if (cmd === 'wave chladni' || cmd === 'chladni') {
      window.waveInstrument?.setMode('chladni');
      renderLines([{ kind: 'ok', text: 'fig. 01 -> chladni standing-wave eigenmodes' }]);
      return;
    }
    if (cmd === 'wave two-source' || cmd === 'wave interference') {
      window.waveInstrument?.setMode('two-source');
      renderLines([{ kind: 'ok', text: 'fig. 01 -> two-source circular interference' }]);
      return;
    }
    if (cmd === 'wave hold' || cmd === 'hold') {
      const held = window.waveInstrument?.toggleHold();
      renderLines([{ kind: held ? 'amber' : 'ok', text: held ? 'fig. 01 -> HOLD latched' : 'fig. 01 -> running' }]);
      return;
    }
    if (cmd === 'wave reset') {
      window.waveInstrument?.reset();
      renderLines([{ kind: 'ok', text: 'fig. 01 -> reset to default parameters' }]);
      return;
    }
    if (cmd === 'jelly' || cmd === 'aurelia') {
      renderLines([
        { kind: 'ok', text: 'aurelia aurita (moon jelly) — no brain, no heart, no skeleton. just eight pacemakers' },
        { kind: 'dim', text: 'along the bell margin firing electrical waves across a decentralized nerve net to swim — a biological control circuit that happens to be one of the quietest, most graceful things in nature.' },
      ]);
      return;
    }
    if (cmd === 'whoami') {
      renderLines([
        { kind: 'ok', text: 'midulan mathinathan · electrical engineering (B.Eng.BME), level III @ mcmaster · embedded / FPGA / validation' },
      ]);
      return;
    }
    if (cmd === 'pwd') {
      renderLines([{ kind: 'ok', text: '/home/midulan' }]);
      return;
    }
    if (cmd === 'neofetch' || cmd === 'uname' || cmd === 'sysinfo') {
      renderLines([
        { kind: 'ok', text: 'host   : midulanmathi.github.io (static html · zero frameworks)' },
        { kind: 'ok', text: 'hw     : STM32F446RE (stage 1) · MAX 10 10M50 (stage 2)' },
        { kind: 'ok', text: 'font   : IBM Plex Sans + IBM Plex Mono' },
        { kind: 'amber', text: 'hidden : /home/midulan/.personal/' },
      ]);
      return;
    }
    if (cmd === 'ls') {
      renderLines([
        {
          links: [
            { label: 'projects/', href: 'files.html' },
            { label: 'coursework/', href: 'archive.html' },
            { label: 'resume.pdf', href: 'resume.html' },
            { label: 'blog/', href: 'blog.html' },
            { label: 'user.txt', href: 'about.html' },
          ],
        },
        { kind: 'dim', text: 'hint: dotfiles hidden — run "ls -a"' },
      ]);
      return;
    }
    if (cmd === 'ls -a' || cmd === 'ls -la' || cmd === 'ls -al' || cmd === 'll') {
      renderLines([
        {
          links: [
            { label: 'projects/', href: 'files.html' },
            { label: 'coursework/', href: 'archive.html' },
            { label: 'resume.pdf', href: 'resume.html' },
            { label: 'blog/', href: 'blog.html' },
            { label: 'user.txt', href: 'about.html' },
            { label: '.personal/', href: 'margins.html', cls: 'sh-amber' },
          ],
        },
        { kind: 'dim', text: 'found hidden directory .personal/ (films, games, music, edits, interests).' },
      ]);
      return;
    }

    const routes = {
      'cd .personal': ['margins.html', 'entering /home/midulan/.personal/ ...'],
      '.personal': ['margins.html', 'entering /home/midulan/.personal/ ...'],
      'personal': ['margins.html', 'entering /home/midulan/.personal/ ...'],
      'cd personal': ['margins.html', 'entering /home/midulan/.personal/ ...'],
      'projects': ['files.html', 'opening projects/ ...'],
      'cd projects': ['files.html', 'opening projects/ ...'],
      'coursework': ['archive.html', 'opening coursework/ ...'],
      'cd coursework': ['archive.html', 'opening coursework/ ...'],
      'blog': ['blog.html', 'opening blog/ ...'],
      'cd blog': ['blog.html', 'opening blog/ ...'],
      'stm32': ['protocol.html', 'opening STM32 validation notes ...'],
      'inspect': ['inspect.html', 'launching stream fault bench ...'],
      'inspect collision': ['inspect.html#crc-collision', 'loading AA D2 CRC-8 collision counterexample ...'],
      'collision': ['inspect.html#crc-collision', 'loading AA D2 CRC-8 collision counterexample ...'],
      'uart': ['inspect.html', 'launching stream fault bench ...'],
      'fpga': ['analyzer.html', 'opening stage 2 FPGA analyzer ...'],
      'fifo': ['analyzer.html#fifo-sim', 'launching 16-entry drop-newest FIFO model ...'],
      'fifo overflow': ['analyzer.html#fifo-edge', 'opening FIFO clock-edge overflow exhibit ...'],
      'carry 71': ['fpga.html#carry-71', 'opening cycle-71 decade-carry stepper ...'],
      'trace reverse': ['trace.html#scope-compare', 'opening Faraday polarity & asymmetry plot ...'],
      'resume': ['resume.html', 'opening résumé ...'],
      'resume.pdf': ['resume.html', 'opening résumé ...'],
      'user.txt': ['about.html', 'opening user.txt ...'],
      'cat user.txt': ['about.html', 'opening user.txt ...'],
      'films': ['films.html', 'opening .personal/films/ ...'],
      'games': ['games.html', 'opening .personal/games/ ...'],
      'music': ['listening.html', 'opening .personal/music/ ...'],
      'interests': ['interests.html', 'opening .personal/interests/ ...'],
      'edits': ['media.html', 'opening .personal/audio & video/ ...'],
    };

    if (Object.hasOwn(routes, cmd)) {
      const [url, msg] = routes[cmd];
      renderLines([{ kind: 'amber', text: msg }]);
      window.location.assign(url);
      return;
    }

    renderLines([{ kind: 'amber', text: `sh: ${cmd}: command not found (try "ls -a" or "help")` }]);
  }

  triggers.forEach(btn => {
    btn.addEventListener('click', () => setOpen(shell.hidden, btn));
  });

  document.querySelectorAll('.sh-chip[data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => run(btn.dataset.cmd));
  });

  document.getElementById('shell-form')?.addEventListener('submit', e => {
    e.preventDefault();
    run(input.value);
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      histPos = Math.max(0, histPos - 1);
      input.value = history[histPos] || '';
    } else if (e.key === 'ArrowDown' && history.length > 0) {
      e.preventDefault();
      histPos = Math.min(history.length, histPos + 1);
      input.value = histPos < history.length ? history[histPos] : '';
    }
  });

  document.getElementById('shell-close')?.addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    if (e.key === 'Escape' && !shell.hidden) {
      setOpen(false);
      return;
    }
    if ((e.key === '/' || e.key === '`') && tag !== 'INPUT' && tag !== 'TEXTAREA' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setOpen(true);
    }
  });
})();
