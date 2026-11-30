// This SDK's client and the reference browser client (game-fuse-rails/multiplayer/client,
// built on colyseus.js) in the same rooms, to prove they speak the same protocol.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GameFuseRoom } from '../V3/gameFuseMultiplayer.js';
import { MULTIPLAYER_DIR, multiplayerDirExists, startStack, newPlayer, inbox, nextEvent, leaveAll } from './helpers.mjs';

const skip = multiplayerDirExists() ? false : 'game-fuse-rails/multiplayer is not available';

let stack;
let Reference;
before(async () => {
  if (skip) return;
  ({ GameFuseMultiplayer: Reference } = await import(pathToFileURL(path.join(MULTIPLAYER_DIR, 'client', 'gamefuse-multiplayer.js')).href));
  stack = await startStack();
});
after(async () => { await stack?.close(); });

async function referencePlayer() {
  const mp = new Reference({ apiUrl: stack.apiUrl, gameId: stack.gameId, gameToken: stack.gameToken });
  await mp.signInAsGuest();
  return mp;
}

test('a reference-client player and an SDK player match in a queue and talk both ways', { skip }, async () => {
  const [ref, ours] = await Promise.all([referencePlayer(), newPlayer(stack)]);
  const [refRoom, ourRoom] = await Promise.all([ref.joinQueue('1v1', { clientVersion: '1' }), ours.joinQueue('1v1', { clientVersion: '1' })]);
  try {
    assert.ok(ourRoom instanceof GameFuseRoom);
    assert.equal(ourRoom.code, refRoom.code);
    assert.deepEqual([ourRoom.me.seat, refRoom.me.seat].sort(), [0, 1]);

    const refInbox = inbox(refRoom);
    const ourInbox = inbox(ourRoom);
    const payload = { s: 'héllo 🎮', n: [0, -1, 255, 65536, -70000, 2 ** 40, 1.5], b: [true, false], z: null, o: { deep: { er: ['x'] } } };

    ourRoom.send('fromSdk', payload);
    assert.deepEqual(await refInbox.next('fromSdk'), { from: ourRoom.me.id, data: payload });

    refRoom.send('fromReference', payload);
    assert.deepEqual(await ourInbox.next('fromReference'), { from: refRoom.me.id, data: payload });

    // both see the same player list
    const [ourPlayers] = await nextEvent(ourRoom, 'players');
    const [refPlayers] = await nextEvent(refRoom, 'players');
    assert.deepEqual(ourPlayers, refPlayers);
  } finally {
    await leaveAll(ourRoom, refRoom);
  }
});

test('a reference-client room joined by code from the SDK, and the reverse; leaving is seen as "quit"', { skip }, async () => {
  // reference creates, SDK joins
  const [ref, ours] = await Promise.all([referencePlayer(), newPlayer(stack)]);
  const refRoom = await ref.createRoom({ clientVersion: '1' });
  const ourRoom = await ours.joinRoom(refRoom.code, { clientVersion: '1' });
  const refInbox = inbox(refRoom);
  const closed = nextEvent(ourRoom, 'closed');
  ourRoom.leave();
  assert.equal((await closed)[0], 'left');
  assert.deepEqual(await refInbox.next('left'), { id: ourRoom.me.id, how: 'quit' });
  await leaveAll(refRoom);

  // SDK creates, reference joins
  const [ref2, ours2] = await Promise.all([referencePlayer(), newPlayer(stack)]);
  const ourRoom2 = await ours2.createRoom({ clientVersion: '1' });
  const refRoom2 = await ref2.joinRoom(ourRoom2.code, { clientVersion: '1' });
  const ourInbox2 = inbox(ourRoom2);
  const refClosed = nextEvent(refRoom2, 'closed');
  refRoom2.leave();
  assert.equal((await refClosed)[0], 'left');
  assert.deepEqual(await ourInbox2.next('left'), { id: refRoom2.me.id, how: 'quit' });
  await leaveAll(ourRoom2);
});

test('the SDK player drops and reconnects while the reference player stays; "end" closes both', { skip }, async () => {
  const [ref, ours] = await Promise.all([referencePlayer(), newPlayer(stack)]);
  const [refRoom, ourRoom] = await Promise.all([ref.joinQueue('1v1', { clientVersion: '1' }), ours.joinQueue('1v1', { clientVersion: '1' })]);
  const refInbox = inbox(refRoom);
  const ourInbox = inbox(ourRoom);
  const reconnected = nextEvent(ourRoom, 'reconnected', 10000);
  ourRoom.inner.ws.close();
  assert.deepEqual(await refInbox.next('dropped'), { id: ourRoom.me.id });
  await reconnected;
  assert.deepEqual(await refInbox.next('returned'), { id: ourRoom.me.id });

  refRoom.send('still', 'here');
  assert.deepEqual(await ourInbox.next('still'), { from: refRoom.me.id, data: 'here' });

  const ourClosed = nextEvent(ourRoom, 'closed');
  const refClosed = nextEvent(refRoom, 'closed');
  ourRoom.send('end');
  assert.equal((await ourClosed)[0], 'ended');
  assert.equal((await refClosed)[0], 'ended');
});
