// Run from any directory with node tools/test_logic.mjs. No browser or build required.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');

// Only the DOM operations used by these scripts. Use the page's real IDs and
// button attributes so a renamed control can't silently become a new stub.
function load(page, script = page, hash = '') {
  const html = read(page + '.html');
  const ids = new Map(), buttons = [], visits = [], checks = [];
  class Element {
    children = [];
    dataset = {};
    attributes = {};
    listeners = {};
    isConnected = true;
    classList = {
      toggle: (name, force) => {
        const classes = new Set((this.className || '').split(' ').filter(Boolean));
        if (force) classes.add(name);
        else classes.delete(name);
        this.className = [...classes].join(' ');
      },
    };
    constructor(tag) { this.tagName = tag.toUpperCase(); }
    set textContent(text) { this.children = text === '' ? [] : [String(text)]; }
    get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.append(node); }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    emit(type, props = {}) {
      for (const fn of this.listeners[type] || []) fn({ preventDefault() {}, ...props });
    }
    click() { if (!this.disabled) { this.focus(); this.emit('click'); } }
    focus() { document.activeElement = this; }
    blur() { document.activeElement = null; }
    closest(selector) { assert.equal(selector, '.clock-control'); return clockControl; }
  }
  for (const [, tag, attrs] of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    if (!id && tag !== 'button') continue;
    const el = new Element(tag);
    if (id) ids.set(id, el);
    if (tag === 'button') buttons.push(el);
    el.className = attrs.match(/\bclass="([^"]+)"/)?.[1] || '';
    el.hidden = /\bhidden\b/.test(attrs);
    el.disabled = /\bdisabled\b/.test(attrs);
    for (const [, key, val] of attrs.matchAll(/data-([\w-]+)="([^"]*)"/g)) {
      const camel = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      el.dataset[camel] = val;
    }
  }
  const get = id => ids.get(id);
  const clockControl = { hidden: true };
  if (get('clock-step')) get('clock-step').valueAsNumber = 0;
  if (get('chunk-size')) get('chunk-size').value = '17';
  if (get('frame')) get('frame').value = '0';
  const document = Object.assign(new Element('document'), {
    getElementById: get,
    createElement: tag => new Element(tag),
    createTextNode: text => text,
    querySelectorAll(selector) {
      const m = selector.match(/^\.(\S+?)\[data-([\w-]+)\]$/);
      if (!m) return [];
      const [, cls, rawKey] = m;
      const key = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return buttons.filter(b => b.className.split(' ').includes(cls) && key in b.dataset);
    },
  });
  const location = new URL(`https://example.test/${page}.html?test=1${hash}`);
  location.assign = url => visits.push(url);
  const window = Object.assign(new Element('window'), {
    location, setTimeout: fn => fn(),
    history: { replaceState(_, __, url) { location.href = new URL(url, location).href; } },
  });
  const console = { assert(ok, message) { assert.ok(ok, message); checks.push(message); } };
  runInNewContext(read(script + '.js'), { window, document, HTMLElement: Element, console, URL },
    { filename: script + '.js' });
  const change = (id, value) => { get(id).value = String(value); get(id).emit('change'); };
  const click = id => get(id).click();
  return { get, change, click, buttons, document, window, visits, checks, clockControl };
}

test('CRC-8/SMBUS "123456789" → F4 and C encoder/decoder fixture', () => {
  const { checks, get, change } = load('inspect');
  // The real startup oracle runs both independent vectors. Its console.assert
  // is fatal here, and removal of the self-check also fails this test.
  assert.ok(checks.includes('Protocol oracle self-check failed'));
  change('frame', 4);
  assert.equal(['sync', 'seq', 'sample', 'wire'].map(id => get(id).textContent).join(' '), 'AA 88 13 50 C3 FB');
  assert.match(get('result').value, /VALID FRAME .*calculated FB .*seq=5000, sample=50000/);
});

