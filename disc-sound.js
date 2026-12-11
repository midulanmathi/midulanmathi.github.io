(() => {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const button = document.getElementById('case-sound');
  if (!Audio || !button) return;
  let enabled = false, context, latch, playing, request = 0;

  function setSound(value) {
    enabled = value;
    ++request;
    button.setAttribute('aria-pressed', String(value));
    button.querySelector('span').textContent = value ? ': on' : ': off';
    if (!value && playing) playing.stop();
  }

  function makeLatch(ctx) {
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.ceil(.042 * rate), rate);
    const samples = buffer.getChannelData(0);
    let seed = 71, low = 0;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      low += .24 * (seed / 2147483648 - 1 - low);
      const t = i / rate;
      const tap = (t, decay) => t < 0 ? 0 : Math.min(1, t / .0008) * Math.exp(-t / decay);
      const a = tap(t, .0031), b = tap(t - .013, .0045);
      samples[i] = (.15 * low * a + .1 * low * b + .031 * a * Math.sin(t * 2 * Math.PI * 720)) * (1 - i / (samples.length - 1));
    }
    return buffer;
  }

  button.addEventListener('click', () => setSound(!enabled));
  for (const summary of document.querySelectorAll('.disc > summary')) {
    summary.addEventListener('click', async event => {
      if (!event.isTrusted || !enabled || summary.parentElement.open) return;
      const id = ++request;
      try {
        context ??= new Audio();
        if (context.state !== 'running') await context.resume();
        // The summary's default action opens the case after click dispatch.
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!enabled || id !== request || context.state !== 'running' || !summary.parentElement.open) return;
        latch ??= makeLatch(context);
        if (playing) playing.stop();
        const sound = context.createBufferSource();
        sound.buffer = latch;
        sound.connect(context.destination);
        sound.onended = () => {
          sound.disconnect();
          if (playing === sound) playing = null;
        };
        sound.start();
        playing = sound;
      } catch {
        if (id === request) setSound(false);
      }
    });
  }
  button.hidden = false;
})();
