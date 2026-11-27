'use strict';

/*
 * The hands-on example on the basics page (index.html).
 *
 * It is a teaching cipher: XOR each message byte with a key that repeats.
 * It is NOT secure. Do not use it to protect anything.
 */

/** The character code of each character in `text`. */
function toBytes(text) {
  return Array.from(text, (character) => character.charCodeAt(0));
}

/** One byte as eight 0s and 1s. */
function toBinary(byte) {
  return byte.toString(2).padStart(8, '0');
}

/** One byte as two hex symbols. */
function toHex(byte) {
  return byte.toString(16).toUpperCase().padStart(2, '0');
}

/** XOR each byte with the repeating key. The same call encrypts and decrypts. */
function xorWithKey(bytes, keyBytes) {
  return bytes.map((byte, i) => byte ^ keyBytes[i % keyBytes.length]);
}

/** True for visible English (ASCII) characters and spaces, at least one. */
function isSimpleText(text) {
  return /^[ -~]+$/.test(text);
}

/** A space would be invisible on screen, so name it. */
function showCharacter(character) {
  return character === ' ' ? '(space)' : character;
}

/** True for a character code that can be shown on screen. */
function isVisibleCode(code) {
  return code >= 32 && code <= 126;
}

/**
 * Decrypt with whatever key the visitor typed. Returns the text, with a dot for
 * anything that can't be shown, and how many characters match the real word.
 */
function decryptWord(encrypted, word, key) {
  const codes = xorWithKey(encrypted, toBytes(key));
  return {
    text: codes.map((code) => (isVisibleCode(code) ? String.fromCharCode(code) : '·')).join(''),
    matches: codes.filter((code, i) => code === word.charCodeAt(i)).length,
  };
}

/** Explain the result of decrypting. In this toy a partly right key reveals part of the word. */
function describeDecryption({ matches }, word, encryptKey, decryptKey) {
  if (decryptKey === encryptKey) return 'That is the encryption key, so the whole word comes back.';
  if (matches === word.length) {
    return 'That key is written differently, but it puts the same letters under this word, so the word comes back.';
  }
    if (decryptKey.toUpperCase() === encryptKey.toUpperCase()) {
    return `Only the capitals differ, but capitals matter: a capital and a small letter are different numbers. ` +
      `${matches} of ${word.length} characters match the original exactly.`;
  }
  return `Wrong key: ${matches} of ${word.length} characters match the original. In this toy, a partly right key ` +
    'can reveal part of the word. With AES, even a nearly right key gives only gibberish.';
}

/** Work out every value the page shows for one word and key. */
function encryptWord(word, key) {
  const plain = toBytes(word);
  const keyBytes = toBytes(key);
  const encrypted = xorWithKey(plain, keyBytes);
  // The key byte that lines up with each character of the word.
  const keyStream = plain.map((_, i) => keyBytes[i % keyBytes.length]);
  return {
    plain,
    keyStream,
    encrypted,
    decrypted: xorWithKey(encrypted, keyBytes),
    letters: Array.from(word, showCharacter),
    keyLetters: keyStream.map((byte) => showCharacter(String.fromCharCode(byte))),
  };
}

