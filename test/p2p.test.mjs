// P2P Multiplayer: real sessions against the shared SDK test stack from game-fuse-rails (a fake
// GameFuse API plus the real multiplayer host running GameFuse's built-in relay room code, which
// only forwards the players' messages).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '../V3/gameFuseP2PMultiplayer.js';
import { startStack, nextEvent, until, leaveAll, sleep } from './helpers.mjs';

const { GameFuseP2PMultiplayer, GameFuseP2PSession } = sdk;

let stack;
before(async () => { stack = await startStack(); });
after(async () => { await stack?.close(); });

let queueNumber = 0;
const newQueue = () => `duel${Date.now() % 100000}x${queueNumber++}`; // a queue nobody else is waiting in

// A new guest of the stack's P2P Multiplayer game, signed in and ready to join.
async function newPlayer(options = {}) {
  const p2p = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.relayGameId, gameToken: stack.relayGameToken, ...options });
  await p2p.signInAsGuest();
  return p2p;
}

// Everyone is in, and every client can reach the host.
function connected(sessions, count = sessions.length) {
  return until(
    () => sessions.every((s) => s.players.length === count && s.players.filter((p) => p.connected).length === count && (s.isHost || s.connected)),
    `${count} connected players in every session (got ${JSON.stringify(sessions.map((s) => s.players.map((p) => [p.id, p.connected])))})`,
    20_000,
  );
}

// A private room of `count` players, all connected. The first one is the host.
async function newRoom(count, { maxPlayers = count, hostOptions = {} } = {}) {
  const host = await (await newPlayer(hostOptions)).createRoom({ maxPlayers, options: { seat: 'host' } });
  const sessions = [host];
  for (let i = 1; i < count; i++) {
    sessions.push(await (await newPlayer()).joinRoom(host.code, { options: { n: i } }));
  }
  await connected(sessions);
  return sessions;
}

// Collects a session's messages so a test can wait for one.
function inbox(session) {
  const messages = []; // [{ type, data, from }]  from: the sending player's id
  session.on('message', (type, data, from) => messages.push({ type, data, from: from.id }));
  return {
    messages,
    ofType: (type) => messages.filter((m) => m.type === type),
    next: (type, nth = 1, timeoutMs = 8000) => until(() => messages.filter((m) => m.type === type)[nth - 1], `message "${type}" number ${nth} (got ${JSON.stringify(messages)})`, timeoutMs),
  };
}

// Everything this player's SDK sends to the multiplayer server from now on: [{ type, data }].
function watchSends(session) {
  const sent = [];
  const realSend = session.link.room.send;
  session.link.room.send = function (type, data) {
    sent.push({ type, data });
    return realSend.call(this, type, data);
  };
  return sent;
}

// Every call this player's SDK makes to GameFuse or the multiplayer server from now on: [{ method, path }].
// answer(path) may return { status, body } to answer a call itself.
function watchCalls(p2p, answer = () => null) {
  const calls = [];
  const wrap = (real) => async (url, init) => {
    const call = { method: init?.method ?? 'GET', path: new URL(url).pathname };
    calls.push(call);
    const own = answer(call.path);
    if (own) return { ok: own.status < 400, status: own.status, json: async () => own.body ?? {} };
    return real(url, init);
  };
  p2p.fetch = wrap(p2p.fetch);
  p2p.multiplayer.fetch = wrap(p2p.multiplayer.fetch);
  return calls;
}

// The player goes without a word: no leave(), its connection to the multiplayer server just stops.
function vanish(session) {
  session.link.room.inner.leave(false);
}

