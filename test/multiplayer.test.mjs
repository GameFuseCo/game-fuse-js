// The multiplayer client against the real multiplayer host and a fake GameFuse API (the shared
// SDK test stack from game-fuse-rails). The test room seats 2, holds a dropped seat for 3 seconds,
// echoes messages to everyone as { from, data }, and has 'end', 'kickme' and 'whoami' messages.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { GameFuseMultiplayer, GameFuseRoom } from '../V3/gameFuseMultiplayer.js';
import { startStack, newClient, newPlayer, matchedPair, inbox, nextEvent, until, leaveAll, sleep } from './helpers.mjs';

let stack;
before(async () => { stack = await startStack(); });
after(async () => { await stack?.close(); });

// ---- signing in ---------------------------------------------------------------------------

test('signInAsGuest makes a guest once and reuses the saved one', async () => {
  const storage = GameFuseMultiplayer.memoryStorage();
  const calls = [];
  const fetchSpy = (url, init) => { calls.push(String(url)); return fetch(url, init); };

  const first = newClient(stack, { localStorage: storage, fetch: fetchSpy });
  await first.signInAsGuest();
  assert.ok(first.token, 'has a token');
  assert.equal(first.isGuest, true);
  assert.equal(storage.getItem(`gamefuse.guest.${stack.gameId}`), first.token);
  assert.equal(calls.filter((url) => url.endsWith('/api/v3/users/guest')).length, 1);

  const second = newClient(stack, { localStorage: storage, fetch: fetchSpy });
  await second.signInAsGuest();
  assert.equal(second.token, first.token, 'the saved guest is reused');
  assert.equal(calls.filter((url) => url.endsWith('/api/v3/users/guest')).length, 1, 'no second guest was made');

  // and the saved guest can play
  const ticket = await second.ticket();
  assert.ok(ticket.ticket);
  assert.match(ticket.host_url, /^ws:\/\/localhost:\d+$/);
});

test('signInAsGuest with a wrong game token fails clearly', async () => {
  const mp = newClient(stack, { gameToken: 'wrong' });
  await assert.rejects(mp.signInAsGuest(), /game id and token do not match/);
});

test('joining before signing in fails with a clear error', async () => {
  const mp = newClient(stack);
  await assert.rejects(mp.joinQueue('1v1'), /Sign in before joining/);
  await assert.rejects(mp.createRoom(), /Sign in before joining/);
  await assert.rejects(mp.joinRoom('ABCDEF'), /Sign in before joining/);
});

test('a saved guest GameFuse no longer knows is replaced, and the join goes ahead (401 retry)', async () => {
  const storage = GameFuseMultiplayer.memoryStorage();
  storage.setItem(`gamefuse.guest.${stack.gameId}`, 'a-guest-that-was-deleted');
  const mp = newClient(stack, { localStorage: storage });
  await mp.signInAsGuest();
  assert.equal(mp.token, 'a-guest-that-was-deleted');
  const ticket = await mp.ticket();
  assert.ok(ticket.ticket);
  assert.notEqual(mp.token, 'a-guest-that-was-deleted');
  assert.equal(storage.getItem(`gamefuse.guest.${stack.gameId}`), mp.token);
});

test('useToken plays as an existing GameFuse player; a bad token is refused (no guest retry)', async () => {
  const guest = await newPlayer(stack);
  const mp = newClient(stack);
  mp.useToken(guest.token);
  assert.equal(mp.isGuest, false);
  assert.ok((await mp.ticket()).ticket);

  const bad = newClient(stack);
  bad.useToken('not-a-real-token');
  await assert.rejects(bad.ticket(), /Sign in first/);
});

test('useToken() with no argument uses the player signed in with the GameFuse SDK', async () => {
  const guest = await newPlayer(stack);
  globalThis.GameFuseUser = { CurrentUser: { getAuthenticationToken: () => guest.token } };
  try {
    const mp = newClient(stack);
    mp.useToken();
    assert.equal(mp.token, guest.token);
    globalThis.GameFuseUser = { CurrentUser: { getAuthenticationToken: () => '' } };
    assert.throws(() => newClient(stack).useToken(), /nobody is signed in/);
  } finally {
    delete globalThis.GameFuseUser;
  }
});

