// The error catcher (V3/gameFuseErrors.js) against a small fake errors endpoint on localhost.
// No GameFuse server is needed.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { GameFuseErrors } from '../V3/gameFuseErrors.js';
import { GameFuseMultiplayer } from '../V3/gameFuseMultiplayer.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what, timeoutMs = 3000) {
  const giveUpAt = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > giveUpAt) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(10);
  }
}

const CHROME_ON_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const GAME_ID = 12;
const GAME_TOKEN = 'test-token';
const KEY = `gamefuse_errors_${GAME_ID}`;

// ---- the fake endpoint ----------------------------------------------------------------------------

let server;
let apiUrl;
let requests = [];    // { path, body }
let statuses = [];    // the statuses to answer with, in order; 202 when empty

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw); } catch { /* recorded as null */ }
      requests.push({ method: req.method, path: req.url, body });
      const status = statuses.length ? statuses.shift() : 202;
      if (status === 'hangup') { req.socket.destroy(); return; }
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(status === 202 ? JSON.stringify({ accepted: body?.events?.length ?? 0, dropped: 0 }) : JSON.stringify({ error: 'no' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${server.address().port}`;
  GameFuseErrors.WAIT_FOR_GAME_MS = 30;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
  statuses = [];
});

// A catcher with its own storage, a fake clock and a short batch delay.
function newCatcher(options = {}) {
  const clock = { t: Date.parse('2026-12-01T18:00:00Z') };
  const errors = new GameFuseErrors({
    apiUrl,
    gameId: GAME_ID,
    gameToken: GAME_TOKEN,
    localStorage: GameFuseMultiplayer.memoryStorage(),
    window: new EventTarget(),
    console: { error() {} },
    userAgent: CHROME_ON_WINDOWS,
    url: 'https://mygame.gamefuse.co/',
    now: () => clock.t,
    batchMs: 40,
    ...options,
  });
  errors.clock = clock;
  return errors;
}

const saved = (errors) => JSON.parse(errors.storage().getItem(KEY) || '[]');
const sentEvents = () => requests.flatMap((r) => r.body.events);
const settled = (errors) => until(() => !errors.sending && !errors.timer, 'the catcher to finish sending');

// ---- sending -----------------------------------------------------------------------------------

test('sendError saves the event first, then sends a batch with every field filled', async () => {
  const errors = newCatcher({ release: '1.0.3', userId: 4512 });
  errors.sendError(new TypeError("Cannot read properties of undefined (reading 'x')"), { scene: 'Level2' });
  errors.sendError('Level failed to load');

  assert.equal(requests.length, 0, 'nothing sent at once');
  assert.equal(saved(errors).length, 2, 'both saved to localStorage before sending');

  await until(() => requests.length === 1, 'one request');
  await settled(errors);
  assert.equal(requests.length, 1, 'the two were sent together');
  const { method, path, body } = requests[0];
  assert.equal(method, 'POST');
  assert.equal(path, '/api/v3/errors');
  assert.equal(body.game_id, GAME_ID);
  assert.equal(body.game_token, GAME_TOKEN);
  assert.equal(body.events.length, 2);

  const [first, second] = body.events;
  assert.equal(first.level, 'error');
  assert.equal(first.handled, true);
  assert.equal(first.type, 'TypeError');
  assert.equal(first.message, "Cannot read properties of undefined (reading 'x')");
  assert.match(first.stack, /TypeError/);
  assert.equal(first.platform, 'js');
  assert.match(first.sdk, /^game-fuse-js \d+\.\d+\.\d+$/);
  assert.equal(first.release, '1.0.3');
  assert.equal(first.os, 'Windows 10');
  assert.equal(first.device, 'Chrome 131');
  assert.equal(first.user_id, 4512);
  assert.equal(first.occurred_at, '2026-12-01T18:00:00.000Z');
  assert.equal(first.from_last_session, false);
  assert.deepEqual(first.context, { url: 'https://mygame.gamefuse.co/', scene: 'Level2' });
  assert.equal(first._id, undefined, 'the queue id is not sent');

  assert.equal(second.message, 'Level failed to load');
  assert.equal(second.type, undefined);
  assert.deepEqual(saved(errors), [], 'the queue is empty after a 202');
});

test('long fields are cut, and a context over 4 KB is dropped', async () => {
  const errors = newCatcher();
  const error = new Error('m'.repeat(5000));
  error.name = 'T'.repeat(500);
  error.stack = 's'.repeat(20000);
  errors.sendError(error, { big: 'x'.repeat(5000) });
  await until(() => requests.length === 1, 'one request');
  const [event] = requests[0].body.events;
  assert.equal(event.message.length, 1000);
  assert.equal(event.type.length, 200);
  assert.equal(event.stack.length, 16000);
  assert.deepEqual(event.context, { url: 'https://mygame.gamefuse.co/' });
});

test('more than 25 events go in requests of 25', async () => {
  const errors = newCatcher();
  for (let i = 0; i < 30; i++) errors.sendError(`problem ${i}`);
  await until(() => requests.length === 2, 'two requests');
  await settled(errors);
  assert.deepEqual(requests.map((r) => r.body.events.length), [25, 5]);
  assert.deepEqual(sentEvents().map((e) => e.message), Array.from({ length: 30 }, (_, i) => `problem ${i}`));
  assert.deepEqual(saved(errors), []);
});

test('the queue keeps at most 50 events, dropping the oldest', async () => {
  const errors = newCatcher();
  statuses = Array(10).fill(503);
  for (let minute = 0; minute < 3; minute++) {
    for (let i = 0; i < 25; i++) errors.sendError(`m${minute}-${i}`);
    errors.clock.t += 61_000;
  }
  await settled(errors);
  const queue = saved(errors);
  assert.equal(queue.length, 50);
  assert.equal(queue[0].message, 'm1-0');
  assert.equal(queue[49].message, 'm2-24');
});

// ---- answers -------------------------------------------------------------------------------------

test('400 removes the events and does not send them again', async () => {
  const errors = newCatcher();
  statuses = [400];
  errors.sendError('bad');
  await until(() => requests.length === 1, 'one request');
  await settled(errors);
  assert.deepEqual(saved(errors), []);
  errors.sendError('next');
  await until(() => requests.length === 2, 'the next request');
  assert.deepEqual(requests[1].body.events.map((e) => e.message), ['next']);
});

test('401 removes the events and stops sending for this session', async () => {
  const errors = newCatcher();
  statuses = [401];
  errors.sendError('wrong token');
  await until(() => requests.length === 1, 'one request');
  await settled(errors);
  assert.deepEqual(saved(errors), []);
  assert.equal(errors.stopped, true);
  errors.sendError('after the 401');
  await sleep(150);
  assert.equal(requests.length, 1, 'nothing more is sent');
  assert.deepEqual(saved(errors), [], 'nor saved');
});

for (const failure of [429, 500, 'hangup']) {
  test(`${failure === 'hangup' ? 'a network failure' : failure} keeps the events and sends them with the next event`, async () => {
    const errors = newCatcher();
    statuses = [failure];
    errors.sendError('first');
    await until(() => requests.length === 1 || failure === 'hangup', 'one request');
    await settled(errors);
    await sleep(50);
    assert.deepEqual(saved(errors).map((e) => e.message), ['first'], 'kept in the queue');
    const tries = requests.length;
    await sleep(150);
    assert.equal(requests.length, tries, 'no retry loop on its own');

    errors.sendError('second');
    await until(() => requests.some((r) => r.body?.events?.length === 2), 'both sent together');
    await settled(errors);
    assert.deepEqual(requests.at(-1).body.events.map((e) => e.message), ['first', 'second']);
    assert.deepEqual(saved(errors), []);
  });
}

test('a server that cannot be reached at all keeps the events', async () => {
  const errors = newCatcher({ apiUrl: 'http://127.0.0.1:1' });
  errors.sendError('offline');
  await sleep(100);
  await settled(errors);
  assert.deepEqual(saved(errors).map((e) => e.message), ['offline']);
});

// ---- the next start ------------------------------------------------------------------------------

test('what was left last run is sent on the next catchErrors(), marked from_last_session', async () => {
  const storage = GameFuseMultiplayer.memoryStorage();
  const lastRun = newCatcher({ localStorage: storage, apiUrl: 'http://127.0.0.1:1' });
  lastRun.start();
  lastRun.window.dispatchEvent(Object.assign(new Event('error'), { error: new RangeError('boom'), message: 'boom' }));
  lastRun.sendError('also this');
  await sleep(100);
  await settled(lastRun);
  lastRun.stop();
  assert.equal(JSON.parse(storage.getItem(KEY)).length, 2, 'left in localStorage');

  const thisRun = newCatcher({ localStorage: storage });
  thisRun.start();
  await until(() => requests.length === 1, 'the leftovers to be sent');
  await settled(thisRun);
  const events = requests[0].body.events;
  assert.deepEqual(events.map((e) => [e.message, e.level, e.from_last_session]), [
    ['boom', 'exception', true],
    ['also this', 'error', true],
  ]);
  assert.equal(storage.getItem(KEY), null, 'the queue is empty');

  thisRun.sendError('new one');
  await until(() => requests.length === 2, 'the new event');
  assert.equal(requests[1].body.events[0].from_last_session, false);
  thisRun.stop();
});

test('catchErrors before setUpGame: events wait until the game id and token are known', async () => {
  const sdk = { id: '', token: '' };
  globalThis.GameFuse = {
    getGameId: () => sdk.id,
    getGameToken: () => sdk.token,
    getBaseURL: () => `${apiUrl}/api/v3`,
  };
  try {
    const storage = GameFuseMultiplayer.memoryStorage();
    storage.setItem(KEY, JSON.stringify([{ level: 'error', message: 'from before', _id: 'x' }]));
    const errors = newCatcher({ gameId: undefined, gameToken: undefined, apiUrl: undefined, localStorage: storage });
    errors.start();
    errors.sendError('early');
    await sleep(150);
    assert.equal(requests.length, 0, 'nothing is sent before the game is known');

    sdk.id = String(GAME_ID);
    sdk.token = GAME_TOKEN;
    await until(() => requests.length === 1, 'the request once the game is known');
    await settled(errors);
    assert.equal(requests[0].path, '/api/v3/errors', 'uses the SDK base URL');
    assert.equal(requests[0].body.game_id, String(GAME_ID));
    assert.deepEqual(requests[0].body.events.map((e) => [e.message, e.from_last_session]), [['from before', true], ['early', false]]);
    errors.stop();
  } finally {
    delete globalThis.GameFuse;
  }
});

// ---- flood limits ------------------------------------------------------------------------------

test('at most 30 events a minute, and the same type + message at most 5 times a minute', async () => {
  const errors = newCatcher();
  statuses = Array(10).fill(503); // keep them in the queue to count them
  for (let i = 0; i < 8; i++) errors.sendError(new TypeError('same thing'));
  errors.sendError(new RangeError('same thing')); // another type: its own count
  assert.equal(saved(errors).length, 6);

  for (let i = 0; i < 40; i++) errors.sendError(`different ${i}`);
  assert.equal(saved(errors).length, 30, '30 in the minute');

  errors.clock.t += 61_000;
  errors.sendError(new TypeError('same thing'));
  errors.sendError('after a minute');
  assert.equal(saved(errors).length, 32, 'allowed again a minute later');
  await settled(errors);
});

// ---- catching ------------------------------------------------------------------------------------

test('window errors and unhandled rejections are caught (exception, handled false)', async () => {
  const errors = newCatcher();
  errors.start();
  const error = new TypeError('x is undefined');
  errors.window.dispatchEvent(Object.assign(new Event('error'), { error, message: 'Uncaught TypeError: x is undefined' }));
  errors.window.dispatchEvent(Object.assign(new Event('error'), { error: null, message: 'Script error.', filename: 'https://cdn.example/x.js', lineno: 3, colno: 9 }));
  errors.window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('fetch failed') }));
  errors.window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'just a string' }));
  await until(() => requests.length === 1, 'one request');
  const events = requests[0].body.events;
  assert.deepEqual(events.map((e) => [e.level, e.handled, e.type, e.message]), [
    ['exception', false, 'TypeError', 'x is undefined'],
    ['exception', false, undefined, 'Script error.'],
    ['exception', false, 'Error', 'fetch failed'],
    ['exception', false, 'UnhandledRejection', 'Unhandled promise rejection: just a string'],
  ]);
  assert.equal(events[1].stack, 'at https://cdn.example/x.js:3:9');

  errors.stop();
  errors.window.dispatchEvent(Object.assign(new Event('error'), { error: new Error('after stop') }));
  await sleep(100);
  assert.equal(requests.length, 1, 'stop() stops listening');
});

test('console.error is caught only with captureConsoleErrors', async () => {
  const logged = [];
  const fakeConsole = { error: (...args) => logged.push(args) };
  const off = newCatcher({ console: fakeConsole });
  off.start();
  fakeConsole.error('not caught');
  await sleep(100);
  assert.equal(requests.length, 0);
  off.stop();

  const on = newCatcher({ console: fakeConsole, captureConsoleErrors: true });
  on.start();
  fakeConsole.error('Save failed:', { code: 7 });
  await until(() => requests.length === 1, 'one request');
  assert.deepEqual(requests[0].body.events.map((e) => [e.level, e.handled, e.message]), [['error', false, 'Save failed: {"code":7}']]);
  assert.equal(logged.length, 2, 'console.error still logs');
  on.stop();
  fakeConsole.error('after stop');
  assert.equal(logged.length, 3);
});

// ---- never breaking the game ---------------------------------------------------------------------

test('never throws: broken storage, a fetch that throws, odd values', async () => {
  const brokenStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('blocked'); } };
  const errors = newCatcher({ localStorage: brokenStorage, fetch: () => { throw new Error('no fetch'); } });
  const cycle = {}; cycle.self = cycle;
  assert.doesNotThrow(() => errors.sendError(undefined));
  assert.doesNotThrow(() => errors.sendError(null, cycle));
  assert.doesNotThrow(() => errors.sendError({ weird: true }, 'a string context'));
  assert.doesNotThrow(() => errors.sendError(Symbol('s')));
  await sleep(100);
  await settled(errors);
  assert.equal(errors.loadQueue(GAME_ID).length, 4, 'kept in memory when localStorage fails');
});

test('works without localStorage', async () => {
  const errors = newCatcher({ localStorage: null });
  errors.sendError('no storage');
  await until(() => requests.length === 1, 'one request');
  assert.equal(requests[0].body.events[0].message, 'no storage');
});

test('os and device are short names from the user agent', () => {
  const cases = [
    [CHROME_ON_WINDOWS, 'Windows 10', 'Chrome 131'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15', 'macOS 10.15', 'Safari 17'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', 'iOS 17.5', 'Safari 17'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Android 14', 'Chrome 131'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Linux', 'Firefox 133'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Windows 10', 'Edge 131'],
  ];
  for (const [ua, os, device] of cases) {
    assert.equal(GameFuseErrors.osFrom(ua), os, ua);
    assert.equal(GameFuseErrors.deviceFrom(ua), device, ua);
  }
});

// ---- in the one-file build, as a browser would load it --------------------------------------------

test('gameFuseFull.min.js: GameFuse.catchErrors() catches a window error and sends it', async () => {
  const window = new EventTarget();
  const context = vm.createContext({
    console, fetch, URL, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout, WebSocket,
    window,
    localStorage: GameFuseMultiplayer.memoryStorage(),
    navigator: { userAgent: CHROME_ON_WINDOWS },
    location: { href: 'https://mygame.gamefuse.co/play' },
  });
  vm.runInContext(readFileSync(new URL('../V3/gameFuseFull.min.js', import.meta.url), 'utf8'), context);
  vm.runInContext(`
    GameFuse.Instance.id = "${GAME_ID}";
    GameFuse.Instance.token = "${GAME_TOKEN}";
    GameFuseUser.CurrentUser.setSignedInInternal();
    GameFuseUser.CurrentUser.setIDInternal(77);
    GameFuseErrors.BATCH_MS = 30;
    GameFuse.catchErrors({ release: "2.0.0", apiUrl: "${apiUrl}" });
  `, context);
  window.dispatchEvent(Object.assign(new Event('error'), { error: new TypeError('from the game') }));
  await until(() => requests.length === 1, 'one request');
  const [event] = requests[0].body.events;
  assert.equal(event.message, 'from the game');
  assert.equal(event.level, 'exception');
  assert.equal(event.release, '2.0.0');
  assert.equal(event.user_id, 77);
  assert.equal(event.context.url, 'https://mygame.gamefuse.co/play');
  vm.runInContext('GameFuseErrors.shared.stop()', context);
});