test(`two players matched through the queue; send, sendTo, broadcast and the round`, async (t) => {
  const queue = newQueue();
  const a = await (await newPlayer()).joinQueue(queue, { maxPlayers: 2, clientVersion: '1', options: { skin: 'red' } });
  const b = await (await newPlayer()).joinQueue(queue, { maxPlayers: 2, clientVersion: '1', options: { skin: 'blue' } });
  t.after(() => leaveAll(a, b));
  const [seenA, seenB] = [inbox(a), inbox(b)];
  b.send('early', { n: 1 }); // sent straight after joining: it reaches the host

  assert.equal(b.code, a.code, 'the second player joined the first one\'s room');
  assert.match(a.code, /^[A-Z0-9]{6}$/);
  assert.equal(a.transport, 'relay');
  assert.equal(b.transport, 'relay');
  assert.deepEqual(Object.keys(a.me).sort(), ['id', 'name', 'seat']);
  assert.equal(a.me.seat, 0);
  assert.equal(b.me.seat, 1);

  await connected([a, b]);
  assert.equal(a.isHost, true);
  assert.equal(b.isHost, false);
  assert.equal(a.host.id, a.me.id);
  assert.equal(b.host.id, a.me.id);
  assert.deepEqual(b.players.map((p) => p.id), [a.me.id, b.me.id]);
  assert.deepEqual(Object.keys(b.players[0]).sort(), ['connected', 'id', 'name', 'options', 'seat']);
  for (const s of [a, b]) assert.deepEqual(s.players.map((p) => p.options), [{ skin: 'red' }, { skin: 'blue' }], 'everyone sees what each player joined with, and nothing the SDK added');

  // a 'host' listener added later still hears who the host is
  assert.deepEqual((await nextEvent(b, 'host')).map((v, i) => (i === 0 ? v.id : v)), [a.me.id, false]);

  // send: to the host's game; on the host, to itself
  assert.deepEqual(await seenA.next('early'), { type: 'early', data: { n: 1 }, from: b.me.id });
  b.send('move', { x: 1 });
  assert.deepEqual(await seenA.next('move'), { type: 'move', data: { x: 1 }, from: b.me.id });
  a.send('move', { x: 2 });
  assert.deepEqual(await seenA.next('move', 2), { type: 'move', data: { x: 2 }, from: a.me.id });
  assert.equal(seenB.ofType('move').length, 0, 'send goes to the host only');

  // sendTo: both ways
  a.sendTo(b.me.id, 'hint', 'left');
  assert.deepEqual(await seenB.next('hint'), { type: 'hint', data: 'left', from: a.me.id });
  b.sendTo(a.me.id, 'thanks', [1, 2]);
  assert.deepEqual(await seenA.next('thanks'), { type: 'thanks', data: [1, 2], from: b.me.id });

  // broadcast: to everyone else, not to the sender
  a.broadcast('go', null);
  assert.deepEqual(await seenB.next('go'), { type: 'go', data: null, from: a.me.id });
  b.broadcast('ready', true);
  assert.deepEqual(await seenA.next('ready'), { type: 'ready', data: true, from: b.me.id });
  // messages arrive in order, so once these are in, anything sent before them would be in too
  a.sendTo(b.me.id, 'mark', 1);
  b.sendTo(a.me.id, 'mark', 2);
  await Promise.all([seenA.next('mark'), seenB.next('mark')]);
  assert.equal(seenA.ofType('go').length, 0);
  assert.equal(seenB.ofType('ready').length, 0);

  // the round GameFuse made for the match
  await until(() => a.round && b.round, 'the round on both players', 10_000);
  assert.ok(a.round.multiplayerGameRoundId);
  assert.deepEqual(b.round, a.round);
  assert.deepEqual(Object.keys(a.round.gameRoundIds).sort(), [String(a.me.id), String(b.me.id)].sort());
  assert.deepEqual((await nextEvent(a, 'round'))[0], a.round, 'a round listener added later gets it');

  // a third player asking for the same queue gets a room of their own: this one is full
  const c = await (await newPlayer()).joinQueue(queue, { maxPlayers: 2, clientVersion: '1' });
  t.after(() => leaveAll(c));
  assert.notEqual(c.code, a.code);
  assert.equal(c.isHost, true);
});

test(`three players; messages between two clients go through the host`, async (t) => {
  const [a, b, c] = await newRoom(3);
  t.after(() => leaveAll(a, b, c));
  const [seenA, seenB, seenC] = [inbox(a), inbox(b), inbox(c)];
  assert.deepEqual([a.isHost, b.isHost, c.isHost], [true, false, false]);
  assert.deepEqual([a.me.seat, b.me.seat, c.me.seat], [0, 1, 2]);
  assert.deepEqual(c.players.map((p) => p.id), [a.me.id, b.me.id, c.me.id]);

  b.sendTo(c.me.id, 'whisper', { to: 'c' });
  assert.deepEqual(await seenC.next('whisper'), { type: 'whisper', data: { to: 'c' }, from: b.me.id });

  c.broadcast('hello', 3);
  assert.deepEqual(await seenA.next('hello'), { type: 'hello', data: 3, from: c.me.id });
  assert.deepEqual(await seenB.next('hello'), { type: 'hello', data: 3, from: c.me.id });

  a.broadcast('start', {});
  assert.deepEqual(await seenB.next('start'), { type: 'start', data: {}, from: a.me.id });
  assert.deepEqual(await seenC.next('start'), { type: 'start', data: {}, from: a.me.id });

  b.send('input', 'jump');
  assert.deepEqual(await seenA.next('input'), { type: 'input', data: 'jump', from: b.me.id });

  // messages arrive in order, so once these are in, anything sent before them would be in too
  a.broadcast('mark', 1);
  b.sendTo(a.me.id, 'mark', 2);
  await Promise.all([seenA.next('mark'), seenB.next('mark'), seenC.next('mark')]);
  assert.equal(seenA.ofType('whisper').length, 0, 'the host\'s game does not get a message meant for another player');
  assert.equal(seenB.ofType('whisper').length, 0);
  assert.equal(seenC.ofType('hello').length, 0, 'the sender does not get its own broadcast');
  assert.equal(seenC.ofType('input').length + seenB.ofType('input').length, 0);

  // the third player has a game round too
  await until(() => [a, b, c].every((s) => s.round && Object.keys(s.round.gameRoundIds).length === 3), 'a game round for each of the three', 15_000);
  assert.deepEqual(Object.keys(c.round.gameRoundIds).sort(), [a.me.id, b.me.id, c.me.id].map(String).sort());
});

