// The one-file builds (gameFuseFull.js / .min.js, at the root and in V3) are made from the V3 source
// files, carry every class and load as plain <script>s. Run `npm run build` if these fail.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const START = '/* ---- GameFuse Multiplayer (V3/gameFuseMultiplayer.js, added by `npm run build`) ---- */';
const END = '/* ---- end of GameFuse Multiplayer ---- */';

for (const file of ['gameFuseFull.js', 'V3/gameFuseFull.js']) {
  test(`${file} has the current multiplayer client`, () => {
    const text = read(file);
    const section = text.slice(text.indexOf(START) + START.length, text.indexOf(END)).trim();
    assert.ok(text.includes(START) && text.includes(END), 'has the multiplayer section');
    assert.equal(section, read('V3/gameFuseMultiplayer.js').replace(/^﻿/, '').trim(), 'out of date: run npm run build');
  });
}

const P2P_START = '/* ---- GameFuse P2P Multiplayer (V3/gameFuseP2PMultiplayer.js, added by `npm run build`) ---- */';
const P2P_END = '/* ---- end of GameFuse P2P Multiplayer ---- */';

for (const file of ['gameFuseFull.js', 'V3/gameFuseFull.js']) {
  test(`${file} has the current P2P multiplayer client`, () => {
    const text = read(file);
    assert.ok(text.includes(P2P_START) && text.includes(P2P_END), 'has the P2P multiplayer section');
    const section = text.slice(text.indexOf(P2P_START) + P2P_START.length, text.indexOf(P2P_END)).trim();
    assert.equal(section, read('V3/gameFuseP2PMultiplayer.js').replace(/^\uFEFF/, '').trim(), 'out of date: run npm run build');
  });
}

const ERRORS_START = '/* ---- GameFuse Errors (V3/gameFuseErrors.js, added by `npm run build`) ---- */';
const ERRORS_END = '/* ---- end of GameFuse Errors ---- */';

for (const file of ['gameFuseFull.js', 'V3/gameFuseFull.js']) {
  test(`${file} has the current error catcher`, () => {
    const text = read(file);
    assert.ok(text.includes(ERRORS_START) && text.includes(ERRORS_END), 'has the errors section');
    const section = text.slice(text.indexOf(ERRORS_START) + ERRORS_START.length, text.indexOf(ERRORS_END)).trim();
    assert.equal(section, read('V3/gameFuseErrors.js').replace(/^﻿/, '').trim(), 'out of date: run npm run build');
  });
}

for (const file of ['gameFuseFull.js', 'gameFuseFull.min.js', 'V3/gameFuseFull.js', 'V3/gameFuseFull.min.js']) {
  test(`${file} loads as a script and has the SDK and GameFuseMultiplayer`, () => {
    const context = vm.createContext({ console, fetch, WebSocket, URL, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout });
    vm.runInContext(read(file), context, { filename: file });
    const found = vm.runInContext(`({
      sdk: typeof GameFuse + typeof GameFuseUser,
      multiplayer: typeof GameFuseMultiplayer + typeof GameFuseRoom,
      p2p: typeof GameFuseP2PMultiplayer + typeof GameFuseP2PSession + typeof new GameFuseP2PMultiplayer({ gameId: 1, gameToken: 'x' }).joinQueue,
      errors: typeof GameFuseErrors + typeof GameFuse.catchErrors + typeof GameFuse.sendError,
      social: [typeof GameFuseFriendRequest, typeof GameFuseChat, typeof GameFuseMessage, typeof GameFuseGroup, typeof GameFuseGroupInvite, typeof GameFuseGroupJoinRequest, typeof GameFuseGameRound, typeof GameFuseJsonHelper].join(),
      baseUrl: GameFuse.getBaseURL(),
      roundTrip: GameFuseMsgpack.decode(GameFuseMsgpack.encode({ a: [1, 'x', null] })),
    })`, context);
    assert.equal(found.sdk, 'functionfunction');
    assert.equal(found.multiplayer, 'functionfunction');
    assert.equal(found.p2p, 'functionfunctionfunction', 'P2P multiplayer is in the file and finds the multiplayer client');
    assert.equal(found.errors, 'functionfunctionfunction');
    assert.equal(found.social, Array(8).fill('function').join(), 'friends, chat, groups and game rounds are in the file');
    assert.equal(found.baseUrl, 'https://gamefuse.co/api/v3', 'works without environment.js');
    assert.deepEqual(JSON.parse(JSON.stringify(found.roundTrip)), { a: [1, 'x', null] });
  });
}

test('the built files match the V3 sources (run `npm run build` if this fails)', async () => {
  const { build } = await import('../scripts/build.mjs');
  const files = await build();
  for (const dir of ['', 'V3/']) {
    for (const [name, text] of Object.entries(files)) assert.equal(read(dir + name), text, `${dir}${name} is out of date`);
  }
});

test('require() of the one-file build gives every class', async () => {
  const { createRequire } = await import('node:module');
  const sdk = createRequire(import.meta.url)('../gameFuseFull.js');
  for (const name of ['GameFuse', 'GameFuseUser', 'GameFuseGroup', 'GameFuseChat', 'GameFuseGameRound', 'GameFuseFriendRequest', 'GameFuseErrors', 'GameFuseMultiplayer', 'GameFuseP2PMultiplayer', 'GameFuseP2PSession']) {
    assert.equal(typeof sdk[name], 'function', name);
  }
});
