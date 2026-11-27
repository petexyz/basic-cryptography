'use strict';

const core = searchCore();

const SENTENCE = 'Four score and seven years ago our fathers brought forth on this continent, ' +
  'a new nation, conceived in Liberty, and dedicated to the proposition that all men are created equal.';

const SPARSE_WEIGHT = 4;
const WARMUP_MS = 3000;       // measure speed this long before estimating

// BigInt choose(n, k)
function choose(n, k) {
  let r = 1n;
  for (let i = 1n; i <= BigInt(k); i++) r = (r * (BigInt(n) - BigInt(k) + i)) / i;
  return r;
}

function panelsFor(bits) {
  const keyBytes = bits / 8;
  return [
    {
      mode: 'sparse',
      title: '1. Polynomial time',
      short: 'Clue: only 4 key bits are 1.',
      bigO: 'O(k⁴): double the key, about 16 times the work',
      clue: `Invented weakness: the code-breaker knows that exactly 4 of the key’s ${bits} bits are 1 ` +
        'and all the others are 0.',
      analogy: `Like ${bits} light switches where you know only four are on.`,
      total: choose(bits, SPARSE_WEIGHT),
      makeKey: () => {
        const positions = new Set();
        // bits is a power of two, so the remainder is evenly spread.
        while (positions.size < SPARSE_WEIGHT) positions.add(randomBytes(1)[0] % bits);
        const sorted = [...positions].sort((a, b) => a - b);
        return Object.assign(core.keyFromBitPositions(sorted, keyBytes), { positions: sorted });
      },
      secretNote: (key) => `The bits that are 1 are at positions ${key.positions.map((p) => p + 1).join(', ')} (counting from 1).`,
    },
    {
      mode: 'exhaustive',
      title: '2. Exponential time',
      short: `Clue: the first half. The other ${bits / 2} bits are unknown.`,
      bigO: 'O(2^(k/2)): every 2 extra key bits double the work',
      clue: `Invented weakness: the code-breaker has learned the first ${bits / 2} of the key’s ${bits} bits, ` +
        `but nothing about the other ${bits / 2}. It must count through every way those could be set.`,
      analogy: `Like a lock with ${bits} on/off switches where you are told how the first ${bits / 2} are set.`,
      total: 1n << BigInt(bits / 2),
      makeKey: () => randomBytes(keyBytes),
      secretLabel: '(shown for you; the search is given only the first half)',
      secretNote: (key) => `Leaked to the code-breaker: ${hex(key.slice(0, keyBytes / 2))}. ` +
        'The key is fully random. Even with this clue, the search will not finish here.',
    },
  ];
}

function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

