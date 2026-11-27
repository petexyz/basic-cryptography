'use strict';

/*
 * The connection simulator on the SSL / TLS page (ssl.html).
 *
 * It is a simplified TLS 1.3 connection, for teaching. The cryptography is real
 * (the browser's built-in Web Crypto), but the website, the certificate
 * authority and the network are pretend, and several details are left out.
 * Do not use this to protect anything.
 */

const SITE = 'bank.example'; // ".example" names are reserved, so this is nobody's real site
const REQUEST = 'GET /balance  password: made-up-password';
const REPLY = 'Balance: 100 pretend dollars';

// The two public numbers in the small-number key agreement.
const TOY_PRIME = 23;
const TOY_BASE = 5;

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

/** Text as bytes. */
function toBytes(text) {
  return new TextEncoder().encode(text);
}

/** Bytes as text. */
function toText(bytes) {
  return new TextDecoder().decode(bytes);
}

/** Put several byte arrays end to end. */
function join(...parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  for (const part of parts) {
    out.set(part, position);
    position += part.length;
  }
  return out;
}

/** Bytes as hex digits. */
function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Hex digits, cut short so that long values fit on screen. */
function shortHex(bytes) {
  if (bytes.length <= 20) return toHex(bytes);
  return `${toHex(bytes.slice(0, 20))}… (${bytes.length} bytes)`;
}

// ---------------------------------------------------------------------------
// Key agreement (elliptic-curve Diffie-Hellman)
// ---------------------------------------------------------------------------

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

/** A new private value and its public "key share", used for one connection. */
async function newShare() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicBytes };
}

/** Combine my private value with their public share. */
async function sharedSecret(mine, theirPublicBytes) {
  const theirs = await crypto.subtle.importKey('raw', theirPublicBytes, CURVE, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256);
  return new Uint8Array(bits);
}

/**
 * Grow an encryption key from the shared secret. The label gives each direction
 * and stage its own key.
 */
async function deriveKey(secret, transcript, label) {
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const recipe = { name: 'HKDF', hash: 'SHA-256', salt: transcript, info: toBytes(label) };
  return crypto.subtle.deriveKey(recipe, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ---------------------------------------------------------------------------
// Encryption (AES-GCM)
// ---------------------------------------------------------------------------

// Each key here encrypts only one message, so a fixed starting value is never
// used twice with the same key.
const STARTING_VALUE = new Uint8Array(12);

/** Encrypt, adding a tamper check. */
async function seal(key, data) {
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: STARTING_VALUE }, key, data);
  return new Uint8Array(sealed);
}

/** Decrypt. Returns null if the key is wrong or the data was changed. */
async function unseal(key, data) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: STARTING_VALUE }, key, data));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Signatures and certificates (ECDSA)
// ---------------------------------------------------------------------------

const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' };

/** A long-term key pair for signing. */
async function newSigner() {
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
  const pair = await crypto.subtle.generateKey(algorithm, false, ['sign', 'verify']);
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, publicBytes };
}

/** Sign data with the signer's private key. */
async function sign(signer, data) {
  return new Uint8Array(await crypto.subtle.sign(SIGNATURE, signer.privateKey, data));
}

/** Check a signature with a public key. */
function verify(publicKey, signature, data) {
  return crypto.subtle.verify(SIGNATURE, publicKey, signature, data);
}

/** A certificate: "this public key belongs to `name`", signed by an authority. */
async function issueCertificate(authority, name, owner) {
  const body = join(toBytes(name), owner.publicBytes);
  return { name, publicKey: owner.publicKey, body, signature: await sign(authority, body) };
}

// ---------------------------------------------------------------------------
// The connection, one stage at a time
//
// Each stage adds its steps to `connection.steps` for the page to show.
// ---------------------------------------------------------------------------

/** Add one step, filling in the parts that most steps leave empty. */
function addStep(connection, step) {
  connection.steps.push({ checks: [], wire: [], ...step });
}

/** The keys and certificate that exist before anyone connects. */
async function prepare(connection) {
  connection.authority = await newSigner();   // the browser already trusts this one
  connection.siteSigner = await newSigner();  // the website's long-term key pair
  connection.siteCertificate = await issueCertificate(connection.authority, SITE, connection.siteSigner);

  addStep(connection, {
    title: 'Before you connect',
    who: 'Set up in advance',
    text: 'Your browser comes with a list of certificate authorities it trusts. One of them has checked that the ' +
      `owner of ${SITE} controls that name, and has signed a certificate: “this public key belongs to ${SITE}.” ` +
      'The website keeps the matching private key secret.',
    wire: [['Nothing is sent yet', '']],
  });
}

