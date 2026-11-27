'use strict';

/* Shared setup for tests that need a web page. */

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

/**
 * Load one of the site's real HTML pages into a simulated browser and make its
 * `window`, `document` and `Option` global, as the page scripts expect.
 * Pass { withCrypto: false } to act like a browser without Web Crypto.
 */
function loadPage(htmlFile, { withCrypto = true } = {}) {
  const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
  const { window } = new JSDOM(html);
  Object.defineProperty(window, 'crypto', {
    value: withCrypto ? globalThis.crypto : undefined,
    configurable: true,
  });
  // The simulated browser has no layout, so it cannot scroll.
  window.HTMLElement.prototype.scrollIntoView = () => {};
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Option = window.Option;
  return window;
}

/** Load one of the site's scripts. */
function loadScript(file) {
  return require(path.join(ROOT, file));
}

/** Wait until `condition()` is true, giving up after a few seconds. */
async function waitFor(condition, description = 'the expected state') {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
    if (attempt > 100) await pause(5);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

// Kept from before any test replaces the timers with pretend ones.
const realSetTimeout = globalThis.setTimeout;
function pause(milliseconds) {
  return new Promise((resolve) => realSetTimeout(resolve, milliseconds));
}

/** Choose a value in a menu or text box and tell the page it changed. */
function enter(id, value, eventName = 'input') {
  const element = document.getElementById(id);
  element.value = value;
  element.dispatchEvent(new window.Event(eventName));
}

/** The text of the element with this id. */
function textOf(id) {
  return document.getElementById(id).textContent;
}

module.exports = { loadPage, loadScript, waitFor, enter, textOf };
