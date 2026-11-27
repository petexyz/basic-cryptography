'use strict';

/* Tests for the basics page (index.html and basics.js). */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, loadScript, enter, textOf } = require('./helpers');

const basics = loadScript('basics.js'); // no page yet, so only the functions load

const asHex = (bytes) => bytes.map(basics.toHex).join(' ');
const cellsOf = (selector) => Array.from(document.querySelectorAll(selector), (row) =>
  Array.from(row.cells, (cell) => cell.textContent));

test('bytes are shown in binary and hex', () => {
  assert.deepEqual(basics.toBytes('s!'), [115, 33]);
  assert.equal(basics.toBinary(115), '01110011');
  assert.equal(basics.toHex(10), '0A');
});

test('“secret” with key “KEY” encrypts to the published example, and back', () => {
  const values = basics.encryptWord('secret', 'KEY');
  assert.equal(asHex(values.encrypted), '38 20 3A 39 20 2D');
  assert.deepEqual(values.decrypted, basics.toBytes('secret'));
});

test('only visible characters and spaces are accepted, and spaces are named', () => {
  assert.equal(basics.isSimpleText('A b!'), true);
  assert.equal(basics.isSimpleText(''), false);
  assert.equal(basics.isSimpleText('é'), false);
  assert.equal(basics.showCharacter(' '), '(space)');
  assert.equal(basics.showCharacter('a'), 'a');
});

test('the page shows the example, follows typing, rejects bad input and restores', () => {
  loadPage('index.html');
  basics.setUpBasicsPage();
  const restore = () => document.getElementById('restore').click();
  restore();

  assert.equal(textOf('cipher'), '38 20 3A 39 20 2D');
  assert.equal(textOf('decrypted'), 'secret');
  assert.match(textOf('decrypt-verdict'), /the whole word comes back/);

  // Eight switches, one per row, under one row of headings.
  const switches = cellsOf('#switches tr');
  assert.equal(switches.length, 9);
  assert.deepEqual(switches[2], ['2', 'on', 'on', 'flip', 'off', 'on']);
  assert.equal(cellsOf('#hex-table tr').length, 4);

  // Until the visitor types in it, the decryption key follows the encryption key.
  enter('word', 'a b');
  enter('key', 'LONGKEY');
  assert.equal(document.getElementById('unlock-key').value, 'LONGKEY');
  assert.equal(textOf('decrypted'), 'a b');

  // Once they do, it stays as they typed it.
  restore();
  enter('unlock-key', 'KEZ');
  enter('word', 'secrets');
  assert.equal(document.getElementById('unlock-key').value, 'KEZ');
  assert.match(textOf('decrypt-verdict'), /^Wrong key: 5 of 7 characters match/);

  enter('word', 'é');
  assert.equal(document.getElementById('input-error').hidden, false);
  assert.match(textOf('input-error'), /Enter both a word and a key/);
  assert.ok([...document.querySelectorAll('.needs-input')].every((section) => section.hidden));

  restore();
  assert.equal(document.getElementById('unlock-key').value, 'KEY');
  assert.equal(document.getElementById('input-error').hidden, true);
  assert.ok([...document.querySelectorAll('.needs-input')].every((section) => !section.hidden));

  // An unusable decryption key must not hide the box needed to correct it.
  enter('unlock-key', '');
  assert.equal(textOf('decrypted'), '');
  assert.match(textOf('decrypt-verdict'), /^Type a key to decrypt with/);
  assert.ok([...document.querySelectorAll('.needs-input')].every((section) => !section.hidden));
});

test('changing one key letter spoils only the places where that letter is used', () => {
  const { encrypted } = basics.encryptWord('secret', 'KEY');
  assert.deepEqual(basics.decryptWord(encrypted, 'secret', 'KEY'), { text: 'secret', matches: 6 });
  const partly = basics.decryptWord(encrypted, 'secret', 'KEZ');
  assert.equal(partly.matches, 4);
  assert.equal(partly.text[0] + partly.text[1] + partly.text[3] + partly.text[4], 'sere');
  assert.match(basics.describeDecryption(partly, 'secret', 'KEY', 'KEZ'), /With AES, even a nearly right key/);
});

test('results that cannot be shown appear as dots', () => {
  // XOR of a lower-case letter with another is always below 32, so it cannot be shown.
  assert.equal(basics.decryptWord(basics.toBytes('aaaaaa'), 'secret', 'a').text, '······');
});

test('a key that differs only in capitals is explained, not called partly right', () => {
  const { encrypted } = basics.encryptWord('secret', 'KEY');
  const result = basics.decryptWord(encrypted, 'secret', 'key');
  assert.deepEqual(result, { text: 'SECRET', matches: 0 });
  const explanation = basics.describeDecryption(result, 'secret', 'KEY', 'key');
  assert.match(explanation, /^Only the capitals differ/);
  assert.doesNotMatch(explanation, /partly right/);
});

test('a key written differently can still be the same under a short word', () => {
  const { encrypted } = basics.encryptWord('secret', 'KEY');
  const result = basics.decryptWord(encrypted, 'secret', 'KEYKEY');
  assert.match(basics.describeDecryption(result, 'secret', 'KEY', 'KEYKEY'), /written differently/);
});

test('a browser sets the page up as soon as the script loads', () => {
  loadPage('index.html');
  delete require.cache[require.resolve('../basics.js')];
  loadScript('basics.js');
  assert.equal(textOf('decrypted'), 'secret');
});