/** Steps 1 to 3: exchange public shares and work out the same secret. */
async function agreeOnSecret(connection) {
  const { impostor, responder } = connection;

  const browserShare = await newShare();
  addStep(connection, {
    title: '1. Your browser says hello',
    who: `Browser → ${SITE}`,
    text: 'The browser makes a brand-new private number, used only for this connection. It sends the matching ' +
      'public “key share,” along with the name of the site it wants.',
    wire: [['Site name', SITE], ['Browser’s public share', shortHex(browserShare.publicBytes)]],
  });

  const serverShare = await newShare();
  addStep(connection, {
    title: '2. The other side says hello',
    who: `${responder} → Browser`,
    text: impostor
      ? 'An impostor has got in between and answers in place of the website, with its own public share. ' +
        'The browser can’t tell yet.'
      : 'The website makes its own brand-new private number and sends back the matching public share.',
    wire: [[`${responder}’s public share`, shortHex(serverShare.publicBytes)]],
    warn: impostor,
  });

  // A fingerprint of everything said so far.
  const greeting = join(toBytes(SITE), browserShare.publicBytes, serverShare.publicBytes);
  connection.transcript = new Uint8Array(await crypto.subtle.digest('SHA-256', greeting));
  // Each side works out the secret separately.
  connection.browserSecret = await sharedSecret(browserShare, serverShare.publicBytes);
  connection.serverSecret = await sharedSecret(serverShare, browserShare.publicBytes);

  addStep(connection, {
    title: '3. Both work out the same secret',
    who: `Browser and ${responder}, each on its own`,
    text: 'Each side combines its own private number with the other’s public share. Both get the same answer, ' +
      'and the answer is never sent. From it they make the keys that encrypt everything after this.' +
      (impostor ? ' The browser now shares a secret with the impostor. Encryption alone doesn’t say who is on the other end.' : ''),
    wire: [['Nothing new is sent', 'A watcher has both public shares, but neither private number.']],
    checks: [{
      ok: toHex(connection.browserSecret) === toHex(connection.serverSecret),
      label: 'Both sides got the same secret',
    }],
    warn: impostor,
  });
}

/** What the other side presents to prove who it is, which depends on the scenario. */
async function chooseIdentity(connection) {
  if (connection.scenario === 'fake-cert') {
    // The impostor invents its own authority and certificate.
    const fakeAuthority = await newSigner();
    const signer = await newSigner();
    return { signer, certificate: await issueCertificate(fakeAuthority, SITE, signer) };
  }
  if (connection.scenario === 'copied-cert') {
    // The real certificate, but without the website's private key.
    return { signer: await newSigner(), certificate: connection.siteCertificate };
  }
  return { signer: connection.siteSigner, certificate: connection.siteCertificate };
}

const PROOF_EXPLANATIONS = {
  'fake-cert': `The impostor makes its own certificate that says “${SITE}.” No authority your browser trusts has signed it.`,
  'copied-cert': 'The impostor sends a copy of the real certificate. Certificates are public, so anyone can copy one. ' +
    'But it doesn’t have the website’s private key, so it signs with a different key.',
};

/**
 * Steps 4 and 5: prove identity, and let the browser check the proof.
 * Returns true if the browser accepts it.
 */
