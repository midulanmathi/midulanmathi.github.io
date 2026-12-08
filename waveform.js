(() => {
  const reveal = () => {
    const drawer = document.getElementById(location.hash.slice(1));
    if (!(drawer instanceof HTMLDetailsElement) || !drawer.classList.contains('cut')) return;
    const wasClosed = !drawer.open;
    drawer.open = true;
    if (wasClosed) drawer.scrollIntoView({block: 'start', behavior: 'instant'});
  };
  window.addEventListener('hashchange', reveal);
  reveal();
  const stamp = seconds => {
    const t = Math.max(0, Math.floor(seconds));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  const media = [...document.querySelectorAll('main audio, main video')];
  for (const player of media) {
    player.addEventListener('play', () => {
      if (player.paused) return;
      for (const other of media) if (other !== player && !other.paused) other.pause();
    });
    const drawer = player.closest('details');
    drawer?.addEventListener('toggle', () => { if (!drawer.open) player.pause(); });
    if (drawer && player.dataset.poster) {
      const showPoster = () => {
        if (!drawer.open) return;
        player.poster = player.dataset.poster;
        drawer.removeEventListener('toggle', showPoster);
      };
      drawer.addEventListener('toggle', showPoster);
      showPoster();
    }
  }
  for (const panel of document.querySelectorAll('.wave')) {
    const player = panel.nextElementSibling;
    if (!(player instanceof HTMLAudioElement)) continue;
    const seek = panel.querySelector('input');
    const controls = panel.querySelector('.seek-control');
    const readout = panel.querySelector('output');
    const plot = document.createElement('div');
    plot.className = 'deck-plot';
    const image = panel.querySelector('img');
    seek.before(plot);
    plot.append(image, seek);
    readout.setAttribute('aria-live', 'off');
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'deck-play';
    const light = document.createElement('span');
    light.className = 'deck-led';
    light.setAttribute('aria-hidden', 'true');
    controls.append(light);
    player.addEventListener('playing', () => panel.classList.add('signal'));
    for (const event of ['waiting', 'pause', 'ended', 'error', 'emptied']) {
      player.addEventListener(event, () => panel.classList.remove('signal'));
    }
    const syncPlay = () => {
      play.textContent = player.paused || player.ended ? '▶ play' : 'Ⅱ pause';
      play.setAttribute('aria-label', `${player.paused || player.ended ? 'play' : 'pause'} ${panel.querySelector('label').textContent.replace('seek / ', '')}`);
    };
    const native = () => {
      const hadFocus = controls.contains(document.activeElement);
      player.hidden = false;
      controls.before(image);
      controls.hidden = true;
      if (hadFocus) player.focus();
    };
    play.addEventListener('click', () => {
      if (player.paused || player.ended) player.play().catch(error => {
        if (error.name !== 'AbortError') native();
      });
      else player.pause();
    });
    for (const event of ['play', 'pause', 'ended']) player.addEventListener(event, syncPlay);
    controls.prepend(play);
    syncPlay();
    let pending = null, editing = false;
    const show = (t, syncThumb = true) => {
      if (syncThumb) seek.value = t;
      seek.setAttribute('aria-valuetext', stamp(t));
      readout.value = `${stamp(t)} / ${stamp(Number(seek.max))}`;
      const position = Math.max(0, Math.min(96, Math.floor(t / Number(seek.max) * 96)));
      plot.style.setProperty('--head', `${position / 96 * 100}%`);
    };
    const applySeek = () => {
      if (pending === null || !Number.isFinite(player.duration)) return;
      const target = Math.min(pending, player.duration);
      for (let i = 0; i < player.seekable.length; i++) {
        if (target >= player.seekable.start(i) && target <= player.seekable.end(i)) {
          pending = null;
          player.currentTime = target;
          return;
        }
      }
    };
    for (const event of ['progress', 'canplay', 'suspend']) player.addEventListener(event, applySeek);
    player.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(player.duration)) return;
      seek.max = player.duration;
      if (pending === null) show(player.currentTime);
      else applySeek();
    });
    player.addEventListener('timeupdate', () => {
      if (!editing && pending === null) show(player.currentTime);
    });
    seek.addEventListener('input', () => { editing = true; show(Number(seek.value), false); });
    const requestSeek = target => {
      editing = false;
      show(target);
      pending = target;
      applySeek();
      if (pending !== null && player.networkState !== HTMLMediaElement.NETWORK_LOADING) {
        if (player.readyState < 1 || player.preload !== 'auto') {
          player.preload = 'auto';
          player.load();
        }
      } else if (pending !== null) player.preload = 'auto';
    };
    seek.addEventListener('change', () => requestSeek(Number(seek.value)));
    for (const cue of panel.querySelectorAll('[data-seek]')) {
      cue.addEventListener('click', () => requestSeek(Number(cue.dataset.seek)));
    }
    player.addEventListener('error', () => { pending = null; native(); });
    show(0);
    controls.hidden = false;
    player.hidden = true;
  }
})();
