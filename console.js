(() => {
  const shell = document.getElementById('console-shell');
  const input = document.getElementById('shell-in');
  const out = document.getElementById('shell-out');
  const triggers = [
    document.getElementById('cursor-trigger'),
    document.getElementById('console-toggle'),
  ].filter(Boolean);

  if (!shell || !input || !out) return;

  function setOpen(open) {
    shell.hidden = !open;
    triggers.forEach(t => t.setAttribute('aria-expanded', String(open)));
    if (open) {
      input.focus();
      if (!out.dataset.seeded) {
        out.dataset.seeded = '1';
        renderLines([
          { kind: 'dim', text: 'local console ready — type "ls -a" to list hidden directories, or "help".' },
        ]);
      }
    } else if (document.activeElement === input) {
      input.blur();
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
    const cmd = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    input.value = '';
    if (!cmd) return;

    if (cmd === 'exit' || cmd === 'quit' || cmd === 'q') {
      setOpen(false);
      return;
    }
    if (cmd === 'clear') {
      renderLines([{ kind: 'dim', text: 'cleared. try: ls -a · cd .personal · display · help' }]);
      return;
    }
    if (cmd === 'help' || cmd === '?') {
      renderLines([
        { kind: 'ok', text: 'commands: ls  ls -a  cd .personal  neofetch  projects  inspect  fifo  resume  films  games  music  display  whoami  pwd  exit' },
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
        { kind: 'amber', text: 'hidden : /home/midulan/.personal/  &  CRT .display' },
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
            { label: 'user.txt', href: 'about.html' },
            { label: '.personal/', href: 'margins.html', cls: 'sh-amber' },
            { label: '.display', cmd: 'display', cls: 'sh-amber' },
          ],
        },
        { kind: 'dim', text: 'found hidden directory .personal/ (films, games, music, edits, interests) and CRT .display test.' },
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
      'stm32': ['protocol.html', 'opening STM32 validation notes ...'],
      'inspect': ['inspect.html', 'launching stream fault bench ...'],
      'uart': ['inspect.html', 'launching stream fault bench ...'],
      'fpga': ['analyzer.html', 'opening stage 2 FPGA analyzer ...'],
      'fifo': ['analyzer.html#fifo-sim', 'launching 16-entry drop-newest FIFO model ...'],
      'resume': ['resume.html', 'opening résumé ...'],
      'user.txt': ['about.html', 'opening user.txt ...'],
      'cat user.txt': ['about.html', 'opening user.txt ...'],
      'films': ['films.html', 'opening .personal/films/ ...'],
      'games': ['games.html', 'opening .personal/games/ ...'],
      'music': ['listening.html', 'opening .personal/music/ ...'],
      'interests': ['interests.html', 'opening .personal/interests/ ...'],
      'edits': ['media.html', 'opening .personal/audio & video/ ...'],
      'display': ['display.html', 'switching tube to CRT service patterns ...'],
      'crt': ['display.html', 'switching tube to CRT service patterns ...'],
      '.display': ['display.html', 'switching tube to CRT service patterns ...'],
    };

    if (routes[cmd]) {
      const [url, msg] = routes[cmd];
      renderLines([{ kind: 'amber', text: msg }]);
      window.setTimeout(() => { window.location.assign(url); }, 120);
      return;
    }

    renderLines([{ kind: 'amber', text: `sh: ${cmd}: command not found (try "ls -a" or "help")` }]);
  }

  triggers.forEach(btn => {
    btn.addEventListener('click', () => setOpen(shell.hidden));
  });

  document.querySelectorAll('.sh-chip').forEach(btn => {
    btn.addEventListener('click', () => run(btn.dataset.cmd));
  });

  document.getElementById('shell-form')?.addEventListener('submit', e => {
    e.preventDefault();
    run(input.value);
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