async function checkIdentity(connection) {
  const { transcript, impostor, responder, authority } = connection;
  const { signer, certificate } = await chooseIdentity(connection);
  const proof = await sign(signer, transcript);

  const sendKey = await deriveKey(connection.serverSecret, transcript, 'handshake from server');
  connection.sealedProof = await seal(sendKey, join(certificate.body, certificate.signature, proof));
  addStep(connection, {
    title: '4. Proof of identity',
    who: `${responder} → Browser, encrypted`,
    text: PROOF_EXPLANATIONS[connection.scenario] ||
      'The website sends its certificate. It also signs this conversation with its private key, which ' +
      'shows that it holds the key named in the certificate.',
    wire: [['Certificate and signature, encrypted', shortHex(connection.sealedProof)]],
    warn: impostor,
  });

  const receiveKey = await deriveKey(connection.browserSecret, transcript, 'handshake from server');
  const readable = (await unseal(receiveKey, connection.sealedProof)) !== null;
  const trusted = await verify(authority.publicKey, certificate.signature, certificate.body);
  const nameMatches = certificate.name === SITE;
  const holdsKey = await verify(certificate.publicKey, proof, transcript);
  const accepted = readable && trusted && nameMatches && holdsKey;

  addStep(connection, {
    title: '5. Your browser checks the proof',
    who: 'Browser',
    text: accepted
      ? 'Every check passes. Real browsers also check more, such as whether the certificate has expired.'
      : 'A check fails, so this simulated browser stops, and your private request is never sent. If a real ' +
        'browser shows a certificate warning, don’t continue.',
    wire: [['Nothing new is sent', '']],
    checks: [
      { ok: trusted, label: 'A trusted authority signed the certificate' },
      { ok: nameMatches, label: `The certificate is for ${SITE}` },
      { ok: holdsKey, label: 'The sender holds the matching private key' },
    ],
    stop: !accepted,
  });
  return accepted;
}

/** Steps 6 and 7: send the private request and receive the reply. */
async function exchangeData(connection) {
  const { transcript, browserSecret, serverSecret } = connection;
  const tamper = connection.scenario === 'tamper';

  const sealedRequest = await seal(await deriveKey(browserSecret, transcript, 'browser data'), toBytes(REQUEST));
  const delivered = sealedRequest.slice();
  if (tamper) delivered[0] ^= 1; // someone on the network flips a single bit
  addStep(connection, {
    title: '6. Your private request',
    who: 'Browser → Website, encrypted',
    text: `The browser encrypts the request with AES-GCM: “${REQUEST}”` +
      (tamper ? ' On the way, someone changes one single bit of the encrypted data.' : ''),
    wire: tamper
      ? [['Sent', shortHex(sealedRequest)], ['Delivered, one bit changed', shortHex(delivered)]]
      : [['Encrypted request', shortHex(sealedRequest)]],
    warn: tamper,
  });

  const received = await unseal(await deriveKey(serverSecret, transcript, 'browser data'), delivered);
  if (received === null) {
    addStep(connection, {
      title: '7. The website rejects the changed data',
      who: 'Website',
      text: 'AES-GCM adds a tamper check. It fails, so the website throws the data away and ends the connection. ' +
        'It never acts on the changed request.',
      wire: [['Nothing more is exchanged', '']],
      checks: [{ ok: false, label: 'The data arrived unchanged' }],
      stop: true,
    });
    return;
  }

  const sealedReply = await seal(await deriveKey(serverSecret, transcript, 'server data'), toBytes(REPLY));
  const reply = await unseal(await deriveKey(browserSecret, transcript, 'server data'), sealedReply);
  addStep(connection, {
    title: '7. The website replies',
    who: 'Website → Browser, encrypted',
    text: `The website decrypts your request and sends back an encrypted reply. Your browser reads: “${toText(reply)}”`,
    wire: [['Encrypted reply', shortHex(sealedReply)]],
    checks: [{ ok: toText(received) === REQUEST, label: 'The data arrived unchanged' }],
  });
}

/**
 * Run one connection and return its steps.
 * scenario: 'normal' | 'fake-cert' | 'copied-cert' | 'tamper'
 */
async function simulate(scenario) {
  const impostor = scenario === 'fake-cert' || scenario === 'copied-cert';
  const connection = { scenario, impostor, responder: impostor ? 'Impostor' : 'Website', steps: [] };

  await prepare(connection);
  await agreeOnSecret(connection);
  if (await checkIdentity(connection)) {
    await exchangeData(connection);
  }
  return connection.steps;
}

// ---------------------------------------------------------------------------
// The small-number version of the key agreement
// ---------------------------------------------------------------------------

