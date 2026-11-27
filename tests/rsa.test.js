'use strict';

/* Tests for the RSA example on the public key page (public.html and rsa.js). */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, enter, textOf } = require('./helpers');

const rsa = loadScript('rsa.js'); // no page yet, so only the functions load

const OFFERED = rsa.primesUpTo(997).filter((prime) => prime >= 11);
const CHARACTER_CODES = Array.from({ length: 95 }, (_, i) => i + 32);

test('primes are recognised', () => {
  assert.equal(rsa.isPrime(1), false);
  assert.equal(rsa.isPrime(2), true);
  assert.equal(rsa.isPrime(49), false);
  assert.deepEqual(rsa.primesUpTo(20), [2, 3, 5, 7, 11, 13, 17, 19]);
});

test('the small math helpers work', () => {
  assert.equal(rsa.gcd(3120, 17), 1);
  assert.equal(rsa.powerRemainder(65, 17, 3233), 2790);
  assert.equal(rsa.inverse(17, 3120), 2753);
});

test('the classic example uses the classic keys', () => {
  assert.deepEqual(rsa.makeKeys(61, 53), { n: 3233, m: 3120, e: 17, d: 2753 });
});

test('primes that are too small give no keys', () => {
  assert.equal(rsa.makeKeys(2, 3), null);
});

test('for every offered pair, the private key decrypts, and repeating the public key does not', () => {
  for (const p of OFFERED) {
    for (const q of OFFERED) {
      if (p >= q) continue;
      const { n, e, d } = rsa.makeKeys(p, q);
      let publicKeyUndoesEverything = true;
      for (const code of CHARACTER_CODES) {
        const encrypted = rsa.powerRemainder(code, e, n);
        assert.equal(rsa.powerRemainder(encrypted, d, n), code, `${p} × ${q}`);
        if (rsa.powerRemainder(encrypted, e, n) !== code) publicKeyUndoesEverything = false;
      }
      assert.equal(publicKeyUndoesEverything, false, `${p} × ${q}`);
    }
  }
});

test('factoring by trial finds the primes and counts the tries', () => {
  assert.deepEqual(rsa.factorByTrial(3233, rsa.primesUpTo(997)), { p: 53, q: 61, tries: 16 });
  assert.equal(rsa.factorByTrial(3233, [2, 3]), null);
});

test('only simple text is accepted', () => {
  assert.equal(rsa.isSimpleText('hi there'), true);
  assert.equal(rsa.isSimpleText(''), false);
});

/**
 * The known weakness of this toy, using ONLY the public key: encrypt every
 * allowed character, then look each encrypted number up.
 */
function readWithoutPrivateKey(encrypted, { n, e }) {
  const lookup = new Map(CHARACTER_CODES.map((code) =>
    [rsa.powerRemainder(code, e, n), String.fromCharCode(code)]));
  return encrypted.map((number) => lookup.get(number)).join('');
}

test('the toy can be read with the public key alone, and the page says so', () => {
  const message = 'Meet at 9!';
  for (const [p, q] of [[61, 53], [997, 991]]) {
    const { n, e } = rsa.makeKeys(p, q);
    const encrypted = Array.from(message, (c) => rsa.powerRemainder(c.charCodeAt(0), e, n));
    assert.equal(readWithoutPrivateKey(encrypted, { n, e }), message);
  }
  loadPage('public.html');
  const warning = textOf('toy-limit').replace(/\s+/g, ' ');
  assert.match(warning, /not safe, even with huge primes/);
  assert.match(warning, /without the private key or any factoring/);
});

test('the page encrypts, decrypts and finds the primes', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  loadPage('public.html');
  rsa.setUpRsaPage();
  const choose = (id, prime) => enter(id, String(prime), 'change');
  const click = (id) => document.getElementById(id).click();

  assert.equal(textOf('rsa-product'), '61 × 53 = 3,233');
  assert.equal(textOf('rsa-unlocked'), 'secret');
  assert.equal(document.querySelectorAll('#rsa-steps li').length, 17);

  enter('rsa-word', 'a b');
  assert.equal(textOf('rsa-unlocked'), 'a b');
  assert.match(textOf('rsa-table'), /\(space\)/);

  enter('rsa-word', 'é');
  assert.equal(document.getElementById('rsa-word-error').hidden, false);
  assert.equal(document.getElementById('rsa-lock-output').hidden, true);

  click('rsa-find');
  assert.equal(document.getElementById('rsa-find').disabled, true);
  t.mock.timers.tick(125);
  assert.equal(textOf('rsa-progress'), 'Try 1: 3,233 ÷ 2 leaves a remainder.');
  t.mock.timers.tick(125 * 20);
  assert.equal(textOf('rsa-progress'), 'Try 16: 3,233 ÷ 53 = 61, with nothing left over.');
  assert.match(textOf('rsa-found'), /^Found 53 and 61 after 16 tries/);
  assert.equal(document.getElementById('rsa-find').disabled, false);

  // Changing a prime stops a search that is under way.
  click('rsa-find');
  choose('prime-a', 67);
  t.mock.timers.tick(5000);
  assert.equal(textOf('rsa-progress'), 'Not started.');

  choose('prime-b', 67);
  assert.equal(document.getElementById('rsa-same-error').hidden, false);
  assert.equal(document.getElementById('rsa-output').hidden, true);

  click('rsa-restore');
  assert.equal(textOf('rsa-product'), '61 × 53 = 3,233');
});

test('a browser sets the page up as soon as the script loads', () => {
  loadPage('public.html');
  delete require.cache[require.resolve('../rsa.js')];
  loadScript('rsa.js');
  assert.equal(textOf('rsa-unlocked'), 'secret');
});
