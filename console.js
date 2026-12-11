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
      renderLines([{ kind: 'dim', text: 'cleared. try: ls -a · inspect · fifo · neofetch · help' }]);
      return;
    }
    if (cmd === 'help' || cmd === '?') {
      renderLines([
        { kind: 'ok', text: 'commands: ls  ls -a  projects  coursework  blog  stm32  inspect  fpga  fifo  resume  cat user.txt  cd .personal  neofetch  whoami  pwd  exit' },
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
        { kind: 'ok', text: 'font   : Times New Roman + IBM Plex Mono + VT323' },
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
      'uart': ['inspect.html', 'launching stream fault bench ...'],
      'fpga': ['analyzer.html', 'opening stage 2 FPGA analyzer ...'],
      'fifo': ['analyzer.html#fifo-sim', 'launching 16-entry drop-newest FIFO model ...'],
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
      window.setTimeout(() => { window.location.assign(url); }, 120);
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
