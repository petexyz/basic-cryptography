'use strict';

/* What the AES page does in a browser without Web Crypto. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, textOf } = require('./helpers');

test('a browser without AES gets an explanation', () => {
  loadPage('aes.html', { withCrypto: false });
  globalThis.searchCore = loadScript('search.js').searchCore;
  loadScript('app.js');
  assert.match(textOf('page-error'), /does not offer AES/);
  assert.equal(document.getElementById('start').disabled, true);
});