test(`setState and updateState reach the clients and a player who joins later; only the host may call them`, async (t) => {
  const [a, b] = await newRoom(2, { maxPlayers: 3 });
  t.after(() => leaveAll(a, b));
  const changesA = [];
  const changesB = [];
  a.on('state', (state, patch) => changesA.push({ state, patch }));
  b.on('state', (state, patch) => changesB.push({ state, patch }));
  assert.deepEqual(a.state, {});

  a.setState({ score: { red: 0, blue: 0 }, turn: 'red', board: [1, 2, 3], note: 'x' });
  // (a client's first 'state' event is the empty state it gets as it connects)
  await until(() => b.state.turn === 'red', 'the whole state on the client');
  assert.deepEqual(b.state, { score: { red: 0, blue: 0 }, turn: 'red', board: [1, 2, 3], note: 'x' });
  assert.deepEqual(changesB.at(-1), { state: b.state, patch: null }, 'patch is null for a whole new state');
  assert.deepEqual(changesA, [{ state: a.state, patch: null }], 'the host gets the event too');
  const before = changesB.length;

  // merge patch: objects merge key by key, null removes a key, arrays replace
  a.updateState({ score: { red: 2 }, note: null, board: [9], extra: { deep: { a: 1 } } });
  a.updateState({ extra: { deep: { b: 2 } } });
  await until(() => changesB.length === before + 2, 'both changes on the client');
  const expected = { score: { red: 2, blue: 0 }, turn: 'red', board: [9], extra: { deep: { a: 1, b: 2 } } };
  assert.deepEqual(a.state, expected);
  assert.deepEqual(b.state, expected);
  assert.deepEqual(changesB[before].patch, { score: { red: 2 }, note: null, board: [9], extra: { deep: { a: 1 } } });
  assert.deepEqual(changesA[2].patch, { extra: { deep: { b: 2 } } });

  // a player who joins later gets the whole state; a listener added after it arrived still hears it
  const c = await (await newPlayer()).joinRoom(a.code);
  t.after(() => leaveAll(c));
  await connected([a, b, c]);
  await until(() => Object.keys(c.state).length > 0, 'the state on the player who joined later');
  assert.deepEqual(c.state, expected);
  assert.deepEqual(await nextEvent(c, 'state'), [expected, null]);

  // and keeps up from there
  a.updateState({ turn: 'blue' });
  await until(() => c.state.turn === 'blue' && b.state.turn === 'blue', 'the next change on both clients');

  // a client cannot change the state or run the room
  assert.throws(() => b.setState({ cheat: true }), /Only the host can/);
  assert.throws(() => b.updateState({ cheat: true }), /Only the host can/);
  assert.throws(() => b.lock(), /Only the host can/);
  assert.throws(() => b.kick(c.me.id, 'no'), /Only the host can/);
  assert.throws(() => b.end({ results: [] }), /Only the host can/);
  for (const call of [() => b.setState({}), () => b.updateState({}), () => b.lock(), () => b.kick(c.me.id), () => b.end({})]) {
    assert.throws(call, (error) => error instanceof Error && error.code === 'not_host');
  }
  assert.equal(a.state.cheat, undefined);

  // 48 KB at most, for a message and for the state
  const big = 'x'.repeat(49 * 1024);
  assert.throws(() => b.send('big', big), /48 KB/);
  assert.throws(() => a.broadcast('big', big), /48 KB/);
  assert.throws(() => a.setState({ big }), /48 KB/);
  assert.throws(() => a.updateState({ big }), /48 KB/);
  assert.deepEqual(a.state, { ...expected, turn: 'blue' }, 'a refused change leaves the state as it was');
  const inboxA = inbox(a);
  b.send('fits', 'y'.repeat(40 * 1024));
  assert.equal((await inboxA.next('fits')).data.length, 40 * 1024);
});

