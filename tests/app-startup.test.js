'use strict';

/* What the AES page does if encryption fails while it is first loading. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, waitFor, textOf } = require('./helpers');

test('a failure during the first setup is shown on the page', async (t) => {
  loadPage('aes.html');
  globalThis.searchCore = loadScript('search.js').searchCore;
  t.mock.method(crypto.subtle, 'importKey', async () => { throw new Error('AES unavailable'); });
  loadScript('app.js');
  await waitFor(() => !document.getElementById('page-error').hidden, 'the error message');
  assert.equal(textOf('page-error'), 'AES unavailable');
});