/** Connect the example to the controls on index.html. */
function setUpBasicsPage() {
  const $ = (id) => document.getElementById(id);

  /** Create an element with the given properties. */
  const make = (tag, properties) => Object.assign(document.createElement(tag), properties);

  /** Fill a table whose rows are [heading, cells, optional CSS class]. */
  const fillTable = (table, rows) => {
    table.replaceChildren(...rows.map(([heading, cells, className = '']) => {
      const row = make('tr', { className });
      row.append(make('th', { scope: 'row', textContent: heading }));
      for (const textContent of cells) row.append(make('td', { textContent }));
      return row;
    }));
  };

  /**
   * The first character, one switch (bit) at a time. There is one table row
   * per switch, so that all eight fit on a narrow phone.
   */
  const renderSwitches = ({ plain, keyStream, encrypted, decrypted, letters, keyLetters }) => {
    const asSwitches = (byte) => Array.from(toBinary(byte), (bit) => (bit === '1' ? 'on' : 'off'));
    const actions = Array.from(toBinary(keyStream[0]), (bit) => (bit === '1' ? 'flip' : 'leave'));
    const columns = [
      { name: `Message “${letters[0]}”`, values: asSwitches(plain[0]) },
      { name: `Key “${keyLetters[0]}”`, values: asSwitches(keyStream[0]) },
      { name: 'So…', values: actions },
      { name: 'Encrypted', values: asSwitches(encrypted[0]), className: 'answer' },
      { name: `Same key again: back to “${letters[0]}”`, values: asSwitches(decrypted[0]), className: 'answer' },
    ];

    const headings = make('tr', {});
    for (const textContent of ['Switch', ...columns.map((column) => column.name)]) {
      headings.append(make('th', { scope: 'col', textContent }));
    }
    const rows = actions.map((_, i) => {
      const row = make('tr', {});
      row.append(make('th', { scope: 'row', textContent: i + 1 }));
      for (const { values, className = '' } of columns) {
        row.append(make('td', { textContent: values[i], className }));
      }
      return row;
    });
    $('switches').replaceChildren(headings, ...rows);
  };

  // The decryption key copies the encryption key until the visitor types their own.
  let decryptKeyFollows = true;

  /** Show what the key in the "decrypt" box gives back. */
  const renderDecryption = () => {
    const word = $('word').value;
    const encryptKey = $('key').value;
    const decryptKey = $('unlock-key').value;
    if (!isSimpleText(decryptKey)) {
      $('decrypted').textContent = '';
      $('decrypt-verdict').textContent =
        'Type a key to decrypt with, using only English letters, numbers, spaces or common symbols.';
      return;
    }
    const result = decryptWord(encryptWord(word, encryptKey).encrypted, word, decryptKey);
    $('decrypted').textContent = result.text;
    $('decrypt-verdict').textContent = describeDecryption(result, word, encryptKey, decryptKey);
  };

  /** Redraw the page from what is typed in the boxes. */
  const render = () => {
    const word = $('word').value;
    const key = $('key').value;
    const valid = isSimpleText(word) && isSimpleText(key);
    $('input-error').hidden = valid;
    for (const section of document.querySelectorAll('.needs-input')) section.hidden = !valid;
    if (!valid) {
      $('input-error').textContent =
        'Enter both a word and a key, using only English letters, numbers, spaces or common symbols.';
      return;
    }

    const values = encryptWord(word, key);
    $('cipher').textContent = values.encrypted.map(toHex).join(' ');
    if (decryptKeyFollows) $('unlock-key').value = key;
    renderSwitches(values);
    renderDecryption();
  };

  /** The table of the 16 hex symbols and the 4 bits each one stands for. */
  const renderHexTable = () => {
    const sixteen = Array.from({ length: 16 }, (_, i) => i);
    const rows = [];
    for (const group of [sixteen.slice(0, 8), sixteen.slice(8)]) {
      rows.push(['4 bits', group.map((n) => n.toString(2).padStart(4, '0'))]);
      rows.push(['Hex', group.map((n) => n.toString(16).toUpperCase()), 'answer']);
    }
    fillTable($('hex-table'), rows);
  };

  $('word').addEventListener('input', render);
  $('key').addEventListener('input', render);
  $('unlock-key').addEventListener('input', () => {
    decryptKeyFollows = false;
    renderDecryption();
  });
  $('restore').addEventListener('click', () => {
    decryptKeyFollows = true;
    $('word').value = 'secret';
    $('key').value = 'KEY';
    render();
  });
  renderHexTable();
  render();
}

// Node (the unit tests) loads the functions; a browser sets up the page.
if (typeof module !== 'undefined') {
  module.exports = {
    toBytes, toBinary, toHex, xorWithKey, isSimpleText, showCharacter, encryptWord, decryptWord,
    describeDecryption, setUpBasicsPage,
  };
}

if (typeof document !== 'undefined') setUpBasicsPage();