test(`lock keeps new players out; kick removes one player with a reason`, async (t) => {
  const [a, b, c] = await newRoom(3, { maxPlayers: 4 });
  t.after(() => leaveAll(a, b, c));
  const seenA = inbox(a);

  await a.lock();
  await sleep(300);
  const late = await newPlayer();
  await assert.rejects(late.joinRoom(a.code), (error) => {
    assert.equal(error.code, 'full');
    return true;
  });

  const closedC = nextEvent(c, 'closed');
  await a.kick(c.me.id, 'afk');
  assert.deepEqual(await closedC, ['kicked', 'afk']);
  assert.equal(c.closed, true);
  await until(() => a.players.length === 2 && b.players.length === 2, 'the kicked player gone from the lists', 15_000);
  assert.deepEqual(b.players.map((p) => p.id), [a.me.id, b.me.id]);

  b.send('still', 'here');
  assert.equal((await seenA.next('still')).from, b.me.id);
  assert.throws(() => a.kick(a.me.id), /cannot kick itself/);
});

test(`end closes the match for everyone with 'ended'`, async () => {
  const [a, b, c] = await newRoom(3);
  await until(() => a.round, 'the round', 10_000);
  const closed = [a, b, c].map((s) => nextEvent(s, 'closed', 10_000));
  const sent = watchSends(a);
  const results = [{ userId: a.me.id, score: 7, place: 1 }, { userId: b.me.id, score: 3, place: 2, metadata: { hits: 2 } }, { userId: c.me.id, score: 0, place: 3 }];
  // a client's end is refused before anything is sent
  assert.throws(() => b.end({ results }), /Only the host can end the match/);
  assert.throws(() => a.end({ results: 'a wins' }), /results must be a list/);
  await a.end({ results, metadata: { map: 'x' } });
  assert.deepEqual(sent, [{ type: 'end', data: { results, metadata: { map: 'x' } } }], 'the results go to the multiplayer server, which saves them to the game rounds');
  for (const reason of await Promise.all(closed)) assert.equal(reason[0], 'ended');
  assert.deepEqual([a.closed, b.closed, c.closed], [true, true, true]);

  // nothing is sent or changed after the end, and the room is gone
  a.send('late', 1);
  assert.equal(a.leave(), undefined);
  await assert.rejects((await newPlayer()).joinRoom(a.code), (error) => {
    assert.equal(error.code, 'not_found');
    return true;
  });
});

test(`the host leaves; another player becomes the host, keeps the state, and play goes on`, async (t) => {
  const [a, b, c] = await newRoom(3);
  t.after(() => leaveAll(b, c));
  a.setState({ score: 5, items: ['key'] });
  a.updateState({ level: 2 });
  await until(() => b.state.level === 2 && c.state.level === 2, 'the state on both clients');

  const hostEvents = { b: [], c: [] };
  b.on('host', (host, isMe) => hostEvents.b.push({ id: host.id, isMe, isHost: b.isHost }));
  c.on('host', (host, isMe) => hostEvents.c.push({ id: host.id, isMe, isHost: c.isHost }));

  const closedA = nextEvent(a, 'closed');
  a.leave();
  assert.deepEqual(await closedA, ['left', undefined]);

  await until(() => b.isHost && c.host?.id === b.me.id, 'the next seat to become the host', 20_000);
  await connected([b, c]);
  // isHost had already flipped when the event fired
  assert.deepEqual(hostEvents.b.at(-1), { id: b.me.id, isMe: true, isHost: true });
  assert.deepEqual(hostEvents.c.at(-1), { id: b.me.id, isMe: false, isHost: false });
  assert.equal(b.reconnecting || c.reconnecting, false);

  // the state was kept
  const kept = { score: 5, items: ['key'], level: 2 };
  assert.deepEqual(b.state, kept);
  await until(() => JSON.stringify(c.state) === JSON.stringify(kept), 'the state on the other client');

  // and play goes on, with the new host in charge
  const [seenB, seenC] = [inbox(b), inbox(c)];
  b.updateState({ level: 3 });
  await until(() => c.state.level === 3, 'a change from the new host');
  c.send('input', 'jump');
  assert.deepEqual(await seenB.next('input'), { type: 'input', data: 'jump', from: c.me.id });
  b.broadcast('tick', 1);
  assert.deepEqual(await seenC.next('tick'), { type: 'tick', data: 1, from: b.me.id });
  assert.throws(() => c.updateState({ level: 9 }), /Only the host can/);
});

