(() => {
  const clock = seconds => {
    const n = Math.floor(Number.isFinite(seconds) ? seconds : 0);
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  };
  for (const deck of document.querySelectorAll('.video-deck')) {
    const v = deck.querySelector('video');
    const ui = deck.querySelector('.deck-controls');
    const play = ui.querySelector('.video-play');
    const seek = ui.querySelector('.video-seek');
    const mute = ui.querySelector('.video-mute');
    const clean = ui.querySelector('.video-clean');
    const full = ui.querySelector('.video-full');
    const time = ui.querySelector('output');
    const note = ui.querySelector('.video-status');
    const transport = deck.closest('.cut').querySelector('.transport');
    const state = transport.querySelector('span');
    const signal = status => {
      state.textContent = status;
      state.classList.toggle('running', status === 'playing');
      deck.classList.toggle('signal', status === 'playing');
    };
    transport.hidden = false;
    v.addEventListener('playing', () => signal('playing'));
    v.addEventListener('waiting', () => { if (!v.paused) signal('buffering'); });
    v.addEventListener('pause', () => signal(v.ended ? 'ended' : 'paused'));
    v.addEventListener('ended', () => signal('ended'));
    v.addEventListener('emptied', () => signal('ready'));
    const update = () => {
      play.textContent = v.paused ? 'play' : 'pause';
      mute.textContent = v.muted ? 'unmute' : 'mute';
      seek.disabled = !Number.isFinite(v.duration) || v.duration <= 0;
      seek.max = seek.disabled ? 0 : v.duration;
      seek.value = v.currentTime;
      seek.setAttribute('aria-valuetext', clock(v.currentTime));
      time.textContent = `${clock(v.currentTime)} / ${seek.disabled ? '–:––' : clock(v.duration)}`;
    };
    for (const event of ['durationchange','timeupdate','play','pause','ended','volumechange']) v.addEventListener(event, update);
    const restore = () => {
      signal('unavailable');
      const hadFocus = ui.contains(document.activeElement);
      v.controls = true;
      ui.hidden = true;
      deck.classList.remove('enhanced');
      if (hadFocus) v.focus();
    };
    play.addEventListener('click', async () => {
      if (!v.paused) return v.pause();
      try { note.textContent = ''; await v.play(); }
      catch (err) {
        if (err && err.name === 'AbortError' && (!deck.closest('details')?.open || v.paused)) return;
        if (v.error) restore();
        else note.textContent = 'could not start playback. try again.';
      }
    });
    v.addEventListener('error', restore);
    seek.addEventListener('input', () => { v.currentTime = Number(seek.value); update(); });
    mute.addEventListener('click', () => { v.muted = !v.muted; });
    clean.addEventListener('click', () => {
      const original = deck.classList.toggle('clean');
      clean.setAttribute('aria-pressed', String(original));
    });
    if (deck.requestFullscreen && document.fullscreenEnabled) {
      full.hidden = false;
      full.addEventListener('click', async () => {
        try { if (document.fullscreenElement === deck) await document.exitFullscreen(); else await deck.requestFullscreen(); }
        catch { note.textContent = 'full screen is unavailable.'; }
      });
      document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement === deck ? 'exit full screen' : 'full screen'; });
    } else if (v.webkitEnterFullscreen) {
      full.hidden = false;
      full.addEventListener('click', () => v.webkitEnterFullscreen());
    }
    deck.closest('details').addEventListener('toggle', () => { if (!deck.closest('details').open) v.pause(); });
    v.controls = false;
    ui.hidden = false;
    deck.classList.add('enhanced');
    update();
  }
})();
