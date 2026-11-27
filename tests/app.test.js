'use strict';

/*
 * Tests for the AES simulator page (aes.html and app.js).
 *
 * The Web Workers are replaced by pretend ones, so that each test can send
 * exactly the progress messages it wants. The searches themselves are tested
 * in search.test.js. The clock and timers are pretend too.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, waitFor, textOf } = require('./helpers');

const { searchCore, workerMain } = loadScript('search.js');

/** Stands in for the browser's Worker and records what the page does with it. */
class PretendWorker {
  static created = [];

  constructor() {
    this.terminated = false;
    PretendWorker.created.push(this);
  }

  postMessage(job) { this.job = job; }

  terminate() { this.terminated = true; }

  /** Send the page a message, as a real worker would. */
  send(type, body = {}) { this.onmessage({ data: { type, ...body } }); }
}

const bytesFromHex = (text) => Uint8Array.from(text.trim().split(/\s+/), (pair) => parseInt(pair, 16));

test('the AES simulator page', async (t) => {
  loadPage('aes.html');
  globalThis.searchCore = searchCore;
  globalThis.workerMain = workerMain;
  globalThis.Worker = PretendWorker;

  t.mock.timers.enable({ apis: ['setInterval'] });
  let clock = 0;
  let clockStep = 0; // how far the pretend clock moves each time it is read
  t.mock.method(performance, 'now', () => {
    clock += clockStep;
    return clock;
  });

  const $ = (id) => document.getElementById(id);
  const panel = (mode) => document.querySelector(`.panel.${mode}`);
  const part = (mode, name) => panel(mode).querySelector(`.p-${name}`);
  const read = (mode, name) => part(mode, name).textContent;
  const loaded = (bits) => waitFor(() => !$('start').disabled && panel('sparse') &&
    read('sparse', 'secret').split(' ').length === bits / 8 && /On this computer/.test(textOf('with-key-time')),
  `the ${bits}-bit panels`);
  /** Move time on, letting the page's repeating timer run. */
  const advance = (milliseconds) => {
    clock += milliseconds;
    t.mock.timers.tick(200);
  };
  const startSearches = () => {
    PretendWorker.created.length = 0;
    $('start').click();
    return PretendWorker.created;
  };

  loadScript('app.js');
  await loaded(128);

  await t.test('shows the sentence and the growth table', () => {
    assert.match(textOf('plaintext'), /Four score and seven years ago/);
    const growth = textOf('growth');
    for (const expected of ['10,668,000 trials', '71 seconds', '19.4 minutes', '5.2 hours', 'years']) {
      assert.ok(growth.includes(expected), expected);
    }
    const labels = Array.from(document.querySelectorAll('#growth tr:first-child td'), (cell) => cell.dataset.label);
    assert.deepEqual(labels,
      ['', '128-bit key', '256-bit key', '512-bit key (hypothetical: there is no AES-512)', 'Each time the key doubles']);
    assert.match(textOf('with-key-time'), /less than 0\.1 thousandths/);
  });

  await t.test('explains how much searching each clue leaves', () => {
    assert.match(textOf('answers'), /about 10\.7 million10,668,000 guesses at most/);
    assert.match(textOf('answers'), /about 18 billion billion2⁶⁴/);
  });

  await t.test('makes a key that fits each clue', () => {
    const sparseKey = bytesFromHex(read('sparse', 'secret'));
    const ones = sparseKey.reduce((total, byte) => total + byte.toString(2).split('1').length - 1, 0);
    assert.equal(ones, 4);
    assert.match(read('sparse', 'secret-note'), /numbers \d+, \d+, \d+, \d+ /);
    assert.equal(read('sparse', 'title'), 'Clue: only 4 of the 128 switches are on');
    assert.ok(read('exhaustive', 'secret-note').includes(read('exhaustive', 'secret').slice(0, 23)));
  });

  await t.test('shows and hides the technical details', () => {
    $('details').click();
    assert.equal($('details').textContent, 'Hide details');
    assert.equal($('details').getAttribute('aria-expanded'), 'true');
    $('details').click();
    assert.equal($('details').textContent, 'Show details');
  });

  await t.test('starts one worker per search, giving away only the clue', () => {
    const [sparse, exhaustive] = startSearches();
    assert.equal(sparse.job.mode, 'sparse');
    assert.equal(sparse.job.knownStart, undefined);
    assert.equal(exhaustive.job.knownStart.length, 8);
    assert.ok(!('secretKey' in sparse.job) && !('secretKey' in exhaustive.job));
    assert.match(textOf('announce'), /Both searches started/);

    // A second start does nothing, even if the button could be pressed.
    $('start').disabled = false;
    $('start').click();
    assert.equal(PretendWorker.created.length, 2);
  });

  await t.test('waits to measure the speed before estimating', () => {
    const [sparse] = PretendWorker.created;
    advance(1000);
    assert.equal(read('sparse', 'elapsed'), '1.0 seconds');
    advance(5000); // warmed up, but nothing has been tried yet
    assert.equal(read('sparse', 'estimate'), 'Measuring speed…');
    sparse.send('progress', { tried: 1000 }); // a message without a key
    assert.equal(read('sparse', 'tried'), '1,000');
  });

  await t.test('shows only the newest guess, as unreadable text', async () => {
    const [sparse, exhaustive] = PretendWorker.created;
    const wrong = new Uint8Array(16).fill(1);
    sparse.send('progress', { tried: 2000, key: wrong });
    sparse.send('progress', { tried: 3000, key: new Uint8Array(16).fill(2) });
    exhaustive.send('progress', { tried: 3000, key: wrong });
    await waitFor(() => /Still unreadable/.test(read('sparse', 'readout')) &&
      /Still unreadable/.test(read('exhaustive', 'readout')), 'the guesses');
    assert.match(read('sparse', 'readout'), /only 4 switches are on, but not which ones/);
    assert.match(read('exhaustive', 'readout'), /8 of 16 bytes/);
    assert.match(read('sparse', 'matches'), /of 176\.$/);
    assert.equal(part('sparse', 'result').getAttribute('aria-hidden'), 'true');
    assert.equal(read('sparse', 'guess'), Array(16).fill('02').join(' '));
  });

  await t.test('estimates the time left for each search', () => {
    advance(1000);
    assert.match(read('sparse', 'estimate'), /Measured speed: [\d,]+ guesses per second/);
    const estimate = read('exhaustive', 'estimate');
    assert.match(estimate, /[\d,]+ years\. On average/);
    advance(1000); // the exponential estimate is fixed after the first measurement
    assert.equal(read('exhaustive', 'estimate'), estimate);
  });

  await t.test('shows the message once the right key is found', async () => {
    const [sparse, exhaustive] = PretendWorker.created;
    const key = bytesFromHex(read('sparse', 'secret'));
    sparse.send('done', { found: true, tried: 5000, key });
    await waitFor(() => /Key found/.test(read('sparse', 'status')), 'the result');
    assert.match(read('sparse', 'result'), /^Four score and seven years ago.*created equal\.$/);
    assert.equal(part('sparse', 'result').hasAttribute('aria-hidden'), false);
    assert.equal(read('sparse', 'matches'), '');
    assert.match(read('sparse', 'estimate'), /Solved after 5,000 guesses/);
    assert.match(textOf('announce'), /Message decrypted/);
    assert.equal(sparse.terminated, true);

    sparse.send('progress', { tried: 9999 }); // late messages are ignored
    assert.equal(read('sparse', 'tried'), '5,000');

    exhaustive.send('done', { found: false, tried: 6000 });
    assert.equal(read('exhaustive', 'status'), 'Finished without finding the key');
    assert.match(textOf('announce'), /finished without finding the key/);
    advance(200); // with nothing running, the timer is cleared
  });

  await t.test('reset clears finished searches quietly', async () => {
    $('reset').click();
    await loaded(128);
    assert.equal(textOf('announce'), '');
    assert.equal(read('sparse', 'status'), 'Waiting');
  });

  await t.test('reset says so when it stops running searches', async () => {
    const workers = startSearches();
    $('reset').click();
    assert.equal(textOf('announce'), 'Searches stopped and reset.');
    assert.ok(workers.every((worker) => worker.terminated));
    await loaded(128);
  });

  await t.test('reports errors from a worker', () => {
    const [sparse, exhaustive] = startSearches();
    sparse.send('error', { message: 'out of luck' });
    assert.equal(read('sparse', 'status'), 'Error: out of luck');
    exhaustive.onerror({ message: 'worker crashed' });
    assert.equal(read('exhaustive', 'status'), 'Error: worker crashed');
    assert.match(textOf('announce'), /error\. worker crashed/);
  });

  await t.test('switches to 256-bit keys, with enormous countdowns', async () => {
    document.querySelector('input[value="256"]').click();
    await loaded(256);
    assert.match(textOf('answers'), /about 175 million/);
    assert.match(textOf('answers'), /2¹²⁸/);
    assert.equal(read('sparse', 'title'), 'Clue: only 4 of the 256 switches are on');

    const [sparse, exhaustive] = startSearches();
    sparse.send('progress', { tried: 1000000 });
    exhaustive.send('progress', { tried: 1 });
    advance(4000);
    assert.match(read('exhaustive', 'estimate'), /times the age of the universe/);
    const years = panel('exhaustive').querySelector('.unit-years');
    assert.match(years.firstChild.textContent, /^about \d\.\d × 10/);
    assert.equal(years.lastChild.textContent, 'years, plus:');
  });

  await t.test('only the newest of two quick resets is used', async () => {
    $('reset').click();
    $('reset').click();
    await loaded(256);
    assert.equal(document.querySelectorAll('.panel').length, 2);
  });

  await t.test('shows how long decryption with the key takes on a slower computer', async () => {
    // Each reading of the pretend clock now moves it on by at least one second,
    // so decrypting 200 times seems to take at least 5 thousandths of a second each.
    clockStep = 1000;
    $('with-key-time').textContent = ''; // so that only a new measurement can satisfy the test
    $('reset').click();
    await waitFor(() => /about [\d.]+ thousandths/.test(textOf('with-key-time')), 'the timing');
    // Other code may read the clock too, so only the smallest possible value is certain.
    assert.ok(Number(textOf('with-key-time').match(/about ([\d.]+)/)[1]) >= 5);
    clockStep = 0;
  });

  await t.test('says so if setting up again fails', async () => {
    t.mock.method(crypto.subtle, 'importKey', async () => { throw new Error('AES unavailable'); });
    $('reset').click();
    await waitFor(() => !$('page-error').hidden, 'the error message');
    assert.equal(textOf('page-error'), 'AES unavailable');
  });
});