test(`the host vanishes without leaving; the others find a new host and carry on`, async (t) => {
  // autoReconnect false: the vanished host must not come straight back
  const [a, b, c] = await newRoom(3, { hostOptions: { autoReconnect: false } });
  t.after(() => leaveAll(a, b, c));
  a.setState({ score: 1 });
  a.updateState({ round: { n: 4 } });
  await until(() => b.state.round?.n === 4 && c.state.round?.n === 4, 'the state on both clients');

  vanish(a);

  await until(() => b.isHost && c.host?.id === b.me.id && c.connected, 'the others to find a new host', 30_000);
  assert.equal(c.isHost, false);
  assert.equal(b.closed || c.closed, false);

  const kept = { score: 1, round: { n: 4 } };
  assert.deepEqual(b.state, kept);
  await until(() => JSON.stringify(c.state) === JSON.stringify(kept), 'the state on the other client');

  const [seenB, seenC] = [inbox(b), inbox(c)];
  b.updateState({ round: { n: 5 } });
  await until(() => c.state.round.n === 5, 'a change from the new host', 10_000);
  c.send('input', 'left');
  assert.deepEqual(await seenB.next('input'), { type: 'input', data: 'left', from: c.me.id });
  b.sendTo(c.me.id, 'you', 'ok');
  assert.deepEqual(await seenC.next('you'), { type: 'you', data: 'ok', from: b.me.id });

  // the new host's list shows the player who vanished as gone or not connected
  await until(() => !b.players.find((p) => p.id === a.me.id)?.connected, 'the vanished host to show as not connected', 15_000);
});

test(`a client that misses one updateState asks the host for the whole state again`, async (t) => {
  const [a, b] = await newRoom(2);
  t.after(() => leaveAll(a, b));
  a.setState({ n: 0, kept: 'yes' });
  await until(() => b.state.kept === 'yes', 'the first state on the client');

  // the host's next change never leaves it
  const realSendToAll = a.link.sendToAll;
  let dropped = 0;
  a.link.sendToAll = function (frame, ...rest) {
    if (frame[0] === 'd' && dropped === 0) { dropped += 1; return undefined; }
    return realSendToAll.call(this, frame, ...rest);
  };
  const changes = [];
  b.on('state', (state, patch) => changes.push({ state, patch }));
  changes.length = 0; // (the listener is first given the state b already has)
  a.updateState({ n: 1, lostKey: true });
  a.updateState({ n: 2 });
  assert.equal(dropped, 1);

  await until(() => b.state.n === 2, 'the client to catch up');
  assert.deepEqual(b.state, { n: 2, kept: 'yes', lostKey: true }, 'the change it missed is there too');
  assert.deepEqual(changes.at(-1), { state: b.state, patch: null }, 'it came as a whole state');
  a.updateState({ n: 3 });
  await until(() => b.state.n === 3, 'the next change');
  assert.deepEqual(changes.at(-1).patch, { n: 3 }, 'and changes are patches again');
});

test(`join errors carry a code; leaveQueue closes a waiting session with 'left'`, async (t) => {
  const p2p = await newPlayer();
  await assert.rejects(p2p.joinRoom('ZZZZZZ'), (error) => {
    assert.equal(error.code, 'not_found');
    assert.match(error.message, /ZZZZZZ/);
    return true;
  });

  const [a, b] = await newRoom(2);
  t.after(() => leaveAll(a, b));
  await assert.rejects(p2p.joinRoom(a.code), (error) => {
    assert.equal(error.code, 'full');
    return true;
  });

  const unsigned = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.relayGameId, gameToken: stack.relayGameToken });
  await assert.rejects(unsigned.joinQueue('1v1'), /Sign in before joining/);
  for (const maxPlayers of [1, 33, 2.5, '4']) {
    await assert.rejects(p2p.createRoom({ maxPlayers }), /maxPlayers must be a whole number from 2 to 32\./);
    await assert.rejects(p2p.joinQueue('1v1', { maxPlayers }), /maxPlayers must be a whole number from 2 to 32\./);
  }
  await assert.rejects(p2p.createRoom({ options: 'red' }), /join options must be an object/);

  // leaveQueue before the join has answered: it rejects with 'cancelled'
  const joining = p2p.joinQueue(newQueue(), { clientVersion: '1' });
  p2p.leaveQueue();
  await assert.rejects(joining, (error) => {
    assert.equal(error.code, 'cancelled');
    return true;
  });

  const waiting = await p2p.joinQueue(newQueue(), { clientVersion: '1' });
  assert.equal(waiting.isHost, true);
  assert.deepEqual(waiting.players.map((p) => p.id), [waiting.me.id]);
  const closed = nextEvent(waiting, 'closed');
  p2p.leaveQueue();
  assert.equal((await closed)[0], 'left');
  assert.equal(waiting.closed, true);
  p2p.leaveQueue(); // nothing is waiting: does nothing
});