test('loads as a plain <script> next to the V3 SDK: takes the game from GameFuse.setUpGame and the token from GameFuseUser', async () => {
  // Run the files the way a browser does with script tags: one shared global scope.
  const context = vm.createContext({ fetch, WebSocket, URL, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout, console });
  for (const file of ['gameFuseUser.js', 'gameFuseMultiplayer.js']) {
    vm.runInContext(readFileSync(new URL(`../V3/${file}`, import.meta.url), 'utf8'), context, { filename: file });
  }
  const guest = await newPlayer(stack);
  // A stand-in for GameFuse after setUpGame (V3/gameFuse.js needs the SDK's environment.js to load).
  vm.runInContext(`
    class GameFuse {
      static get Instance() { return this._instance ??= { id: ${JSON.stringify(String(stack.gameId))}, token: ${JSON.stringify(stack.gameToken)} }; }
      static getGameId() { return this.Instance.id; }
      static getGameToken() { return this.Instance.token; }
      static getBaseURL() { return ${JSON.stringify(stack.apiUrl)} + '/api/v3'; }
    }
    GameFuseUser.CurrentUser.setAuthenticationTokenInternal(${JSON.stringify(guest.token)});
    GameFuseUser.CurrentUser.setSignedInInternal();
  `, context);
  const result = await vm.runInContext(`(async () => {
    const mp = new GameFuseMultiplayer();
    mp.useToken();
    const ticket = await mp.ticket();
    return { gameId: mp.gameId, apiUrl: mp.apiUrl, token: mp.token, gotTicket: Boolean(ticket.ticket), room: typeof GameFuseRoom };
  })()`, context);
  assert.deepEqual({ ...result }, { gameId: String(stack.gameId), apiUrl: stack.apiUrl, token: guest.token, gotTicket: true, room: 'function' });
});

test('the constructor needs a game', () => {
  assert.throws(() => new GameFuseMultiplayer({ gameToken: 'x' }), /needs \{ gameId, gameToken \}/);
});

// ---- joining ----------------------------------------------------------------------------

