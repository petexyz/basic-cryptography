'use strict';

/*
 * The two key searches. Every guess is tested with the browser's built-in
 * AES (Web Crypto API).
 *
 * searchCore() must stay self-contained (no outside variables): the page turns
 * its source text into a Web Worker, so that it also works when aes.html is
 * opened straight from disk.
 */
function searchCore() {
  const BLOCK_BYTES = 16;
  const BATCH = 256;
  const REPORT_MS = 150;

  // AES-CTR encryption and decryption are the same operation.
  async function aesCtr(keyBytes, iv, data) {
    const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-CTR', false, ['decrypt']);
    const out = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: iv, length: 64 }, key, data);
    return new Uint8Array(out);
  }

  function sameBytes(a, b) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  // keyBytes is 16 for AES-128 and 32 for AES-256.
  function keyFromBitPositions(positions, keyBytes) {
    const key = new Uint8Array(keyBytes);
    for (const p of positions) key[p >> 3] |= 0x80 >> (p & 7);
    return key;
  }

  // Advance to the next way of choosing positions.length items out of n.
  function nextCombination(positions, n) {
    const w = positions.length;
    let i = w - 1;
    while (i >= 0 && positions[i] === n - w + i) i--;
    if (i < 0) return false;
    positions[i]++;
    for (let j = i + 1; j < w; j++) positions[j] = positions[j - 1] + 1;
    return true;
  }

  // Count upward by one, like an odometer.
  function incrementKey(key) {
    for (let i = key.length - 1; i >= 0; i--) {
      key[i] = (key[i] + 1) & 0xff;
      if (key[i] !== 0) return true;
    }
    return false;
  }

  // Candidate keys when exactly `weight` of the key's bits are 1.
  function sparseKeys(weight, keyBytes) {
    const positions = Array.from({ length: weight }, (_, i) => i);
    let more = true;
    return () => {
      if (!more) return null;
      const key = keyFromBitPositions(positions, keyBytes);
      more = nextCombination(positions, keyBytes * 8);
      return key;
    };
  }

  // Every key that begins with knownStart: count through all the remaining bytes.
  function allKeys(keyBytes, knownStart = new Uint8Array(0)) {
    const counter = new Uint8Array(keyBytes);
    counter.set(knownStart);
    const unknown = counter.subarray(knownStart.length);
    let more = true;
    return () => {
      if (!more) return null;
      const key = counter.slice();
      more = incrementKey(unknown);
      return key;
    };
  }

  /*
   * Try keys until one turns the first ciphertext block into the known opening
   * text. It is given only public material: never the secret key.
   */
  async function bruteForce({ nextKey, iv, cipherBlock, knownBlock, report, reportMs = REPORT_MS }) {
    let tried = 0;
    let lastReport = Date.now();
    for (;;) {
      const keys = [];
      for (let k; keys.length < BATCH && (k = nextKey()); ) keys.push(k);
      if (keys.length === 0) return { found: false, tried };

      const outputs = await Promise.all(keys.map((k) => aesCtr(k, iv, cipherBlock)));
      const hit = outputs.findIndex((out) => sameBytes(out, knownBlock));
      if (hit >= 0) {
        return { found: true, tried: tried + hit + 1, key: keys[hit] };
      }
      tried += keys.length;

      if (Date.now() - lastReport >= reportMs) {
        lastReport = Date.now();
        report({ tried, key: keys[keys.length - 1] });
      }
    }
  }

  return {
    BLOCK_BYTES, aesCtr, sameBytes, keyFromBitPositions, nextCombination,
    incrementKey, sparseKeys, allKeys, bruteForce,
  };
}

/**
 * Runs inside each Web Worker: waits for a search job, then posts 'progress',
 * 'done' or 'error' messages back to the page. `core` is searchCore()'s result.
 */
function workerMain(core) {
  self.onmessage = async ({ data }) => {
    const post = (type, body) => self.postMessage({ type, ...body });
    try {
      const result = await core.bruteForce({
        nextKey: data.mode === 'sparse'
          ? core.sparseKeys(data.weight, data.keyBytes)
          : core.allKeys(data.keyBytes, data.knownStart),
        iv: data.iv,
        cipherBlock: data.cipherBlock,
        knownBlock: data.knownBlock,
        report: (p) => post('progress', p),
      });
      post('done', result);
    } catch (err) {
      post('error', { message: String((err && err.message) || err) });
    }
  };
}

// Node (the unit tests) loads these; in a browser they are ordinary globals.
if (typeof module !== 'undefined') module.exports = { searchCore, workerMain };