test('a client leaves: it closes with \'left\', the others see it go, and the host stays the host', async (t) => {
  const [a, b, c] = await newRoom(3);
  t.after(() => leaveAll(a, b, c));
  a.setState({ kept: 1 });
  await until(() => c.state.kept === 1, 'the state on the clients');
  const hosts = [];
  c.on('host', (host) => hosts.push(host.id));
  hosts.length = 0; // (the listener is first given the host c already knows)

  const closed = nextEvent(b, 'closed');
  assert.equal(b.leave(), undefined);
  assert.deepEqual(await closed, ['left', undefined]);
  assert.equal(b.closed, true);
  b.send('after', 1);  // does nothing
  b.leave();           // does nothing

  await until(() => a.players.length === 2 && c.players.length === 2, 'the player who left gone from the lists', 15_000);
  assert.deepEqual(c.players.map((p) => p.id), [a.me.id, c.me.id]);
  assert.equal(a.isHost, true);
  assert.deepEqual(hosts, [], 'the host did not change');
  const seenA = inbox(a);
  c.send('still', 'here');
  assert.equal((await seenA.next('still')).from, c.me.id);
  assert.deepEqual(c.state, { kept: 1 });
});

test('a queue session nobody joins closes with no_match after waitSeconds', async () => {
  const p2p = await newPlayer({ waitSeconds: 1 });
  const queue = newQueue();
  const session = await p2p.joinQueue(queue, { clientVersion: '1' });
  const [reason, detail] = await nextEvent(session, 'closed');
  assert.equal(reason, 'no_match');
  assert.match(detail, /No one is online/);
  assert.equal(session.closed, true);

  // it left the room: the next player in that queue opens a new one
  const next = await (await newPlayer()).joinQueue(queue, { clientVersion: '1' });
  assert.notEqual(next.code, session.code);
  assert.equal(next.isHost, true);
  await leaveAll(next);
});

test('a queue session somebody joined in time does not close with no_match', async (t) => {
  const queue = newQueue();
  const a = await (await newPlayer({ waitSeconds: 2 })).joinQueue(queue, { clientVersion: '1' });
  const b = await (await newPlayer({ waitSeconds: 2 })).joinQueue(queue, { clientVersion: '1' });
  t.after(() => leaveAll(a, b));
  await connected([a, b]);
  await sleep(2500);
  assert.deepEqual([a.closed, b.closed], [false, false]);
});

test('a player whose connection drops gets back by itself: reconnecting, reconnected, the state kept, messages flow again', async (t) => {
  const [a, b] = await newRoom(2);
  t.after(() => leaveAll(a, b));
  a.setState({ kept: 1 });
  await until(() => b.state.kept === 1, 'the state on the client');
  const events = [];
  b.on('reconnecting', () => events.push('reconnecting'));
  b.on('reconnected', () => events.push('reconnected'));

  b.link.room.inner.ws.close(); // the socket goes away; nobody left
  await until(() => events.includes('reconnecting'), 'the client to notice');
  assert.equal(b.reconnecting, true);
  b.send('lost', 1); // dropped: a client that lost its connection does not send
  a.updateState({ meanwhile: 2 }); // changed while the client was away

  await until(() => events.includes('reconnected'), 'the client to get back', 20_000);
  await connected([a, b]);
  assert.deepEqual(events, ['reconnecting', 'reconnected']);
  assert.equal(b.reconnecting, false);
  assert.equal(a.isHost, true, 'the host is still the host');
  assert.equal(b.host.id, a.me.id);
  await until(() => b.state.meanwhile === 2, 'the whole state from the host once the client is back');
  assert.deepEqual(b.state, { kept: 1, meanwhile: 2 });
  const seenA = inbox(a);
  b.send('back', 1);
  assert.equal((await seenA.next('back')).from, b.me.id);
  assert.equal(seenA.ofType('lost').length, 0);
});

test('a game set up for room code on servers is refused with code wrong_setup', async () => {
  const p2p = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.gameId, gameToken: stack.gameToken });
  await p2p.signInAsGuest();
  const calls = watchCalls(p2p);
  for (const join of [() => p2p.createRoom(), () => p2p.joinQueue('1v1'), () => p2p.joinRoom('ABCDEF')]) {
    await assert.rejects(join(), (error) => {
      assert.equal(error.code, 'wrong_setup');
      assert.match(error.message, /not set up for P2P Multiplayer\. Choose P2P Multiplayer on the game's Multiplayer tab/);
      assert.doesNotMatch(error.message, /relay|direct/i);
      return true;
    });
  }
  assert.deepEqual(calls.map((c) => c.path), Array(3).fill('/api/v3/p2p/config'), 'only the setup was asked for');
});

