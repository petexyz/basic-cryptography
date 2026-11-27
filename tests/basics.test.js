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

test('a key is trimmed or repeated to fit the word', () => {
  assert.equal(basics.fitToLength('KEY', 6), 'KEYKEY');
  assert.equal(basics.fitToLength('KEY', 7), 'KEYKEYK');
  assert.equal(basics.fitToLength('LONGKEY', 3), 'LON');
});

test('the advice says how many characters to add or remove', () => {
  assert.equal(basics.lengthAdvice('abc', 'xyz'), '');
  assert.match(basics.lengthAdvice('ab', 'secret'), /Add 4 more characters\./);
  assert.match(basics.lengthAdvice('abcde', 'secret'), /Add 1 more character\./);
  assert.match(basics.lengthAdvice('abcdefgh', 'secret'), /Remove 2 characters\./);
});

test('“secret” with key “KEYKEY” encrypts to the published example, and back', () => {
  const values = basics.encryptWord('secret', 'KEYKEY');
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

test('the page keeps the key the same length as the word', () => {
  loadPage('index.html');
  basics.setUpBasicsPage();
  const $ = (id) => document.getElementById(id);

  assert.equal($('key').value, 'KEYKEY');
  assert.equal($('key').maxLength, 6);
  assert.equal($('unlock-key').maxLength, 6);
  assert.equal(textOf('cipher'), '38 20 3A 39 20 2D');
  assert.equal(textOf('decrypted'), 'secret');
  assert.match(textOf('decrypt-verdict'), /the whole word comes back/);

  // Every added letter of the word changes the encrypted text, up to all twelve.
  for (const word of ['secrets', 'secretsecret']) {
    enter('word', word);
    assert.equal($('key').value.length, word.length);
    assert.equal(textOf('cipher').split(' ').length, word.length);
  }

  // Erasing the word and typing another keeps the visitor's key.
  $('restore').click();
  enter('key', 'abcdef');
  enter('word', '');
  assert.equal(document.getElementById('input-error').hidden, false);
  enter('word', 'ab');
  assert.equal($('key').value, 'ab');
  enter('word', 'abcdefgh');
  assert.equal($('key').value, 'abcdefab');
});

test('a key of the wrong length is explained until it matches', () => {
  loadPage('index.html');
  basics.setUpBasicsPage();
  const sectionsHidden = () => [...document.querySelectorAll('.needs-input')].map((section) => section.hidden);

  enter('key', 'ab');
  assert.match(textOf('key-length-note'), /Add 4 more characters/);
  assert.ok(sectionsHidden().every(Boolean));
  enter('key', 'abcdef');
  assert.equal(textOf('key-length-note'), '');
  assert.ok(sectionsHidden().every((hidden) => !hidden));

  // A key box that is empty keeps nothing to repeat, so it stays empty when the word changes.
  enter('key', '');
  enter('word', 'cat');
  assert.equal(document.getElementById('key').value, '');
  assert.equal(document.getElementById('input-error').hidden, false);
});

test('the page shows the eight switches and the hex table', () => {
  loadPage('index.html');
  basics.setUpBasicsPage();
  const switches = cellsOf('#switches tr');
  assert.equal(switches.length, 9);
  assert.deepEqual(switches[2], ['2', 'on', 'on', 'flip', 'off', 'on']);
  assert.equal(cellsOf('#hex-table tr').length, 4);
});

test('the decryption key follows the encryption key until it is typed in', () => {
  loadPage('index.html');
  basics.setUpBasicsPage();
  const $ = (id) => document.getElementById(id);

  enter('key', 'banana');
  assert.equal($('unlock-key').value, 'banana');

  $('restore').click();
  enter('unlock-key', 'KEZKEY');
  assert.match(textOf('decrypt-verdict'), /^Wrong key: 5 of 6 characters match/);
  enter('word', 'secrets');
  assert.equal($('unlock-key').value, 'KEZKEYK');

  // A short or empty decryption key must not hide the box needed to correct it.
  enter('unlock-key', 'KE');
  assert.equal(textOf('decrypted'), '');
  assert.match(textOf('decrypt-verdict'), /Add 5 more characters/);
  enter('unlock-key', '');
  assert.match(textOf('decrypt-verdict'), /^Type a key to decrypt with/);
  enter('word', 'cat'); // an empty box stays empty
  assert.equal($('unlock-key').value, '');
  assert.ok([...document.querySelectorAll('.needs-input')].every((section) => !section.hidden));

  $('restore').click();
  assert.equal($('unlock-key').value, 'KEYKEY');
});

test('changing one key letter spoils only that letter of the word', () => {
  const { encrypted } = basics.encryptWord('secret', 'KEYKEY');
  assert.deepEqual(basics.decryptWord(encrypted, 'secret', 'KEYKEY'), { text: 'secret', matches: 6 });
  const partly = basics.decryptWord(encrypted, 'secret', 'KEZKEY');
  assert.equal(partly.matches, 5);
  assert.equal(partly.text.slice(0, 2) + partly.text.slice(3), 'seret');
  assert.match(basics.describeDecryption(partly, 'secret', 'KEYKEY', 'KEZKEY'), /With AES, even a nearly right key/);
});

test('results that cannot be shown appear as dots', () => {
  // XOR of a lower-case letter with another is always below 32, so it cannot be shown.
  assert.equal(basics.decryptWord(basics.toBytes('aaaaaa'), 'secret', 'aaaaaa').text, '······');
});

test('a key that differs only in capitals is explained, not called partly right', () => {
  const { encrypted } = basics.encryptWord('secret', 'KEYKEY');
  const result = basics.decryptWord(encrypted, 'secret', 'keykey');
  assert.deepEqual(result, { text: 'SECRET', matches: 0 });
  const explanation = basics.describeDecryption(result, 'secret', 'KEYKEY', 'keykey');
  assert.match(explanation, /^Only the capitals differ/);
  assert.doesNotMatch(explanation, /partly right/);
});

test('a browser sets the page up as soon as the script loads', () => {
  loadPage('index.html');
  delete require.cache[require.resolve('../basics.js')];
  loadScript('basics.js');
  assert.equal(textOf('decrypted'), 'secret');
});
