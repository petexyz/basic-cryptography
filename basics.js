'use strict';

// A teaching cipher: XOR each message byte with a key that repeats.
// It is NOT secure. Do not use it to protect anything.

const toBytes = (text) => Array.from(text, (c) => c.charCodeAt(0));
const toBinary = (byte) => byte.toString(2).padStart(8, '0');
const toHex = (byte) => byte.toString(16).toUpperCase().padStart(2, '0');

// The same function both encrypts and decrypts.
const xorWithKey = (bytes, keyBytes) => bytes.map((b, i) => b ^ keyBytes[i % keyBytes.length]);

// Visible English (ASCII) characters and the space.
const isSimpleText = (text) => /^[ -~]+$/.test(text);

const showChar = (c) => (c === ' ' ? '(space)' : c);

if (typeof module !== 'undefined') {
  module.exports = { toBytes, toBinary, toHex, xorWithKey, isSimpleText };
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);

  // rows: [heading, [cell, cell, ...], optional class]
  const fillTable = (table, rows) => {
    table.replaceChildren(...rows.map(([heading, cells, className]) => {
      const tr = document.createElement('tr');
      if (className) tr.className = className;
      tr.append(Object.assign(document.createElement('th'), { scope: 'row', textContent: heading }));
      for (const textContent of cells) tr.append(Object.assign(document.createElement('td'), { textContent }));
      return tr;
    }));
  };

  const render = () => {
    const word = $('word').value;
    const key = $('key').value;
    const valid = isSimpleText(word) && isSimpleText(key);
    $('input-error').hidden = valid;
    $('worked').hidden = !valid;
    if (!valid) {
      $('input-error').textContent =
        'Enter both a word and a key, using only English letters, numbers, spaces or common symbols.';
      return;
    }

    const plain = toBytes(word);
    const keyBytes = toBytes(key);
    const cipher = xorWithKey(plain, keyBytes);
    const keyStream = plain.map((_, i) => keyBytes[i % keyBytes.length]);
    const recovered = xorWithKey(cipher, keyBytes);

    const letters = Array.from(word, showChar);
    const keyLetters = keyStream.map((b) => showChar(String.fromCharCode(b)));

    $('repeat-explain').textContent = key.length < word.length
      ? `The word has ${word.length} characters and the key has ${key.length}, so we repeat the key until every character has a partner.`
      : 'Each character of the word gets the key character in the same position. Any extra key characters are not needed.';

    fillTable($('lineup'), [['Word', letters], ['Key', keyLetters]]);

    $('first-letter').textContent =
      `First character: “${letters[0]}” is ${toBinary(plain[0])} and key “${keyLetters[0]}” is ${toBinary(keyStream[0])}. ` +
      `XOR gives ${toBinary(cipher[0])}. Its two halves, ${toBinary(cipher[0]).slice(0, 4)} and ` +
      `${toBinary(cipher[0]).slice(4)}, are ${toHex(cipher[0])[0]} and ${toHex(cipher[0])[1]} in hex: ${toHex(cipher[0])}.`;

    fillTable($('encrypt'), [
      ['Word', letters],
      ['Word in binary', plain.map(toBinary)],
      ['Key', keyLetters],
      ['Key in binary', keyStream.map(toBinary)],
      ['XOR result', cipher.map(toBinary), 'answer'],
      ['Result in hex', cipher.map(toHex), 'answer'],
    ]);
    $('cipher').textContent = cipher.map(toHex).join(' ');

    fillTable($('decrypt'), [
      ['Encrypted hex', cipher.map(toHex)],
      ['Back to binary', cipher.map(toBinary)],
      ['Same key', keyLetters],
      ['Key in binary', keyStream.map(toBinary)],
      ['XOR result', recovered.map(toBinary), 'answer'],
      ['Back to text', recovered.map((b) => showChar(String.fromCharCode(b))), 'answer'],
    ]);
    $('decoded').textContent = String.fromCharCode(...recovered);
  };

  // The 16 hex symbols and the 4 bits each one stands for.
  const sixteen = Array.from({ length: 16 }, (_, i) => i);
  const rows = [];
  for (const group of [sixteen.slice(0, 8), sixteen.slice(8)]) {
    rows.push(['4 bits', group.map((n) => n.toString(2).padStart(4, '0'))]);
    rows.push(['Hex', group.map((n) => n.toString(16).toUpperCase()), 'answer']);
  }
  fillTable($('hex-table'), rows);

  $('word').addEventListener('input', render);
  $('key').addEventListener('input', render);
  $('restore').addEventListener('click', () => {
    $('word').value = 'secret';
    $('key').value = 'KEY';
    render();
  });
  render();
}