test('a game with multiplayer off is refused with code not_enabled', async () => {
  const p2p = await newPlayer();
  watchCalls(p2p, (path) => (path === '/api/v3/p2p/config' ? { status: 200, body: { enabled: false, kind: null, transport: null, ice_servers: [], max_players: 32 } } : null));
  await assert.rejects(p2p.createRoom(), (error) => {
    assert.equal(error.code, 'not_enabled');
    assert.match(error.message, /Multiplayer is not turned on for this game/);
    return true;
  });
});

test('a reason GameFuse gives for refusing is the error\'s code', async () => {
  const p2p = await newPlayer();
  let answer = { status: 403, body: { error: 'Players in your country cannot play this game.', reason: 'country_not_allowed' } };
  watchCalls(p2p, (path) => (path === '/api/v3/p2p/config' ? answer : null));
  await assert.rejects(p2p.joinQueue('1v1'), (error) => {
    assert.equal(error.code, 'country_not_allowed');
    assert.equal(error.status, 403);
    assert.match(error.message, /your country/);
    return true;
  });
  answer = { status: 429, body: {} };
  await assert.rejects(p2p.joinQueue('1v1'), (error) => {
    assert.equal(error.code, 'busy');
    return true;
  });
});

test('a setup this SDK cannot do (an older GameFuse answering "direct") fails the join with a clear error and tries nothing', async () => {
  const p2p = await newPlayer();
  const calls = watchCalls(p2p, (path) => (path === '/api/v3/p2p/config' ? { status: 200, body: { enabled: true, kind: 'p2p', transport: 'direct', ice_servers: [{ urls: ['stun:stun.example.com'] }], max_players: 16 } } : null));
  for (const join of [() => p2p.createRoom(), () => p2p.joinQueue('1v1'), () => p2p.joinRoom('ABCDEF')]) {
    await assert.rejects(join(), (error) => {
      assert.equal(error.code, 'wrong_setup');
      assert.match(error.message, /connects players by "direct", which this version of the GameFuse SDK cannot do/);
      return true;
    });
  }
  assert.deepEqual(calls.map((c) => c.path), Array(3).fill('/api/v3/p2p/config'), 'no room was asked for, here or on the multiplayer server');
});

test('the only GameFuse P2P route the SDK calls is config, once for every join', async (t) => {
  const p2p = await newPlayer();
  const calls = watchCalls(p2p);
  const a = await p2p.createRoom({ maxPlayers: 3 });
  const b = await (await newPlayer()).joinRoom(a.code);
  t.after(() => leaveAll(a, b));
  await connected([a, b]);
  await a.lock();
  const closed = nextEvent(b, 'closed');
  await a.kick(b.me.id, 'bye');
  await closed;
  const ended = nextEvent(a, 'closed');
  await a.end({ results: [{ userId: a.me.id, score: 1, place: 1 }] });
  await ended;
  const again = await p2p.createRoom();
  t.after(() => leaveAll(again));
  assert.deepEqual(calls.map((c) => c.path).filter((path) => path.startsWith('/api/v3/p2p')), ['/api/v3/p2p/config', '/api/v3/p2p/config']);
});

test('options older versions took for connecting players straight to each other are ignored', async (t) => {
  class NeverUsed { constructor() { throw new Error('RTCPeerConnection must not be used'); } }
  const old = { iceServers: [{ urls: 'turn:turn.example.com', username: 'u', credential: 'c' }], RTCPeerConnection: NeverUsed };
  const a = await (await newPlayer(old)).createRoom();
  const b = await (await newPlayer(old)).joinRoom(a.code);
  t.after(() => leaveAll(a, b));
  await connected([a, b]);
  assert.equal(a.transport, 'relay');
  assert.equal(b.transport, 'relay');

  // and a listener for the old connect_failed event is taken and never called
  let heard = 0;
  const off = a.on('connect_failed', () => { heard += 1; });
  assert.equal(typeof off, 'function');
  off();
  assert.throws(() => a.on('connect_fail', () => {}), /The events are: players, host, message, state, round, reconnecting, reconnected, closed\./);
  assert.equal(heard, 0);
});

test('what was removed with direct connections is gone from the SDK', () => {
  assert.deepEqual(Object.keys(sdk).filter((name) => name !== 'default' && name !== 'module.exports').sort(), ['GameFuseP2PMultiplayer', 'GameFuseP2PRelayLink', 'GameFuseP2PSession']);
  const p2p = new GameFuseP2PMultiplayer({ gameId: 1, gameToken: 'x', iceServers: [], RTCPeerConnection: class {} });
  assert.equal(p2p.iceServers, undefined);
  assert.equal(p2p.RTCPeerConnection, undefined);
  assert.equal(p2p.peerConnectionClass, undefined);
  assert.equal(GameFuseP2PMultiplayer.MAX_PLAYERS, 32);
});