/** Use `base` as many times as `power` in a multiplication, keeping only remainders. */
function powerRemainder(base, power, n) {
  let result = 1;
  for (let i = 0; i < power; i++) result = (result * base) % n;
  return result;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Connect the small-number example to its two menus. */
function setUpToyAgreement() {
  const $ = (id) => document.getElementById(id);

  const render = () => {
    const mine = Number($('secret-a').value);
    const theirs = Number($('secret-b').value);
    const myShare = powerRemainder(TOY_BASE, mine, TOY_PRIME);
    const theirShare = powerRemainder(TOY_BASE, theirs, TOY_PRIME);
    $('share-a').textContent = myShare;
    $('share-b').textContent = theirShare;
    $('result-a').textContent = `You use ${theirShare} as many times as your secret, ${mine}, ` +
      `and get ${powerRemainder(theirShare, mine, TOY_PRIME)}.`;
    $('result-b').textContent = `The website uses ${myShare} as many times as its secret, ${theirs}, ` +
      `and gets ${powerRemainder(myShare, theirs, TOY_PRIME)}.`;
  };

  for (const id of ['secret-a', 'secret-b']) {
    // Offer the secrets 2 to 21.
    $(id).replaceChildren(...Array.from({ length: 20 }, (_, i) => new Option(i + 2, i + 2)));
    $(id).addEventListener('change', render);
  }
  $('secret-a').value = '6';
  $('secret-b').value = '15';
  render();
}

/** Connect the connection simulator to its controls. */
function setUpSimulator() {
  const $ = (id) => document.getElementById(id);
  const make = (tag, textContent = '', className = '') =>
    Object.assign(document.createElement(tag), { textContent, className });

  let steps = [];
  let shown = 0;
  let generation = 0; // lets a newer restart replace one still in progress

  /** The list item that shows one step. */
  const card = (step) => {
    const item = make('li', '', `step${step.warn ? ' warn' : ''}${step.stop ? ' stop' : ''}`);
    item.append(make('h3', step.title), make('p', step.who, 'step-who'), make('p', step.text));
    if (step.checks.length) {
      const list = make('ul', '', 'checks');
      for (const { ok, label } of step.checks) {
        list.append(make('li', `${ok ? '✓ Passed' : '✗ Failed'}: ${label}`, ok ? 'pass' : 'fail'));
      }
      item.append(list);
    }
    const watcher = make('div', '', 'watcher');
    watcher.append(make('strong', 'Some of what someone watching the network can see'));
    for (const [label, value] of step.wire) {
      watcher.append(make('span', value ? `${label}:` : label));
      if (value) watcher.append(make('code', value));
    }
    item.append(watcher);
    return item;
  };

  /** Update the buttons and the progress line. */
  const updateControls = () => {
    const done = shown >= steps.length;
    const latest = steps[shown - 1];
    $('next').disabled = done;
    $('all').disabled = done;
    if (!done) $('progress').textContent = `Showing: ${latest.title}`;
    else if (latest.stop) $('progress').textContent = 'Connection stopped.';
    else $('progress').textContent = 'Finished. The request and reply were protected on the way.';
  };

  /** Show one more step. Returns its element, or null if all are showing. */
  const showNext = () => {
    if (shown >= steps.length) return null;
    const item = card(steps[shown]);
    shown++;
    $('steps').append(item);
    updateControls();
    return item;
  };

  const showError = (message) => {
    $('sim-error').textContent = message;
    $('sim-error').hidden = false;
  };

  /** Run a fresh connection with the chosen scenario. */
  const restart = async () => {
    generation++;
    const mine = generation;
    const scenario = document.querySelector('input[name="scenario"]:checked').value;
    $('next').disabled = true;
    $('all').disabled = true;
    const result = await simulate(scenario);
    if (mine !== generation) return; // a newer restart has taken over
    steps = result;
    shown = 0;
    $('steps').replaceChildren();
    showNext();
  };

  if (!window.crypto || !crypto.subtle) {
    showError('This browser does not offer the encryption tools here. Open this page in a current browser, from disk or over https.');
    $('next').disabled = true;
    $('all').disabled = true;
    return;
  }

  const run = () => restart().catch((error) => showError(error.message));
  $('next').addEventListener('click', () => {
    const item = showNext();
    if (item) item.scrollIntoView({ block: 'nearest' });
  });
  $('all').addEventListener('click', () => {
    let item = showNext();
    while (item) item = showNext();
  });
  $('restart').addEventListener('click', run);
  for (const input of document.querySelectorAll('input[name="scenario"]')) {
    input.addEventListener('change', run);
  }
  run();
}

/** Set up both interactive parts of ssl.html. */
function setUpSslPage() {
  setUpToyAgreement();
  setUpSimulator();
}

// Node (the unit tests) loads the functions; a browser sets up the page.
if (typeof module !== 'undefined') {
  module.exports = { join, shortHex, unseal, seal, deriveKey, simulate, powerRemainder, setUpSslPage };
}

if (typeof document !== 'undefined') setUpSslPage();
