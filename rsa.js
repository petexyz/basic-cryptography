'use strict';

/*
 * The hands-on RSA example on the public key page (public.html).
 *
 * This is a teaching version with very small primes. It is NOT secure.
 * Do not use it to protect anything.
 *
 * The first half is plain math with no page access, so it is easy to test.
 * The second half connects that math to the page.
 */

const LARGEST_PRIME_OFFERED = 997;
// Every character code we accept is below 127. The smallest product we offer,
// 11 × 13 = 143, is therefore big enough to hold any one character.
const SMALLEST_PRIME_OFFERED = 11;
const TRIES_PER_SECOND = 8; // slow enough to watch

// ---------------------------------------------------------------------------
// Math
// ---------------------------------------------------------------------------

/** True if n can be divided evenly only by 1 and itself (and is above 1). */
function isPrime(n) {
  if (n < 2) return false;
  for (let divisor = 2; divisor * divisor <= n; divisor++) {
    if (n % divisor === 0) return false;
  }
  return true;
}

/** Every prime from 2 up to and including max. */
function primesUpTo(max) {
  const numbers = Array.from({ length: max + 1 }, (_, i) => i);
  return numbers.filter(isPrime);
}

/** The greatest common divisor: the largest number that divides both a and b. */
function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Multiply `base` by itself until it has been used `power` times, keeping only
 * the remainder after dividing by n.
 *
 * This uses the "repeated squaring" shortcut. It gives the same answer as doing
 * one multiplication at a time, in far fewer steps.
 */
function powerRemainder(base, power, n) {
  let result = 1;
  let square = base % n;
  for (let remaining = power; remaining > 0; remaining = Math.floor(remaining / 2)) {
    if (remaining % 2 === 1) result = (result * square) % n;
    square = (square * square) % n;
  }
  return result;
}

/**
 * The number d for which e × d leaves remainder 1 when divided by m.
 * Uses the extended Euclidean algorithm. e and m must share no factor.
 */
function inverse(e, m) {
  let [previousRemainder, remainder] = [e, m];
  let [previousFactor, factor] = [1, 0];
  while (remainder !== 0) {
    const quotient = Math.floor(previousRemainder / remainder);
    [previousRemainder, remainder] = [remainder, previousRemainder - quotient * remainder];
    [previousFactor, factor] = [factor, previousFactor - quotient * factor];
  }
  // The raw result can be negative, so bring it into the range 0 to m − 1.
  return ((previousFactor % m) + m) % m;
}

/**
 * True if using the public number twice would return every message, which would
 * mean the public key could also decrypt. With tiny primes this really can
 * happen, so such public numbers must be rejected.
 */
function publicKeyAlsoDecrypts(e, p, q) {
  // The smallest number that both (p − 1) and (q − 1) divide into.
  const cycle = ((p - 1) * (q - 1)) / gcd(p - 1, q - 1);
  return (e * e - 1) % cycle === 0;
}

/**
 * Build a toy key pair from two different primes.
 * Returns { n, m, e, d }: the product, (p − 1)(q − 1), the public number and the
 * private number. Returns null if the primes are too small to make a usable pair.
 */
function makeKeys(p, q) {
  const n = p * q;
  const m = (p - 1) * (q - 1);
  // 17 comes first because it is the usual choice in classroom examples.
  const candidates = [17, 7, 11, 13, 5, 3, 19, 23, 29, 31, 37, 41, 43, 47];
  for (const e of candidates) {
    const usable = e < m && gcd(e, m) === 1 && !publicKeyAlsoDecrypts(e, p, q);
    if (usable) return { n, m, e, d: inverse(e, m) };
  }
  return null;
}

/**
 * Break a toy key the slow, simple way: divide by each prime in turn until one
 * goes in evenly. Returns { p, q, tries }, or null if none of `primes` does.
 */
function factorByTrial(n, primes) {
  for (let i = 0; i < primes.length; i++) {
    if (n % primes[i] === 0) return { p: primes[i], q: n / primes[i], tries: i + 1 };
  }
  return null;
}