const clean = [0, 1, 2, 3, 4, 5], damaged = [0, 1, 3, 4, 5];
const cases = [
  // scenario, sequence on accepted frames, missing, duplicates, stale, invalid, discarded
  ['clean', clean, 0, 0, 0, 0, 0],
  ['flip', damaged, 1, 0, 0, 1, 6],
  ['delete', damaged, 1, 0, 0, 1, 5],
  ['insert', damaged, 1, 0, 0, 1, 7],
  ['false-sync', clean, 0, 0, 0, 3, 5],
  ['crc-collision', [43730, 1, 2], 21806, 0, 0, 0, 2],
  ['sequence', [65534, 65535, 0, 2, 2, 1, 3], 1, 1, 1, 0, 0],
];
const counters = ['decoded', 'missing', 'dup', 'stale', 'invalid', 'discard'];
for (const [name, seqs, ...expected] of cases) {
  for (const size of [1, 5, 6, 17]) test(`${name} · ${size} B reads`, () => {
    const { get, buttons, click, change, window } = load('inspect');
    buttons.find(b => b.dataset.scenario === name).click();
    assert.equal(window.location.hash, name === 'clean' ? '' : '#' + (name === 'sequence' ? 'wrap' : name));
    change('chunk-size', size);
    const metrics = () => counters.map(key => Number(get('m-' + key).textContent));
    const tape = () => get('wire-tape').children;
    const bytes = seqs.length * 6 + expected.at(-1);
    function verifyResult() {
      assert.deepEqual(metrics(), [seqs.length, ...expected]);
      const log = get('trace-log').textContent;
      assert.deepEqual([...log.matchAll(/\] @\d+ seq=(\d+)/g)].map(m => Number(m[1])), seqs);
      assert.equal(log.match(/\[wrap\]/g)?.length ?? 0, name === 'sequence' ? 1 : 0);
      assert.ok(get('step-next').disabled && get('step-all').disabled);
      if (name === 'crc-collision') {
        assert.equal(tape().slice(0, 6).map(c => c.children[0].textContent).join(' '), 'AA D2 AA 00 00 00');
      }
    }
    verifyResult();
    click('step-reset');
    assert.equal(window.location.search, '?test=1');
    for (let n = 0; n <= Math.ceil(bytes / size); n++) {
      if (n) click('step-next');
      const fed = Math.min(bytes, n * size);
      const count = cls => tape().filter(c => c.className.split(' ').includes(cls)).length;
      const buffered = count('b-buffered');
      const [decoded, , , , invalid, discarded] = metrics();
      assert.equal(tape().length, bytes);
      assert.equal(count('b-pending'), bytes - fed);
      assert.equal(count('b-chunk-start'), Math.max(0, n - 1));
      assert.equal(count('b-sync'), decoded);
      assert.equal(count('b-bad-sync'), invalid);
      assert.equal(count('b-discard') + invalid, discarded);
      assert.ok(buffered < 6);
      assert.equal(discarded + decoded * 6 + buffered, fed);
      assert.equal(get('byte-check').textContent, 'INVARIANT PASS');
      assert.ok(get('byte-sum').textContent.endsWith(`= ${fed} / ${fed} B fed`));
      assert.equal(get('step-next').disabled, fed === bytes);
    }
    verifyResult();
    click('step-reset');
    click('step-next');
    click('step-all');
    verifyResult();
  });
}

