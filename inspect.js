(() => {
  const frames = ['AA000000002E','AA0100030007','AA020006007C','AA03000900A9'];
  const get = id => document.getElementById(id);
  const hex = b => b.toString(16).toUpperCase().padStart(2, '0');
  function crc(bytes) {
    let r = 0;
    for (const byte of bytes) {
      r ^= byte;
      for (let i = 0; i < 8; i++) r = ((r << 1) ^ (r & 128 ? 7 : 0)) & 255;
    }
    return r;
  }
  const frame = get('frame'), flip = get('flip');
  function draw() {
    const data = frames[frame.value].match(/../g).map(x => parseInt(x, 16));
    if (flip.checked) data[3] ^= 1;
    const [a,b,c,d,e,f] = data.map(hex);
    const calculated = hex(crc(data.slice(0,5)));
    const result = get('result');
    get('sync').textContent = a;
    get('seq').textContent = `${b} ${c}`;
    get('sample').textContent = `${d} ${e}`;
    get('wire').textContent = f;
    const bits = data[3].toString(2).padStart(8, '0');
    get('upper-bits').textContent = bits.slice(0, 7);
    get('low-bit').textContent = bits.slice(7);
    get('sample-bits').classList.toggle('bit-flipped', flip.checked);
    result.value = `CRC ${f === calculated ? 'match' : 'mismatch'} · sent ${f} / calculated ${calculated}`;
    result.classList.toggle('mismatch', f !== calculated);
  }
  frame.addEventListener('change', draw);
  flip.addEventListener('change', draw);
  draw();
  document.querySelector('.dumpcontrols').hidden = false;
})();