/** True for visible English (ASCII) characters and spaces, at least one. */
function isSimpleText(text) {
  return /^[ -~]+$/.test(text);
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Connect the math above to the controls on public.html. */
function setUpRsaPage() {
  const $ = (id) => document.getElementById(id);
  const withCommas = (number) => number.toLocaleString('en-US');
  const visible = (character) => (character === ' ' ? '(space)' : character);
  const primes = primesUpTo(LARGEST_PRIME_OFFERED);
  let searchTimer = null;

  const chosenPrimes = () => [Number($('prime-a').value), Number($('prime-b').value)];
  const currentKeys = () => makeKeys(...chosenPrimes());

  const stopSearch = () => {
    clearInterval(searchTimer);
    searchTimer = null;
  };

  /** Build a table row from a list of cell values. */
  const tableRow = (cells) => {
    const row = document.createElement('tr');
    for (const textContent of cells) {
      row.append(Object.assign(document.createElement('td'), { textContent }));
    }
    return row;
  };

  /** List each multiplication used to encrypt one character's number. */
  const renderSteps = (number, keys) => {
    let value = number;
    const steps = [`Start with ${value}.`];
    for (let used = 2; used <= keys.e; used++) {
      const product = value * number;
      value = product % keys.n;
      steps.push(`${withCommas(product / number)} × ${number} = ${withCommas(product)}; ` +
        `after dividing by ${withCommas(keys.n)}, the remainder is ${withCommas(value)}.`);
    }
    $('rsa-steps').replaceChildren(...steps.map((textContent) =>
      Object.assign(document.createElement('li'), { textContent })));
  };

  /** Encrypt the typed word and show each stage. */
  const renderWord = (keys) => {
    const word = $('rsa-word').value;
    const valid = isSimpleText(word);
    $('rsa-word-error').hidden = valid;
    $('rsa-lock-output').hidden = !valid;
    if (!valid) return;

    const characters = Array.from(word);
    const numbers = characters.map((c) => c.charCodeAt(0));
    const encrypted = numbers.map((x) => powerRemainder(x, keys.e, keys.n));
    const decrypted = encrypted.map((x) => powerRemainder(x, keys.d, keys.n));

    $('rsa-table').tBodies[0].replaceChildren(...characters.map((c, i) =>
      tableRow([visible(c), numbers[i], encrypted[i], decrypted[i],
        visible(String.fromCharCode(decrypted[i]))])));
    $('rsa-locked').textContent = encrypted.join(' ');
    $('rsa-unlocked').textContent = String.fromCharCode(...decrypted);
    renderSteps(numbers[0], keys);
  };

  /** Redraw everything after the primes change. */
  const render = () => {
    stopSearch();
    const [p, q] = chosenPrimes();
    const same = p === q;
    $('rsa-same-error').hidden = !same;
    $('rsa-output').hidden = same;
    if (same) return;

    const keys = makeKeys(p, q);
    $('rsa-product').textContent = `${p} × ${q} = ${withCommas(keys.n)}`;
    $('rsa-count').textContent = `(${p} − 1) × (${q} − 1) = ${withCommas(keys.m)}`;
    $('rsa-e').textContent = keys.e;
    $('rsa-d').textContent = withCommas(keys.d);
    $('rsa-private-check').textContent =
      `${keys.e} × ${withCommas(keys.d)} = ${withCommas(keys.e * keys.d)}, ` +
      `which leaves remainder 1 when divided by ${withCommas(keys.m)}.`;
    $('rsa-public').textContent = `${withCommas(keys.n)} and ${keys.e}`;
    $('rsa-private').textContent = `${withCommas(keys.n)} and ${withCommas(keys.d)}`;
    $('rsa-progress').textContent = 'Not started.';
    $('rsa-found').textContent = '';
    $('rsa-find').disabled = false;
    renderWord(keys);
  };

  /** Animate the code-breaker, who is given only the public key. */
  const search = () => {
    stopSearch();
    const { n, e, d } = currentKeys();
    const answer = factorByTrial(n, primes);
    let tries = 0;
    $('rsa-find').disabled = true;
    $('rsa-found').textContent = '';

    searchTimer = setInterval(() => {
      const divisor = primes[tries];
      tries++;
      const done = tries === answer.tries;
      const outcome = done ? `= ${answer.q}, with nothing left over.` : 'leaves a remainder.';
      $('rsa-progress').textContent = `Try ${tries}: ${withCommas(n)} ÷ ${divisor} ${outcome}`;
      if (!done) return;

      stopSearch();
      $('rsa-find').disabled = false;
      $('rsa-found').textContent =
        `Found ${answer.p} and ${answer.q} after ${tries} tries. ` +
        `Using the public number ${e}, the code-breaker can now work out the private number, ` +
        `${withCommas(d)}, and decrypt the message.`;
    }, 1000 / TRIES_PER_SECOND);
  };

  const restoreExample = () => {
    $('prime-a').value = '61';
    $('prime-b').value = '53';
    $('rsa-word').value = 'secret';
    render();
  };

  for (const id of ['prime-a', 'prime-b']) {
    const offered = primes.filter((prime) => prime >= SMALLEST_PRIME_OFFERED);
    $(id).replaceChildren(...offered.map((prime) => new Option(prime, prime)));
  }
  $('prime-a').addEventListener('change', render);
  $('prime-b').addEventListener('change', render);
  $('rsa-word').addEventListener('input', () => renderWord(currentKeys()));
  $('rsa-find').addEventListener('click', search);
  $('rsa-restore').addEventListener('click', restoreExample);
  restoreExample();
}

// Node (the unit tests) loads the functions; a browser sets up the page.
if (typeof module !== 'undefined') {
  module.exports = {
    isPrime, primesUpTo, gcd, powerRemainder, inverse, publicKeyAlsoDecrypts,
    makeKeys, factorByTrial, isSimpleText, setUpRsaPage,
  };
}

if (typeof document !== 'undefined') setUpRsaPage();