test('fragment navigation, reset, and chunk changes never leak partial state', () => {
  const { get, change, click, buttons, window } = load('inspect', 'inspect', '#false-sync');
  const active = () => buttons.filter(b => b.attributes['aria-pressed'] === 'true').map(b => b.dataset.scenario);
  assert.deepEqual(active(), ['false-sync']);
  for (const [hash, name] of [['#crc-collision', 'crc-collision'], ['#wrap', 'sequence'], ['', 'clean'],
    ['#sequence', 'sequence'], ['#constructor', 'clean']]) {
    click('step-reset');
    change('chunk-size', 5);
    assert.match(get('tape-meta').textContent, /^step 0\//);
    click('step-next');
    change('chunk-size', 1);
    assert.match(get('tape-meta').textContent, /^step 0\//);
    click('step-next');
    window.location.hash = hash;
    window.emit('hashchange');
    assert.deepEqual(active(), [name]);
    assert.ok(get('step-all').disabled);
  }
  buttons.find(b => b.dataset.scenario === 'clean').click();
  assert.equal(window.location.search, '?test=1');
});

test('all 48 single-bit errors are rejected without replacing focused controls', () => {
  const { get, change, click, document } = load('inspect');
  const bits = () => get('bit-matrix').children.flatMap(box => box.children[1].children);
  assert.equal(bits().length, 48);
  bits().forEach((bit, i) => {
    bit.click();
    assert.equal(document.activeElement, bits()[i]);
    assert.equal(bit.attributes['aria-pressed'], 'true');
    assert.match(get('result').value, i < 8 ? /^SYNC MISMATCH/ : /^CRC MISMATCH/);
    bit.click();
    assert.equal(bit.attributes['aria-pressed'], 'false');
    assert.match(get('result').value, /^VALID FRAME/);
  });
  click('flip-bit0');
  assert.match(get('result').value, /calculated 3B/);
  change('frame', 4);
  assert.match(get('result').value, /0 bits flipped/);
  click('flip-bit0');
  click('reset-bits');
  assert.equal(get('sample').textContent, '50 C3');
});

function fifo() {
  const { get, click } = load('analyzer');
  const slots = () => get('fifo-grid').children.map(slot => {
    const s = slot.children[0].textContent;
    return s === '--' ? null : Number(s);
  });
  function state(count, committed, drops, gap, errors = '0 / 0') {
    assert.ok(get('fifo-occ').textContent.startsWith(`occupancy: ${count} / 16`));
    assert.equal(slots().filter(s => s !== null).length, count);
    assert.equal(get('sig-full').textContent, count === 16 ? '1 (FULL)' : '0');
    assert.equal(get('cnt-acc').textContent, String(committed));
    assert.equal(get('cnt-ovf').textContent, String(drops));
    assert.equal(get('cnt-gap').textContent, String(gap));
    assert.equal(get('cnt-err').textContent, errors);
  }
  return { get, slots, state, press: name => click('btn-' + name), log: () => get('sim-log').textContent };
}

test('open burst clocks six consecutive writes and one trailing commit', () => {
  const { press, state, log } = fifo();
  press('burst6');
  state(0, 6, 0, 0);
  assert.deepEqual([...log().matchAll(/\[cyc (\d+)\] decoder -> FIFO push/g)].map(m => Number(m[1])), [1, 2, 3, 4, 5, 6]);
  assert.match(log(), /\[cyc 0007\] monitor commit seq=0005/);
});

test('stall, drop newest, simultaneous full drain + arrival, and pointer reuse', () => {
  const { get, slots, state, press, log } = fifo();
  press('stall');
  const retained = Array.from({ length: 16 }, (_, i) => i);
  for (let i = 1; i <= 3; i++) {
    press('burst6');
    state(Math.min(i * 6, 16), 0, i === 3 ? 2 : 0, 0);
    assert.equal(slots()[0], 0);
  }
  assert.deepEqual(slots(), retained);
  assert.equal(get('sig-rv').textContent, '1 / 0');
  assert.match(get('fifo-drop-note').textContent, /0017/);
  press('stall');
  state(16, 0, 2, 0);
  press('push1');
  state(15, 1, 3, 0);
  assert.deepEqual(slots(), [null, ...retained.slice(1)]);
  assert.match(log(), /\[cyc 0019\] monitor commit seq=0000.*\n\[cyc 0019\] OVERFLOW .*seq=0018/);
  press('push1');
  state(15, 2, 3, 0);
  assert.deepEqual(slots(), [19, null, ...retained.slice(2)]);
  for (let i = 0; i < 15; i++) press('drain');
  state(0, 17, 3, 3);
});

test('pulse ready commits once, keeps stall asserted, and guards the gap baseline', () => {
  const { get, press, state, slots } = fifo();
  press('stall');
  press('drain');
  press('burst6');
  assert.ok(get('btn-gap').disabled);
  get('btn-gap').emit('click'); // exercise the handler guard even with a synthetic event
  state(6, 0, 0, 0);
  press('drain');
  state(5, 1, 0, 0);
  assert.equal(get('sig-rv').textContent, '1 / 0');
  assert.equal(get('btn-gap').disabled, false);
  press('gap');
  assert.equal(slots()[6], 8);
  state(6, 1, 0, 0);
  for (let i = 0; i < 6; i++) press('drain');
  state(0, 7, 0, 2);
  press('reset');
  assert.ok(get('btn-gap').disabled);
  state(0, 0, 0, 0);
});

test('CRC consumes a sequence number, both fault edges honor ready', () => {
  const { get, press, state, log } = fifo();
  press('push1');
  assert.match(log(), /\[cyc 0001\].*push seq=0000\D.*\n\[cyc 0002\].*commit seq=0000/);
  press('stall');
  press('push1');
  press('push1');
  press('stall');
  press('crc');
  state(1, 2, 0, 0, '1 / 0');
  assert.match(log(), /transmitted seq=0003/);
  press('framing');
  state(0, 3, 0, 0, '1 / 1');
  press('push1');
  state(0, 4, 0, 1, '1 / 1');
  assert.match(get('sim-status').textContent, /seq=0004 after 0002/);
});

test('overflow preset resets prior state, drains in order, and exposes both drops', () => {
  const { press, log, state, get } = fifo();
  press('crc');
  press('stall');
  for (let i = 0; i < 2; i++) {
    press('preset');
    state(0, 17, 2, 2);
    assert.equal(get('sig-rv').textContent, '0 / 1');
    assert.deepEqual([...log().matchAll(/monitor commit seq=(\d+)/g)].map(m => Number(m[1])),
      [...Array(16).keys(), 18]);
    assert.deepEqual([...log().matchAll(/dropped incoming seq=(\d+)/g)].map(m => Number(m[1])), [16, 17]);
    assert.match(log(), /\[cyc 0036\].*seq_gap \+2/);
  }
});

test('console commands, dotfiles, history, prototype keys, close and focus return', () => {
  const { get, click, document, visits, buttons } = load('index', 'console');
  const input = get('shell-in'), output = get('shell-out');
  function run(command) {
    input.value = command;
    get('shell-form').emit('submit');
    return output.textContent;
  }
  click('console-toggle');
  assert.equal(document.activeElement, input);
  for (const cmd of ['constructor', '__proto__', 'display']) assert.match(run(cmd), /command not found/);
  assert.equal(visits.length, 0);
  for (const cmd of ['help', 'clear', 'ls', 'ls -a']) assert.doesNotMatch(run(cmd), /display/i);
  assert.doesNotMatch(run('ls'), /\.personal/);
  buttons.find(b => b.dataset.cmd === 'ls -a').click();
  for (const [label, href] of [['blog/', 'blog.html'], ['.personal/', 'margins.html']]) {
    assert.ok(output.children[0].children.some(a => a.textContent === label && a.href === href));
  }
  input.emit('keydown', { key: 'ArrowUp' });
  assert.equal(input.value, 'ls -a');
  input.emit('keydown', { key: 'ArrowDown' });
  assert.equal(input.value, '');
  buttons.find(b => b.dataset.cmd === 'help').click();
  document.emit('keydown', { key: '/' });
  click('shell-close');
  assert.ok(get('console-shell').hidden);
  assert.equal(document.activeElement, get('console-toggle'));
  assert.equal(get('cursor-trigger').attributes['aria-expanded'], 'false');
  click('cursor-trigger');
  for (const [cmd, dest] of Object.entries({
    ' CD  projects/ ': 'files.html', 'cd coursework/': 'archive.html', 'cd blog/': 'blog.html',
    'cd .personal/': 'margins.html', 'cat user.txt': 'about.html', 'resume.pdf': 'resume.html',
    stm32: 'protocol.html', inspect: 'inspect.html', 'inspect collision': 'inspect.html#crc-collision',
    fpga: 'analyzer.html', fifo: 'analyzer.html#fifo-sim', 'fifo overflow': 'analyzer.html#fifo-edge',
    'carry 71': 'fpga.html#carry-71', 'trace reverse': 'trace.html#scope-compare',
  })) {
    run(cmd);
    assert.deepEqual(visits.splice(0), [dest]);
  }
  assert.match(run('crc AA 00 00 00 00'), /-> 0x2E/);
  assert.match(run('crc 31 32 33 34 35 36 37 38 39'), /-> 0xF4/);
  assert.match(run('crc ZZ'), /usage: crc/);
  document.emit('keydown', { key: 'Escape' });
  assert.equal(document.activeElement, get('cursor-trigger'));
});

test('fig. 00 FIFO clock-edge exhibit steps pre-edge full to post-edge drop + strobe', () => {
  const { get, click } = load('analyzer');
  assert.equal(get('fe-controls').hidden, false);
  assert.equal(get('fe-cursor').attributes.x1, '242');
  assert.match(get('fe-occ').textContent, /16 \/ 16/);
  assert.match(get('fe-ovf').textContent, /^0/);
  click('fe-step');
  assert.equal(get('fe-cursor').attributes.x1, '354');
  assert.match(get('fe-occ').textContent, /15 \/ 16/);
  assert.match(get('fe-head').textContent, /committed/);
  assert.match(get('fe-in').textContent, /dropped/);
  assert.match(get('fe-ovf').textContent, /^1/);
  click('fe-step');
  assert.equal(get('fe-cursor').attributes.x1, '242');
  assert.match(get('fe-occ').textContent, /16 \/ 16/);
});

test('protocol AA D2 collision exhibit toggles between forged seq=43730 and clean framing', () => {
  const { get, click } = load('protocol', 'protocol-demo');
  assert.equal(get('crc-prefix-toggle').hidden, false);
  assert.equal(get('crc-exhibit-tape').children.length, 20);
  assert.match(get('crc-exhibit-verdict').textContent, /CRC-8 = 0x00 \(PASS\) .*seq = 43730 .*21,806 missing/);
  click('crc-prefix-toggle');
  assert.equal(get('crc-exhibit-tape').children.length, 18);
  assert.match(get('crc-exhibit-verdict').textContent, /CRC-8 = 0x2E \(PASS\) .*0 missing/);
  click('crc-prefix-toggle');
  assert.equal(get('crc-exhibit-tape').children.length, 20);
});

test('carry-71 stepper opens on cycle 71 fault and restores cleanly', () => {
  const { get, click } = load('fpga', 'carry71');
  assert.equal(get('c71-controls').hidden, false);
  assert.equal(get('c71-cyc').textContent, 'cycle 71');
  assert.equal(get('c71-exp').textContent, '10');
  assert.equal(get('c71-got').textContent, '00');
  assert.match(get('c71-verdict').textContent, /MISMATCH @ cycle 71/);
  click('c71-prev');
  assert.equal(get('c71-cyc').textContent, 'cycle 70');
  assert.equal(get('c71-got').textContent, '09');
  assert.match(get('c71-verdict').textContent, /MATCH @ cycle 70/);
  click('c71-next');
  click('c71-mode');
  assert.equal(get('c71-got').textContent, '10');
  assert.match(get('c71-verdict').textContent, /MATCH @ cycle 71/);
});

test('every HTML page loads mode.js and current terminal.css', () => {
  for (const name of readdirSync(root).filter(n => n.endsWith('.html'))) {
    const html = read(name);
    assert.match(html, /terminal\.css\?v=21/, `${name} missing terminal.css?v=21`);
    assert.match(html, /mode\.js\?v=2/, `${name} missing mode.js?v=2`);
  }
});

test('clock cursor and accessible 4-bit word agree over all 16 cycles', () => {
  const { get, clockControl } = load('fpga', 'clock');
  assert.equal(clockControl.hidden, false);
  const step = get('clock-step');
  for (let i = 0; i < 16; i++) {
    step.valueAsNumber = i;
    step.emit('input');
    const word = (15 - i).toString(2).padStart(4, '0');
    const text = get('clock-state').value;
    assert.ok(text.startsWith(`${5 + i * 10} µs · ÷16..÷2 = ${word} ·`));
    assert.equal(step.attributes['aria-valuetext'], text);
    for (const x of ['x1', 'x2']) assert.equal(get('clock-cursor').attributes[x], String(93 + 26 * i));
    for (let j = 0; j < 4; j++) assert.ok(text.includes(`÷${16 >> j} ${word[j] === '1' ? 'high' : 'low'}`));
  }
});

test('no references to retired display, disc-sound, field-frames, or VT323 assets in site sources', () => {
  for (const name of readdirSync(root).filter(n => /\.(html|css|js|svg)$/.test(n))) {
    assert.doesNotMatch(read(name), /\bdisplay\.(?:html|css)\b|\bdisc-sound\.js\b|\bfield-frames\.png\b|VT323-Regular\.woff2|\bVT323\b/i, name);
  }
});

test('both shelves keep the liner notes readable without scripting', () => {
  for (const [page, count] of [['films', 18], ['listening', 22]]) {
    const html = read(page + '.html');
    assert.match(html, /class="view-switch"[^>]* hidden>/);
    assert.match(html, /src="shelf\.js\?v=\d+" defer/);
    const items = [...html.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/g)];
    assert.equal(items.length, count);
    const ids = new Set();
    for (const [, body] of items) {
      assert.match(body, /^\s*<summary\b[^>]*>.*<cite>.+<\/cite>.*<\/summary>\s*<p>.+<\/p>\s*$/s);
      ids.add(body.match(/class="catalogue"[^>]*>([^<]+)/)[1]);
    }
    assert.equal(ids.size, count);
  }
});

test('shelf views keep the open note below its row and re-centre the tab on resize', () => {
  const buttons = ['covers', 'spines'].map(view => ({
    dataset: { view },
    addEventListener(type, fn) { this[type] = fn; },
    setAttribute(key, value) { this[key] = value; },
  }));
  const controls = { hidden: true, querySelectorAll: () => buttons };
  let width = 900, resize;
  const shelf = {
    classList: { toggle(name, value) { this[name] = value; } },
    getBoundingClientRect: () => ({ left: 32, width }),
  };
  function item(left, top, height) {
    const summary = { offsetHeight: height };
    const p = { style: { setProperty(key, value) { this[key] = value; } } };
    return {
      parentElement: shelf, offsetTop: top, open: false, summary, p,
      getBoundingClientRect: () => shelf.classList.spines ? { left: 80, width: 46 } : { left, width: 216 },
      querySelector: name => ({ summary, p })[name],
      addEventListener(type, fn) { this[type] = fn; },
    };
  }
  const active = item(260, 0, 210);
  shelf.children = [item(32, 0, 231), active, item(32, 250, 300)];
  const document = {
    querySelector: () => controls,
    querySelectorAll: selector => selector === '.shelf' ? [shelf] : shelf.children,
  };
  class ResizeObserver {
    constructor(fn) { resize = fn; }
    observe() {}
  }
  const window = { addEventListener(type, fn) { this[type] = fn; } };
  runInNewContext(read('shelf.js'), { document, window, ResizeObserver });
  assert.equal(controls.hidden, false);
  active.open = true;
  active.toggle();
  const { style } = active.p;
  assert.equal(style.width, '900px');
  assert.equal(style.marginLeft, '-228px');
  assert.equal(style.marginTop, '33px');
  assert.equal(style['--tab'], '336px');
  buttons[1].click();
  assert.deepEqual(buttons.map(b => b['aria-pressed']), ['false', 'true']);
  assert.equal(shelf.classList.spines, true);
  assert.equal(style['--tab'], '71px');
  assert.equal(active.open, true);
  width = 262;
  window.resize();
  assert.equal(style.width, '262px');
  buttons[0].click();
  assert.equal(shelf.classList.spines, false);
  assert.deepEqual(buttons.map(b => b['aria-pressed']), ['true', 'false']);
  shelf.children[0].summary.offsetHeight = 245;
  resize();
  assert.equal(style.marginTop, '47px');
  active.open = false;
  width = 350;
  resize();
  assert.equal(style.width, '262px');
});
