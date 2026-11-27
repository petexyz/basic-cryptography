'use strict';

/* Tests for the connection simulator (ssl.html and ssl.js). */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, waitFor, enter, textOf } = require('./helpers');

const ssl = loadScript('ssl.js'); // no page yet, so only the functions load

const failedChecks = (steps) => steps.flatMap((step) =>
  step.checks.filter((check) => !check.ok).map((check) => check.label));

test('byte helpers join and shorten', () => {
  assert.deepEqual(ssl.join(Uint8Array.of(1), Uint8Array.of(2, 3)), Uint8Array.of(1, 2, 3));
  assert.equal(ssl.shortHex(Uint8Array.of(10, 255)), '0aff');
  assert.equal(ssl.shortHex(new Uint8Array(21)), `${'00'.repeat(20)}… (21 bytes)`);
});

test('decryption rejects changed data', async () => {
  const key = await ssl.deriveKey(new Uint8Array(32), new Uint8Array(32), 'test');
  const sealed = await ssl.seal(key, Uint8Array.of(1, 2, 3));
  assert.deepEqual(await ssl.unseal(key, sealed), Uint8Array.of(1, 2, 3));
  sealed[0] ^= 1;
  assert.equal(await ssl.unseal(key, sealed), null);
});

test('a normal connection passes every check', async () => {
  const steps = await ssl.simulate('normal');
  assert.equal(steps.length, 8);
  assert.deepEqual(failedChecks(steps), []);
  assert.ok(!steps.some((step) => step.stop));
  assert.match(steps.at(-1).text, /Balance: 100 pretend dollars/);
});

for (const [scenario, stepCount, failure] of [
  ['fake-cert', 6, 'A trusted authority signed the certificate'],
  ['copied-cert', 6, 'The sender holds the matching private key'],
  ['tamper', 8, 'The data arrived unchanged'],
]) {
  test(`the ${scenario} attack is stopped for the right reason`, async () => {
    const steps = await ssl.simulate(scenario);
    assert.equal(steps.length, stepCount);
    assert.deepEqual(failedChecks(steps), [failure]);
    assert.equal(steps.at(-1).stop, true);
  });
}

test('the password is never sent in the clear, or at all to an impostor', async () => {
  for (const scenario of ['normal', 'tamper', 'fake-cert', 'copied-cert']) {
    const steps = await ssl.simulate(scenario);
    const onTheNetwork = JSON.stringify(steps.map((step) => step.wire));
    assert.doesNotMatch(onTheNetwork, /made-up-password/);
    if (scenario.endsWith('cert')) assert.doesNotMatch(JSON.stringify(steps), /made-up-password/);
  }
});

test('both sides of the small-number agreement always match', () => {
  assert.equal(ssl.powerRemainder(5, 6, 23), 8);
  for (let a = 2; a <= 21; a++) {
    for (let b = 2; b <= 21; b++) {
      const shared = ssl.powerRemainder(ssl.powerRemainder(5, b, 23), a, 23);
      assert.equal(shared, ssl.powerRemainder(ssl.powerRemainder(5, a, 23), b, 23));
    }
  }
});

test('the page steps through each scenario', async (t) => {
  loadPage('ssl.html');
  ssl.setUpSslPage();
  const $ = (id) => document.getElementById(id);
  const cards = () => document.querySelectorAll('#steps > li').length;
  const ready = () => waitFor(() => cards() === 1 && !$('next').disabled, 'a new connection');
  const choose = (value) => document.querySelector(`input[value="${value}"]`).click();
  await ready();

  assert.equal(textOf('share-a'), '8');
  enter('secret-a', '2', 'change');
  assert.equal(textOf('share-a'), '2');

  $('next').click();
  assert.equal(cards(), 2);
  assert.match(textOf('progress'), /^Showing: 1\. Your browser says hello/);
  $('all').click();
  assert.equal(cards(), 8);
  assert.match(textOf('progress'), /^Finished/);
  assert.equal($('next').disabled, true);
  // Even if the button were pressed again, nothing more would be added.
  $('next').disabled = false;
  $('next').click();
  assert.equal(cards(), 8);

  choose('copied-cert');
  await ready();
  $('all').click();
  assert.equal(textOf('progress'), 'Connection stopped.');
  assert.match(textOf('steps'), /✗ Failed: The sender holds the matching private key/);

  // Two quick restarts: only the newer one is shown.
  $('restart').click();
  $('restart').click();
  await ready();
  assert.equal(cards(), 1);

  // If the browser's encryption fails, the page says so.
  t.mock.method(crypto.subtle, 'generateKey', async () => { throw new Error('no keys today'); });
  $('restart').click();
  await waitFor(() => !$('sim-error').hidden, 'the error message');
  assert.equal(textOf('sim-error'), 'no keys today');
});

test('a browser without encryption tools gets an explanation', () => {
  loadPage('ssl.html', { withCrypto: false });
  delete require.cache[require.resolve('../ssl.js')];
  loadScript('ssl.js'); // a browser sets the page up as soon as the script loads
  assert.match(textOf('sim-error'), /does not offer the encryption tools/);
  assert.equal(document.getElementById('next').disabled, true);
});