test('a room can be made for 32 players', async (t) => {
  const a = await (await newPlayer()).createRoom({ maxPlayers: 32 });
  t.after(() => leaveAll(a));
  assert.equal(a.isHost, true);
  assert.match(a.code, /^[A-Z0-9]{6}$/);
});

test('a broadcast from a client costs the host one message to the multiplayer server', async (t) => {
  const [a, b, c, d] = await newRoom(4);
  t.after(() => leaveAll(a, b, c, d));
  const seen = [a, b, c, d].map(inbox);
  // settle: whatever the host sends as players connect is out before the count starts
  a.broadcast('settled', 1);
  await Promise.all([seen[1], seen[2], seen[3]].map((box) => box.next('settled')));
  const sent = watchSends(a);

  c.broadcast('hello', { n: 1 });
  for (const box of [seen[0], seen[1], seen[3]]) assert.deepEqual(await box.next('hello'), { type: 'hello', data: { n: 1 }, from: c.me.id });
  c.sendTo(a.me.id, 'mark', 1);
  a.broadcast('mark', 2);
  await Promise.all([seen[0].next('mark'), seen[2].next('mark')]);
  assert.equal(seen[2].ofType('hello').length, 0, 'the sender does not get its own broadcast');
  assert.deepEqual(sent.slice(0, 1), [{ type: 'r', data: { to: 0, except: c.me.id, f: ['m', c.me.id, 'hello', { n: 1 }] } }]);
  assert.deepEqual(sent.slice(1), [{ type: 'r', data: { to: 0, f: ['m', a.me.id, 'mark', 2] } }], 'one message for it, and one for the host\'s own broadcast');

  // the state goes out the same way
  sent.length = 0;
  a.setState({ x: 1 });
  a.updateState({ y: 2 });
  await until(() => d.state.y === 2, 'the state on a client');
  assert.deepEqual(sent.map((m) => [m.data.to, m.data.f[0]]), [[0, 's'], [0, 'd']]);
});

test('the size of a message is the size of the whole frame, and what is sent is what was measured', async (t) => {
  const [a, b] = await newRoom(2);
  t.after(() => leaveAll(a, b));
  const sent = watchSends(b);
  const [seenA, seenB] = [inbox(a), inbox(b)];
  // the data alone fits in 48 KB; with the type around it, it does not
  const type = 't'.repeat(2000);
  assert.throws(() => b.send(type, 'x'.repeat(47 * 1024)), /48 KB/);
  assert.throws(() => b.send('', 1), /non-empty string/);
  assert.deepEqual(sent, []);
  // only JSON values travel: the same data whichever player sends it
  const odd = { text: 'é"\\\n', none: undefined, list: [undefined, 1], when: new Date(0) };
  const arrives = { text: 'é"\\\n', list: [null, 1], when: '1970-01-01T00:00:00.000Z' };
  b.send('odd', odd);
  assert.deepEqual((await seenA.next('odd')).data, arrives);
  assert.deepEqual(sent, [{ type: 'r', data: { to: a.me.id, f: ['m', 'odd', arrives] } }]);
  a.sendTo(b.me.id, 'odd', odd);
  assert.deepEqual((await seenB.next('odd')).data, arrives);
  a.send('odd', odd);
  assert.deepEqual((await seenA.next('odd', 2)).data, arrives);
  b.send('nothing');
  assert.equal((await seenA.next('nothing')).data, null);
});

test('mergePatch follows RFC 7396 and does not change its input', () => {
  const merge = GameFuseP2PSession.mergePatch;
  const target = { a: 'b', c: { d: 'e', f: 'g' }, list: [1, 2] };
  assert.deepEqual(merge(target, { a: 'z', c: { f: null }, list: [3] }), { a: 'z', c: { d: 'e' }, list: [3] });
  assert.deepEqual(target, { a: 'b', c: { d: 'e', f: 'g' }, list: [1, 2] });
  assert.deepEqual(merge({ a: [{ b: 'c' }] }, { a: [1] }), { a: [1] });
  assert.deepEqual(merge({ a: 'b' }, { a: { c: null } }), { a: {} });
  assert.deepEqual(merge({}, { a: { bb: { ccc: null } } }), { a: { bb: {} } });
  assert.deepEqual(merge({ a: 1 }, ['x']), ['x']);
});