test('joinQueue matches two players: hello gives me, seat and code; both see the players', async () => {
  const [a, b] = await Promise.all([newPlayer(stack), newPlayer(stack)]);
  const [roomA, roomB] = await Promise.all([a.joinQueue('1v1', { clientVersion: '1', skin: 'red' }), b.joinQueue('1v1', { clientVersion: '1' })]);
  try {
    assert.ok(roomA instanceof GameFuseRoom);
    assert.match(roomA.code, /^[A-Z0-9]{6}$/);
    assert.equal(roomA.code, roomB.code);
    assert.ok(roomA.me.id && roomB.me.id);
    assert.notEqual(roomA.me.id, roomB.me.id);
    assert.equal(typeof roomA.me.name, 'string');
    assert.deepEqual([roomA.me.seat, roomB.me.seat].sort(), [0, 1]);
    assert.equal(roomA.reconnectSeconds, 3);

    // 'players' is replayed to a listener added after it arrived
    const lists = [];
    roomA.on('players', (list) => lists.push(list));
    assert.ok(lists.length >= 1, 'the latest list is given to a listener added late');
    const players = await until(() => lists.find((list) => list.length === 2), 'both players in the list');
    assert.deepEqual(players.map((p) => p.id).sort(), [roomA.me.id, roomB.me.id].sort());
    for (const player of players) {
      assert.equal(player.connected, true);
      assert.equal(typeof player.name, 'string');
      assert.ok(player.seat === 0 || player.seat === 1);
    }

    // the room code got the join options
    const inboxA = inbox(roomA);
    roomA.send('whoami');
    const you = await inboxA.next('you');
    assert.equal(you.id, roomA.me.id);
    assert.equal(you.seat, roomA.me.seat);
    assert.deepEqual(you.options, { clientVersion: '1', skin: 'red' });
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('messages arrive before a listener is added are kept for it (start / joined broadcasts)', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  try {
    await sleep(300); // 'joined' and 'started' arrive with nobody listening
    const inboxA = inbox(roomA);
    const started = await inboxA.next('started');
    assert.equal(started.roomCode, roomA.code);
    assert.deepEqual(started.players.map((p) => p.id).sort(), [roomA.me.id, roomB.me.id].sort());
    assert.ok(inboxA.ofType('joined').length >= 1);
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('messages round-trip both ways with nested objects, arrays, numbers, strings, booleans and null', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  try {
    const inboxA = inbox(roomA);
    const inboxB = inbox(roomB);
    const payload = {
      text: 'héllo 🎮', empty: '', int: 42, negative: -7, big: 70000, bigger: 2 ** 40, float: 3.25, tiny: -0.001,
      yes: true, no: false, nothing: null,
      list: [1, 'two', [3, [4]], { five: 5 }], nested: { a: { b: { c: [true, null] } } },
    };
    roomA.send('state', payload);
    const atB = await inboxB.next('state');
    assert.deepEqual(atB, { from: roomA.me.id, data: payload });
    const atA = await inboxA.next('state');
    assert.deepEqual(atA, { from: roomA.me.id, data: payload });

    roomB.send('reply', [1, 2, { three: 'drei' }]);
    assert.deepEqual(await inboxA.next('reply'), { from: roomB.me.id, data: [1, 2, { three: 'drei' }] });
    roomB.send('number', 5);
    assert.deepEqual(await inboxA.next('number'), { from: roomB.me.id, data: 5 });
    roomB.send('nodata');
    const nodata = await inboxA.next('nodata');
    assert.equal(nodata.from, roomB.me.id);
    assert.equal(nodata.data, undefined);

    assert.throws(() => roomA.send(''), /non-empty string/);
    assert.throws(() => roomA.send(5, {}), /non-empty string/);
    assert.throws(() => roomA.on('nope', () => {}), /there is no "nope" event/);
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('createRoom + joinRoom by code; createRoom(options) and createRoom(gameMode, options)', async () => {
  const [host, friend] = await Promise.all([newPlayer(stack), newPlayer(stack)]);
  const created = await host.createRoom({ clientVersion: '1', role: 'host' });
  let joined;
  try {
    assert.match(created.code, /^[A-Z0-9]{6}$/);
    joined = await friend.joinRoom(created.code, { clientVersion: '1' });
    assert.equal(joined.code, created.code);
    const inboxHost = inbox(created);
    const whoami = inbox(joined);
    joined.send('hi', { n: 1 });
    assert.deepEqual(await inboxHost.next('hi'), { from: joined.me.id, data: { n: 1 } });
    created.send('whoami');
    assert.deepEqual((await inboxHost.next('you')).options, { clientVersion: '1', role: 'host' });
    assert.equal(whoami.ofType('you').length, 0, '"you" goes to the asker only');
  } finally {
    await leaveAll(created, joined);
  }

  // a game mode with no room code of its own falls back to "default"
  const other = await newPlayer(stack);
  const moded = await other.createRoom('superpong', { clientVersion: '1' });
  try {
    assert.match(moded.code, /^[A-Z0-9]{6}$/);
  } finally {
    await leaveAll(moded);
  }
});

test('joinRoom with a code that does not exist fails with a clear error', async () => {
  const mp = await newPlayer(stack);
  await assert.rejects(mp.joinRoom('ZZZZZZ'), (error) => {
    assert.match(error.message, /no open room with the code ZZZZZZ/);
    assert.equal(error.status, 404);
    return true;
  });
});

test('leaveQueue cancels a join that is still waiting (code "cancelled")', async () => {
  // Only the host's findRoom matchmaking keeps /join open; the test room has none, so the
  // waiting request is simulated: the abort path is what is being tested.
  const mp = await newPlayer(stack, {
    fetch: (url, init) => (String(url).endsWith('/join')
      ? new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
      : fetch(url, init)),
  });
  const joining = mp.joinQueue('1v1');
  await until(() => mp.waiting, 'the join to be waiting');
  mp.leaveQueue();
  await assert.rejects(joining, (error) => error.code === 'cancelled' && /left the queue/.test(error.message));
  assert.equal(mp.waiting, null);
});

test('a refused join carries the server\'s reason as error.code', async () => {
  const mp = await newPlayer(stack, {
    fetch: (url, init) => (String(url).endsWith('/join')
      ? Promise.resolve(new Response(JSON.stringify({ error: 'No one is online right now.', reason: 'no_match' }), { status: 408 }))
      : fetch(url, init)),
  });
  await assert.rejects(mp.joinQueue('1v1'), (error) => error.code === 'no_match' && error.status === 408);
});

// ---- leaving and closing ----------------------------------------------------------------

test('room.leave() closes with "left"; the other player hears left/quit', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  try {
    const inboxB = inbox(roomB);
    const closed = nextEvent(roomA, 'closed');
    roomA.leave();
    assert.deepEqual(await closed, ['left', undefined]);
    assert.equal(roomA.closed, true);
    assert.deepEqual(await inboxB.next('left'), { id: roomA.me.id, how: 'quit' });
    roomA.send('ignored', {}); // sending after closing does nothing
    roomA.leave(); // and leaving twice is fine
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('"end" ends the room for everyone: closed "ended"', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  const closedA = nextEvent(roomA, 'closed');
  const closedB = nextEvent(roomB, 'closed');
  roomA.send('end', { winner: roomA.me.id });
  assert.equal((await closedA)[0], 'ended');
  assert.equal((await closedB)[0], 'ended');
});

test('"kickme" kicks only that player: closed "kicked" with the room code\'s reason', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  try {
    const inboxB = inbox(roomB);
    const closed = nextEvent(roomA, 'closed');
    roomA.send('kickme');
    assert.deepEqual(await closed, ['kicked', 'asked to']);
    const left = await inboxB.next('left');
    assert.equal(left.id, roomA.me.id);
    assert.equal(roomB.closed, false);
  } finally {
    await leaveAll(roomA, roomB);
  }
});

// ---- connection drops ------------------------------------------------------------------

test('a dropped connection reconnects by itself: reconnecting, reconnected, and messages flow again', async () => {
  const [roomA, roomB] = await matchedPair(stack);
  try {
    const inboxA = inbox(roomA);
    const inboxB = inbox(roomB);
    const tokenBefore = roomA.inner.reconnectionToken;
    const reconnecting = nextEvent(roomA, 'reconnecting');
    const reconnected = nextEvent(roomA, 'reconnected', 10000);

    roomA.inner.ws.close(); // the socket goes away without a goodbye to the room

    await reconnecting;
    assert.equal(roomA.reconnecting, true);
    roomA.send('lost', {}); // not sent while the connection is down
    assert.deepEqual(await inboxB.next('dropped'), { id: roomA.me.id });

    await reconnected;
    assert.equal(roomA.reconnecting, false);
    assert.equal(roomA.closed, false);
    assert.notEqual(roomA.inner.reconnectionToken, tokenBefore);
    assert.deepEqual(await inboxB.next('returned'), { id: roomA.me.id });

    roomA.send('after', { ok: 1 });
    assert.deepEqual(await inboxB.next('after'), { from: roomA.me.id, data: { ok: 1 } });
    roomB.send('back', 'at you');
    assert.deepEqual(await inboxA.next('back'), { from: roomB.me.id, data: 'at you' });
    assert.equal(inboxB.ofType('lost').length, 0);
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('with autoReconnect off a drop closes the room with "lost"', async () => {
  const [a, b] = await Promise.all([newPlayer(stack, { autoReconnect: false }), newPlayer(stack)]);
  const [roomA, roomB] = await Promise.all([a.joinQueue('1v1'), b.joinQueue('1v1')]);
  try {
    const closed = nextEvent(roomA, 'closed');
    roomA.inner.ws.close();
    assert.equal((await closed)[0], 'lost');
  } finally {
    await leaveAll(roomA, roomB);
  }
});

test('resume() gets a reloaded page back into its room; with nothing saved it returns null', async () => {
  const sessionStorage = GameFuseMultiplayer.memoryStorage();
  const [a, b] = await Promise.all([newPlayer(stack, { sessionStorage }), newPlayer(stack)]);
  assert.equal(await a.resume(), null);
  const [roomA, roomB] = await Promise.all([a.joinQueue('1v1'), b.joinQueue('1v1')]);
  let resumed;
  try {
    const saved = sessionStorage.getItem(`gamefuse.room.${stack.gameId}`);
    assert.deepEqual(Object.keys(JSON.parse(saved)).sort(), ['hostUrl', 'token']);
    // "reload": the old page's socket dies without leaving (and the old page does nothing more),
    // and the new page, with the same tab storage, resumes
    roomA.session.autoReconnect = false;
    const lost = nextEvent(roomA, 'closed');
    roomA.inner.ws.close();
    await lost;
    sessionStorage.setItem(`gamefuse.room.${stack.gameId}`, saved);
    const reloaded = newClient(stack, { sessionStorage });
    reloaded.useToken(a.token);
    resumed = await reloaded.resume();
    assert.ok(resumed, 'resumed');
    assert.equal(resumed.code, roomA.code);
    assert.equal(resumed.me.id, roomA.me.id);
    const inboxB = inbox(roomB);
    resumed.send('again', 1);
    assert.deepEqual(await inboxB.next('again'), { from: roomA.me.id, data: 1 });
  } finally {
    await leaveAll(resumed, roomB);
  }
  // after leaving on purpose there is nothing to resume
  const later = newClient(stack, { sessionStorage });
  assert.equal(await later.resume(), null);
});
