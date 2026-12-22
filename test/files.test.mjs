// Game files (V3/gameFuseFiles.js): GameFuse.downloadFile in memory and kept on the device.
// Runs the one-file build against a small stand-in server that answers like GameFuse does:
// games/verify gives files_url and files_key, and the files address wants the "gamefuse-file-key" header.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';

const GAME_ID = 42;
const TOKEN = 'game-token';
const state = {};
function reset() {
  Object.assign(state, {
    key: 'gfk_0123456789abcdef0123456789abcdef',
    files: { 'maps/forest.webp': { body: Buffer.from([1, 2, 3, 4, 5]), type: 'image/webp', etag: '"v1"' }, 'data/level 1.json': { body: Buffer.from('{"level":1}'), type: 'application/json', etag: '"j1"' } },
    hits: [], verifies: 0, down: false, status: 0, noFiles: false,
  });
}
reset();

let server, base;
before(async () => {
  server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://x');
    const json = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
    if (url.pathname === '/api/games/verify') {
      state.verifies += 1;
      if (url.searchParams.get('game_token') !== TOKEN) return json(401, { error: 'no' });
      const body = { id: GAME_ID, name: 'Test', description: '', token: TOKEN, game_variables: [] };
      if (!state.noFiles) Object.assign(body, { files_url: `${base}/_gamefuse/files/${GAME_ID}`, files_key: state.key });
      return json(200, body);
    }
    if (url.pathname === '/api/games/store_items') return json(200, { store_items: [] });
    const prefix = `/_gamefuse/files/${GAME_ID}/`;
    if (url.pathname.startsWith(prefix)) {
      if (state.down) return request.socket.destroy();
      const path = decodeURIComponent(url.pathname.slice(prefix.length));
      state.hits.push({ path, raw: url.pathname.slice(prefix.length), key: request.headers['gamefuse-file-key'], ifNoneMatch: request.headers['if-none-match'] });
      if (request.headers['gamefuse-file-key'] !== state.key) return json(401, { error: 'key' });
      if (state.status) { response.writeHead(state.status, { 'retry-after': '30' }); return response.end(); }
      const file = state.files[path];
      if (!file) return json(404, { error: 'none' });
      if (request.headers['if-none-match'] === file.etag) { response.writeHead(304, { etag: file.etag }); return response.end(); }
      response.writeHead(200, { 'content-type': file.type, etag: file.etag });
      return response.end(file.body);
    }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
beforeEach(reset);

// What a device keeps, as plain data, so a test can look inside.
function memoryStorage() {
  const kept = new Map();
  return {
    kept,
    get: (key) => kept.get(key) ?? null,
    put: (key, entry) => { kept.set(key, entry); },
    delete: (key) => kept.delete(key),
    clear: (prefix) => { for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key); },
  };
}

// A stand-in for the browser's Cache Storage (Node has none), enough for the SDK's default storage.
function fakeCaches() {
  const boxes = new Map();
  return {
    boxes,
    async open(name) {
      if (!boxes.has(name)) boxes.set(name, new Map());
      const box = boxes.get(name);
      return {
        match: async (key) => box.get(key)?.clone(),
        put: async (key, response) => { box.set(key, response); },
        delete: async (key) => box.delete(key.url ?? key), // the browser takes an address or a request
        keys: async () => [...box.keys()].map((url) => ({ url })),
      };
    },
  };
}

// A fresh copy of the SDK, set up for the test game, as a browser page would have.
async function newSdk({ extra = {}, setUp = true } = {}) {
  const quiet = { ...console, log() {}, error() {} };
  const context = vm.createContext({ console: quiet, fetch, FormData, URL, URLSearchParams, WebSocket, TextEncoder, TextDecoder, AbortController, Blob, Response, setTimeout, clearTimeout, ...extra });
  vm.runInContext(readFileSync(new URL('../gameFuseFull.min.js', import.meta.url), 'utf8'), context);
  const sdk = vm.runInContext('({ GameFuse, GameFuseFiles, GameFuseFile })', context);
  sdk.GameFuse.setBaseURL(`${base}/api`);
  if (setUp) {
    const report = await new Promise((resolve) => sdk.GameFuse.setUpGame(GAME_ID, TOKEN, (message, hasError) => resolve({ message, hasError })));
    assert.equal(report.hasError, false, report.message);
  }
  return sdk;
}
const bytesOf = (file) => [...new Uint8Array(file.bytes)];

test('setUpGame saves the files address and the file key', async () => {
  const { GameFuse } = await newSdk();
  assert.equal(GameFuse.Instance.filesUrl, `${base}/_gamefuse/files/${GAME_ID}`);
  assert.equal(GameFuse.Instance.filesKey, state.key);
});

test('downloadFile gives the bytes in memory and keeps nothing on the device', async () => {
  const storage = memoryStorage();
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(storage);
  const file = await GameFuse.downloadFile('maps/forest.webp');
  assert.deepEqual(bytesOf(file), [1, 2, 3, 4, 5]);
  assert.equal(file.path, 'maps/forest.webp');
  assert.equal(file.type, 'image/webp');
  assert.equal(file.size, 5);
  assert.equal(file.fromDevice, false);
  assert.equal(file.onDevice, false);
  assert.equal(storage.kept.size, 0);
  assert.equal(state.hits[0].key, state.key, 'the key goes in the header');
  assert.equal(await GameFuse.isFileOnDevice('maps/forest.webp'), false);
  assert.equal(file.toBlob().size, 5);
});

test('toText and toJson read a downloaded file, and a space in the name is sent safely', async () => {
  const { GameFuse } = await newSdk();
  const file = await GameFuse.downloadFile('data/level 1.json');
  assert.equal(file.toText(), '{"level":1}');
  assert.equal(file.toJson().level, 1);
  assert.equal(state.hits[0].raw, 'data/level%201.json');
});

test('store: true keeps the file, and the next call downloads nothing when it did not change', async () => {
  const storage = memoryStorage();
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(storage);
  const first = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(first.fromDevice, false);
  assert.equal(first.onDevice, true);
  assert.equal(storage.kept.size, 1);
  assert.equal(await GameFuse.isFileOnDevice('maps/forest.webp'), true);

  const second = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(second.fromDevice, true);
  assert.deepEqual(bytesOf(second), [1, 2, 3, 4, 5]);
  assert.equal(second.type, 'image/webp');
  assert.equal(state.hits[1].ifNoneMatch, '"v1"', 'asks whether it changed');
});

test('a file replaced on GameFuse is downloaded again and the kept copy is replaced', async () => {
  const storage = memoryStorage();
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(storage);
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  state.files['maps/forest.webp'] = { body: Buffer.from([9, 9]), type: 'image/webp', etag: '"v2"' };
  const file = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(file.fromDevice, false);
  assert.deepEqual(bytesOf(file), [9, 9]);
  assert.equal([...storage.kept.values()][0].etag, '"v2"');
});

test('refresh: true downloads again even when the device has a copy', async () => {
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(memoryStorage());
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  const file = await GameFuse.downloadFile('maps/forest.webp', { store: true, refresh: true });
  assert.equal(file.fromDevice, false);
  assert.equal(state.hits[1].ifNoneMatch, undefined);
});

test('with no connection the copy on the device is used; without a copy it fails in plain words', async () => {
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(memoryStorage());
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  state.down = true;
  const file = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(file.fromDevice, true);
  assert.deepEqual(bytesOf(file), [1, 2, 3, 4, 5]);
  await assert.rejects(GameFuse.downloadFile('data/level 1.json', { store: true }), /could not be reached/);
  await assert.rejects(GameFuse.downloadFile('maps/forest.webp'), /could not be reached/);
});

test('when GameFuse is busy or a download limit is reached, the copy on the device is used', async () => {
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(memoryStorage());
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  for (const status of [429, 503]) {
    state.status = status;
    assert.equal((await GameFuse.downloadFile('maps/forest.webp', { store: true, refresh: true })).fromDevice, true);
  }
  state.status = 429;
  await assert.rejects(GameFuse.downloadFile('data/level 1.json'), /try again in 30 seconds/);
  state.status = 410;
  await assert.rejects(GameFuse.downloadFile('data/level 1.json'), /took them offline/);
});

test('a new file key made on the Files tab is fetched once and the download goes through', async () => {
  const { GameFuse } = await newSdk();
  state.key = 'gfk_ffffffffffffffffffffffffffffffff';
  const before = state.verifies;
  const file = await GameFuse.downloadFile('maps/forest.webp');
  assert.deepEqual(bytesOf(file), [1, 2, 3, 4, 5]);
  assert.equal(state.verifies, before + 1);
  assert.equal(state.hits.length, 2);
  assert.equal(GameFuse.Instance.filesKey, state.key);
});

test('a missing file fails with a plain message, and its kept copy is removed', async () => {
  const storage = memoryStorage();
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(storage);
  await assert.rejects(GameFuse.downloadFile('maps/nope.webp'), /There is no game file at maps\/nope\.webp/);
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  delete state.files['maps/forest.webp'];
  await assert.rejects(GameFuse.downloadFile('maps/forest.webp', { store: true, refresh: true }), /There is no game file/);
  assert.equal(storage.kept.size, 0);
});

test('paths that leave the game\'s files are refused before anything is sent', async () => {
  const { GameFuse } = await newSdk();
  for (const path of ['', '../secret', 'maps/../../x', '/maps/a.png', 'maps//a.png', 'maps\\a.png', 'a.png?key=1', './a.png']) {
    await assert.rejects(GameFuse.downloadFile(path), /is not a game file path/, path);
  }
  assert.equal(state.hits.length, 0);
});

test('downloading before setUpGame says to call setUpGame', async () => {
  const { GameFuse } = await newSdk({ setUp: false });
  await assert.rejects(GameFuse.downloadFile('maps/forest.webp'), /Call GameFuse\.setUpGame/);
});

test('an older GameFuse server without game files is reported plainly', async () => {
  state.noFiles = true;
  const { GameFuse } = await newSdk();
  await assert.rejects(GameFuse.downloadFile('maps/forest.webp'), /does not have game files/);
});

test('with a callback it reports (message, hasError, file) and never rejects', async () => {
  const { GameFuse } = await newSdk();
  const good = await new Promise((resolve) => GameFuse.downloadFile('maps/forest.webp', (message, hasError, file) => resolve({ message, hasError, file })));
  assert.equal(good.hasError, false);
  assert.equal(good.message, 'maps/forest.webp downloaded');
  assert.deepEqual(bytesOf(good.file), [1, 2, 3, 4, 5]);
  const bad = await new Promise((resolve) => GameFuse.downloadFile('maps/nope.webp', {}, (message, hasError, file) => resolve({ message, hasError, file })));
  assert.equal(bad.hasError, true);
  assert.match(bad.message, /There is no game file/);
  assert.equal(bad.file, undefined);
});

test('deleteFileFromDevice and clearFilesOnDevice remove kept copies', async () => {
  const storage = memoryStorage();
  const { GameFuse, GameFuseFiles } = await newSdk();
  GameFuseFiles.setStorage(storage);
  storage.kept.set('https://other.example/file', { bytes: new ArrayBuffer(1), etag: '', type: '' });
  await GameFuse.downloadFile('maps/forest.webp', { store: true });
  await GameFuse.downloadFile('data/level 1.json', { store: true });
  assert.equal(await GameFuse.deleteFileFromDevice('maps/forest.webp'), true);
  assert.equal(await GameFuse.isFileOnDevice('maps/forest.webp'), false);
  assert.equal(await GameFuse.isFileOnDevice('data/level 1.json'), true);
  await GameFuse.clearFilesOnDevice();
  assert.deepEqual([...storage.kept.keys()], ['https://other.example/file'], 'only this game\'s copies go');
});

test('getFileUrl gives the address with the key, for tags and loaders', async () => {
  const { GameFuse } = await newSdk();
  const address = await GameFuse.getFileUrl('data/level 1.json');
  assert.equal(address, `${base}/_gamefuse/files/${GAME_ID}/data/level%201.json?key=${state.key}`);
  assert.equal(state.hits.length, 0);
});

test('the browser\'s Cache Storage is the default place files are kept', async () => {
  const caches = fakeCaches();
  const { GameFuse } = await newSdk({ extra: { caches } });
  const first = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(first.onDevice, true);
  assert.equal(caches.boxes.get('gamefuse-files').size, 1);
  const second = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.equal(second.fromDevice, true);
  assert.deepEqual(bytesOf(second), [1, 2, 3, 4, 5]);
  assert.equal(second.type, 'image/webp');
  assert.equal(state.hits[1].ifNoneMatch, '"v1"');
  assert.equal(await GameFuse.isFileOnDevice('maps/forest.webp'), true);
  await GameFuse.clearFilesOnDevice();
  assert.equal(caches.boxes.get('gamefuse-files').size, 0);
});

test('store: true where nothing can be kept says so, and a full device still gives the file', async () => {
  const { GameFuse, GameFuseFiles } = await newSdk();
  await assert.rejects(GameFuse.downloadFile('maps/forest.webp', { store: true }), /cannot be kept on this device/);
  const full = memoryStorage();
  full.put = () => { throw new Error('quota'); };
  GameFuseFiles.setStorage(full);
  const file = await GameFuse.downloadFile('maps/forest.webp', { store: true });
  assert.deepEqual(bytesOf(file), [1, 2, 3, 4, 5]);
  assert.equal(file.onDevice, false);
});