const printable = (bytes) =>
  Array.from(bytes, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');

const withCommas = (n) => n.toLocaleString('en-US');

// 340282366920938463463374607431768211456n -> "about 3.4 × 10³⁸"
function readable(n) {
  const s = n.toString();
  if (s.length <= 15) return withCommas(n);
  const lead = (Number(s.slice(0, 3)) / 100).toFixed(1);
  const sup = String(s.length - 1).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
  return `about ${lead} × 10${sup}`;
}

// A year is 365.2425 days and a month is one twelfth of a year.
const UNITS = [
  ['years', 31556952n],
  ['months', 2629746n],
  ['weeks', 604800n],
  ['days', 86400n],
  ['hours', 3600n],
  ['minutes', 60n],
  ['seconds', 1n],
];

function breakDown(totalSeconds) {
  let rest = totalSeconds;
  return UNITS.map(([name, size]) => {
    const value = rest / size;
    rest %= size;
    return [name, value];
  });
}

function renderCountdown(el, seconds) {
  if (!el.children.length) {
    for (const [name] of UNITS) {
      const cell = document.createElement('div');
      cell.className = `unit unit-${name}`;
      cell.append(document.createElement('b'), Object.assign(document.createElement('span'), { textContent: name }));
      el.append(cell);
    }
  }
  const parts = seconds === null ? UNITS.map(([name]) => [name, null]) : breakDown(seconds);
  parts.forEach(([, value], i) => {
    // The zero-width space lets a very long number wrap only after a comma.
    el.children[i].firstChild.textContent = value === null ? '–' : withCommas(value).replaceAll(',', ',​');
  });
  // A very long year count would push the searches off the screen, so shorten it.
  const years = seconds === null ? 0n : parts[0][1];
  const huge = years >= 1000000000000000n;
  if (huge) el.children[0].firstChild.textContent = readable(years);
  el.children[0].lastChild.textContent = huge ? 'years, plus:' : 'years';
}

function shortDuration(seconds) {
  if (seconds < 1) return 'less than a second';
  if (seconds < 120) return `${seconds.toFixed(0)} seconds`;
  return `${(seconds / 60).toFixed(1)} minutes`;
}

// ---------------------------------------------------------------------------

let runs = [];
let ticker = null;
let running = false;
let generation = 0; // lets a newer reset replace one still in progress

const selectedBits = () => Number(document.querySelector('input[name="bits"]:checked').value);

function buildPanel(config) {
  const node = document.getElementById('panel-template').content.firstElementChild.cloneNode(true);
  node.classList.add(config.mode);
  const el = (name) => node.querySelector(`.p-${name}`);
  el('title').textContent = config.title;
  el('short').textContent = config.short;
  el('bigo').textContent = config.bigO;
  el('clue').textContent = config.clue;
  el('analogy').textContent = config.analogy;
  el('total').textContent = readable(config.total);
  return {
    config, node, el,
    countdown: node.querySelector('.countdown'),
    bar: node.querySelector('progress'),
  };
}

// How much each clue leaves unknown, so the two can be compared fairly.
function buildClueTable(bits) {
  const why = {
    sparse: ['Polynomial: only four 1 bits', 'Only the positions of the four 1s are unknown. Every other bit is then 0.'],
    exhaustive: ['Exponential: first half known', `${bits / 2} bits are still completely unknown, in any combination.`],
  };
  document.getElementById('clues').replaceChildren(...panelsFor(bits).map(({ mode, total }) => {
    const tr = document.createElement('tr');
    const size = Math.log2(Number(total));
    const equivalent = `${Number.isInteger(size) ? '' : 'about '}${Math.round(size)} bits`;
    const [name, reason] = why[mode];
    // data-label names each value when the table is stacked on a phone.
    for (const [label, textContent] of [['', name], ['Most guesses needed', readable(total)],
      ['As much work as trying every key of', equivalent], ['Why', reason]]) {
      const td = Object.assign(document.createElement('td'), { textContent });
      td.dataset.label = label;
      tr.append(td);
    }
    return tr;
  }));
}

async function reset() {
  stopAll();
  const mine = ++generation;
  document.getElementById('start').disabled = true;
  const bits = selectedBits();
  for (const el of document.querySelectorAll('.key-bits')) el.textContent = bits;
  buildClueTable(bits);
  const container = document.getElementById('panels');
  const plain = new TextEncoder().encode(SENTENCE);
  const next = await Promise.all(panelsFor(bits).map(async (config) => {
    const run = buildPanel(config);
    run.key = config.makeKey();
    run.iv = randomBytes(core.BLOCK_BYTES);
    run.cipher = await core.aesCtr(run.key, run.iv, plain); // CTR: same operation both ways
    run.plain = plain; // used only to count matching characters on screen
    run.knownBlock = plain.slice(0, core.BLOCK_BYTES);
    run.el('secret').textContent = hex(run.key);
    if (config.secretLabel) run.el('secret-label').textContent = config.secretLabel;
    run.el('secret-note').textContent = config.secretNote(run.key);
    run.el('iv').textContent = hex(run.iv);
    run.el('cipher').textContent = hex(run.cipher);
    renderCountdown(run.countdown, null);
    return run;
  }));
  if (mine !== generation) return;
  runs = next;
  container.replaceChildren(...runs.map((r) => r.node));
  document.getElementById('start').disabled = false;
  await timeWithKey(runs[runs.length - 1]);
}

// Show how quick unlocking is when you do have the key.
async function timeWithKey(run) {
  const REPEATS = 200;
  const start = performance.now();
  for (let i = 0; i < REPEATS; i++) await core.aesCtr(run.key, run.iv, run.cipher);
  const ms = (performance.now() - start) / REPEATS;
  document.getElementById('with-key-time').textContent =
    `On this computer, unlocking the whole sentence with its key takes ${ms < 0.1 ? 'less than 0.1' : `about ${ms.toFixed(1)}`} thousandths of a second.`;
}

function startAll() {
  if (running) return;
  running = true;
  document.getElementById('start').disabled = true;

  const source = `(${workerMain})((${searchCore})());`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

  for (const run of runs) {
    const { mode } = run.config;
    run.worker = new Worker(url);
    run.worker.onmessage = ({ data }) => onMessage(run, data);
    run.worker.onerror = (e) => fail(run, e.message);

    const job = { mode, keyBytes: run.key.length, iv: run.iv, cipherBlock: run.cipher.slice(0, core.BLOCK_BYTES) };
    Object.assign(job, { knownBlock: run.knownBlock, weight: SPARSE_WEIGHT });
    // The leaked half is the only part of this secret key the search receives.
    if (mode === 'exhaustive') job.knownStart = run.key.slice(0, run.key.length / 2);
    run.startedAt = performance.now();
    run.tried = 0;
    run.active = true;
    run.el('status').textContent = 'Searching…';
    run.el('estimate').textContent = 'Measuring speed…';
    run.worker.postMessage(job);
  }
  URL.revokeObjectURL(url);
  ticker = setInterval(tick, 200);
}

function onMessage(run, msg) {
  if (!run.active) return;
  if (msg.type === 'error') return fail(run, msg.message);

  run.tried = msg.tried;
  run.el('tried').textContent = withCommas(msg.tried);
  if (msg.key) showGuess(run, msg);
  run.bar.value = msg.tried / Number(run.config.total);

  if (msg.type === 'done') finish(run, msg);
}

function showGuess(run, msg) {
  run.el('guess').textContent = hex(msg.key);
  // On the last message, finish() shows the unlocked result instead.
  if (msg.type !== 'done') showUnlocked(run, msg.key, knownText(run));
}

// How much of the key the code-breaker really knows at this moment.
function knownText(run) {
  if (run.config.mode === 'exhaustive') return `${run.key.length / 2} of ${run.key.length} bytes`;
  return 'four 1s, places unknown';
}

// Decrypt the whole message with this key, right or wrong, and show exactly what comes out.
async function showUnlocked(run, key, known) {
  const turn = (run.shown = (run.shown || 0) + 1);
  const output = await core.aesCtr(key, run.iv, run.cipher);
  // Skip a late result if a newer one is on the way or the search has ended.
  if (turn !== run.shown || !run.active) return;
  const matches = output.filter((byte, i) => byte === run.plain[i]).length;
  const box = run.el('result');
  box.textContent = printable(output);
  box.classList.remove('locked');
  box.classList.add('scrambled');
  run.el('readout').textContent = `Key known: ${known}. Matching by chance: ${matches} of ${output.length} characters.`;
}

async function finish(run, msg) {
  const seconds = (performance.now() - run.startedAt) / 1000;
  stop(run);
  run.el('elapsed').textContent = `${seconds.toFixed(1)} seconds`;
  if (!msg.found) {
    run.el('status').textContent = 'Finished without finding the key';
    return;
  }
  const plain = await core.aesCtr(msg.key, run.iv, run.cipher);
  run.el('status').textContent = 'Key found. Message unlocked.';
  run.el('result').textContent = new TextDecoder().decode(plain);
  run.el('result').classList.remove('locked', 'scrambled');
  run.el('readout').textContent =
    `Key known: all ${run.key.length} bytes. All ${plain.length} characters match.`;
  run.node.classList.add('cracked');
  renderCountdown(run.countdown, 0n);

  run.el('estimate').textContent =
    `Solved after ${withCommas(msg.tried)} guesses, so the countdown stops here.`;
}

function tick() {
  const now = performance.now();
  for (const run of runs) {
    if (!run.active) continue;
    const elapsedMs = now - run.startedAt;
    run.el('elapsed').textContent = `${(elapsedMs / 1000).toFixed(1)} seconds`;

    if (elapsedMs < WARMUP_MS || run.tried === 0) continue;
    run.measuredRate = run.tried / (elapsedMs / 1000);
    const rate = Math.round(run.measuredRate);

    if (run.config.mode === 'sparse') {
      const remaining = Number(run.config.total) - run.tried;
      renderCountdown(run.countdown, BigInt(Math.ceil(remaining / rate)));
      run.el('estimate').textContent =
        `Measured speed: ${withCommas(rate)} guesses per second. The estimate adjusts as the speed changes. ` +
        'The key will probably turn up before zero.';
    } else {
      // The number is too big for ordinary arithmetic to notice a few million
      // guesses, so fix the estimate once and count down in real time (BigInt).
      if (run.estimateSeconds === undefined) {
        run.estimateSeconds = run.config.total / BigInt(Math.max(rate, 1));
        run.estimateAt = now;
        run.estimateRate = rate;
      }
      const remaining = run.estimateSeconds - BigInt(Math.floor((now - run.estimateAt) / 1000));
      renderCountdown(run.countdown, remaining);
      const years = run.estimateSeconds / 31556952n;
      const universes = years / 13800000000n;
      const comparison = universes >= 1n
        ? `${readable(universes)} times the age of the universe`
        : `${readable(years)} years`;
      run.el('estimate').textContent =
        `At ${withCommas(run.estimateRate)} guesses per second (measured at the start), that is ` +
        `${comparison}. On average the key would turn up about halfway.`;
    }
  }
  if (runs.every((r) => !r.active)) {
    clearInterval(ticker);
    ticker = null;
  }
}

function stop(run) {
  run.active = false;
  if (run.worker) run.worker.terminate();
}

function stopAll() {
  runs.forEach(stop);
  clearInterval(ticker);
  ticker = null;
  running = false;
}

function fail(run, message) {
  stop(run);
  run.el('status').textContent = `Error: ${message}`;
}

// The table uses one round figure for speed so that its columns compare fairly.
const TABLE_RATE = 150000; // full-speed guesses per second

function tableTime(guesses, perSecond) {
  const years = guesses / BigInt(perSecond) / 31556952n;
  if (years >= 1n) return `${readable(years)} years`;
  const seconds = Number(guesses) / perSecond;
  if (seconds < 120) return `${Math.round(seconds)} seconds`;
  if (seconds < 7200) return `${(seconds / 60).toFixed(1)} minutes`;
  return `${(seconds / 3600).toFixed(1)} hours`;
}

// Arithmetic only: 512 bits appears here because AES has no 512-bit version.
function buildGrowthTable() {
  const sizes = [128, 256, 512];
  const superscript = (n) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
  // [name, possible trials, how that number is worked out, speed, effect of doubling]
  const rows = [
    ['Polynomial, O(k⁴)', (bits) => choose(bits, SPARSE_WEIGHT),
      (bits) => `ways to place 4 ones among ${bits} bits`, TABLE_RATE, 'Multiplied by about 16'],
    ['Exponential, O(2^(k/2))', (bits) => 1n << BigInt(bits / 2),
      (bits) => `2${superscript(bits / 2)} ways to fill the unknown half`, TABLE_RATE, 'The number of keys is squared'],
  ];
  document.getElementById('growth').replaceChildren(...rows.map(([name, trials, working, rate, effect]) => {
    const tr = document.createElement('tr');
    const cell = (text) => {
      const td = Object.assign(document.createElement('td'), { textContent: text });
      tr.append(td);
      return td;
    };
    cell(name);
    for (const bits of sizes) {
      const total = trials(bits);
      const lines = [working(bits), `Time: ${tableTime(total, rate)}`];
      cell(`${readable(total)} trials`).append(
        ...lines.map((textContent) => Object.assign(document.createElement('small'), { textContent })));
    }
    cell(effect);
    return tr;
  }));
}

function showPageError(message) {
  const el = document.getElementById('page-error');
  el.textContent = message;
  el.hidden = false;
}

document.getElementById('plaintext').textContent = `“${SENTENCE}”`;
buildGrowthTable();

if (!window.crypto || !crypto.subtle) {
  showPageError('This browser does not offer AES here. Open index.html in a current browser, from disk or over https.');
  document.getElementById('start').disabled = true;
} else {
  document.getElementById('start').addEventListener('click', startAll);
  // One button for both, so their rows stay level.
  document.getElementById('details').addEventListener('click', (event) => {
    const open = document.getElementById('panels').classList.toggle('show-details');
    event.target.textContent = open ? 'Hide details' : 'Show details';
    event.target.setAttribute('aria-expanded', open);
  });
  const restart = () => reset().catch((e) => showPageError(e.message));
  document.getElementById('reset').addEventListener('click', restart);
  for (const input of document.querySelectorAll('input[name="bits"]')) input.addEventListener('change', restart);
  reset().catch((e) => showPageError(e.message));
}
