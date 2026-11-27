'use strict';

/* Tests for the key searches (search.js). */

const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('node:crypto');
const vm = require('node:vm');
const { loadScript } = require('./helpers');

const { searchCore, workerMain } = loadScript('search.js');
const core = searchCore();

const random = (length) => new Uint8Array(nodeCrypto.randomBytes(length));
const KNOWN_TEXT = new TextEncoder().encode('Four score and s');

/** Encrypt the known opening text, as the page does. */
async function lock(key) {
  const iv = random(core.BLOCK_BYTES);
  return { iv, cipherBlock: await core.aesCtr(key, iv, KNOWN_TEXT), knownBlock: KNOWN_TEXT };
}

test('AES matches Node’s own implementation at both key lengths', async () => {
  for (const keyBytes of [16, 32]) {
    const key = random(keyBytes);
    // Start the counter low so that the two libraries' counter widths cannot differ.
    const iv = new Uint8Array(16);
    iv.set(random(8));
    const data = random(100);
    const reference = nodeCrypto.createCipheriv(`aes-${keyBytes * 8}-ctr`, key, iv);
    assert.deepEqual(await core.aesCtr(key, iv, data), new Uint8Array(reference.update(data)));
  }
});

test('sameBytes compares both length and content', () => {
  assert.equal(core.sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2)), true);
  assert.equal(core.sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 3)), false);
  assert.equal(core.sameBytes(Uint8Array.of(1), Uint8Array.of(1, 2)), false);
});

test('keyFromBitPositions counts bits from the left', () => {
  const key = core.keyFromBitPositions([0, 7, 8, 127], 16);
  assert.equal(key[0], 0x81);
  assert.equal(key[1], 0x80);
  assert.equal(key[15], 0x01);
});

test('nextCombination visits every choice once, then stops', () => {
  const positions = [0, 1];
  const seen = [positions.join()];
  while (core.nextCombination(positions, 4)) seen.push(positions.join());
  assert.deepEqual(seen, ['0,1', '0,2', '0,3', '1,2', '1,3', '2,3']);
});

test('incrementKey counts upward with carrying, and reports overflow', () => {
  const key = Uint8Array.of(0, 255);
  assert.equal(core.incrementKey(key), true);
  assert.deepEqual(key, Uint8Array.of(1, 0));
  assert.equal(core.incrementKey(Uint8Array.of(255, 255)), false);
});

test('sparseKeys runs out after all choices', () => {
  const next = core.sparseKeys(7, 1); // 7 ones among 8 bits: 8 ways
  let count = 0;
  while (next()) count++;
  assert.equal(count, 8);
});

test('allKeys keeps the known start and tries every ending', () => {
  const next = core.allKeys(3, Uint8Array.of(9, 8));
  const keys = [];
  for (let key = next(); key; key = next()) keys.push(key);
  assert.equal(keys.length, 256);
  assert.ok(keys.every((key) => key[0] === 9 && key[1] === 8));
});

test('allKeys without a known start begins at zero', () => {
  assert.deepEqual(core.allKeys(2)(), Uint8Array.of(0, 0));
});

for (const keyBytes of [16, 32]) {
  test(`both searches find an AES-${keyBytes * 8} key`, async () => {
    const sparseKey = core.keyFromBitPositions([0, 1, 5, 90], keyBytes);
    const sparse = await core.bruteForce({
      nextKey: core.sparseKeys(4, keyBytes), ...(await lock(sparseKey)), report: () => {},
    });
    assert.equal(sparse.found, true);
    assert.deepEqual(sparse.key, sparseKey);

    const halfKey = random(keyBytes);
    // A small unknown half, so that the search can finish during a test.
    halfKey.fill(0, keyBytes / 2);
    halfKey[keyBytes - 1] = 200;
    halfKey[keyBytes - 2] = 2;
    const half = await core.bruteForce({
      nextKey: core.allKeys(keyBytes, halfKey.slice(0, keyBytes / 2)), ...(await lock(halfKey)), report: () => {},
    });
    assert.equal(half.found, true);
    assert.deepEqual(half.key, halfKey);
    assert.equal(half.tried, 2 * 256 + 200 + 1);
  });
}

test('bruteForce reports progress, and says when it runs out of keys', async () => {
  const reports = [];
  const result = await core.bruteForce({
    nextKey: core.allKeys(16, new Uint8Array(14)), // 65,536 keys, none correct
    ...(await lock(new Uint8Array(16).fill(7))),
    report: (progress) => reports.push(progress.tried),
    reportMs: 0,
  });
  assert.deepEqual(result, { found: false, tried: 65536 });
  assert.equal(reports.at(-1), 65536);
});

/** Run one job through the worker code and collect what it posts back. */
async function runWorker(job, workerCore = core) {
  const messages = [];
  globalThis.self = { postMessage: (message) => messages.push(message) };
  workerMain(workerCore);
  await globalThis.self.onmessage({ data: job });
  delete globalThis.self;
  return messages;
}

test('the worker runs the polynomial search', async () => {
  const key = core.keyFromBitPositions([0, 1, 2, 9], 16);
  const messages = await runWorker({ mode: 'sparse', keyBytes: 16, weight: 4, ...(await lock(key)) });
  assert.equal(messages.at(-1).type, 'done');
  assert.deepEqual(messages.at(-1).key, key);
});

test('the worker runs the half-key search from the leaked half only', async () => {
  const key = new Uint8Array(16).fill(3, 0, 8);
  key[15] = 5;
  const job = { mode: 'exhaustive', keyBytes: 16, knownStart: key.slice(0, 8), ...(await lock(key)) };
  const messages = await runWorker(job);
  assert.deepEqual(messages.at(-1).key, key);
});

test('the worker passes progress along', async () => {
  const slowCore = {
    ...core,
    bruteForce: async ({ report }) => {
      report({ tried: 10 });
      return { found: false, tried: 20 };
    },
  };
  const messages = await runWorker({ mode: 'sparse', keyBytes: 16, weight: 4 }, slowCore);
  assert.deepEqual(messages.map((message) => message.type), ['progress', 'done']);
});

test('the worker reports errors, with or without an Error object', async () => {
  for (const thrown of [new Error('broken'), 'broken']) {
    const failingCore = { ...core, bruteForce: async () => { throw thrown; } };
    const messages = await runWorker({ mode: 'sparse', keyBytes: 16, weight: 4 }, failingCore);
    assert.deepEqual(messages, [{ type: 'error', message: 'broken' }]);
  }
});

test('the worker source built by the page is self-contained', () => {
  // The page turns these two functions into text, so they must not rely on anything else in the file.
  const sandbox = { self: {} };
  vm.runInNewContext(`(${workerMain})((${searchCore})());`, sandbox);
  assert.equal(typeof sandbox.self.onmessage, 'function');
});
