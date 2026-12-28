// P2P Multiplayer: real sessions against the shared SDK test stack from game-fuse-rails, for both
// setups. 'direct' runs against the fake GameFuse's P2P routes with real WebRTC data channels
// (node-datachannel); 'relay' runs against the real multiplayer host and the built-in relay room code.
// The stack is started with --p2p-fast, so a host that vanishes is replaced within a few seconds.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { GameFuseP2PMultiplayer, GameFuseP2PSession, GameFuseP2PDirectLink } from '../V3/gameFuseP2PMultiplayer.js';
import { startStack, nextEvent, until, leaveAll, sleep } from './helpers.mjs';

let stack;
before(async () => { stack = await startStack({ p2pFast: true }); });
after(async () => {
  await stack?.close();
  // node-datachannel can keep the process running after every connection is closed; this stops it.
  const nodeDataChannel = await import('node-datachannel');
  await sleep(700); // connections closed a moment after a 'bye' are closed by now
  (nodeDataChannel.cleanup ?? nodeDataChannel.default.cleanup)();
});

const TRANSPORTS = ['direct', 'relay'];
let queueNumber = 0;
const newQueue = () => `duel${Date.now() % 100000}x${queueNumber++}`; // a queue nobody else is waiting in

// A new guest of the stack's direct or relay game, signed in and ready to join.
async function newPlayer(transport, options = {}) {
  const game = transport === 'direct'
    ? { gameId: stack.p2pGameId, gameToken: stack.p2pGameToken }
    : { gameId: stack.relayGameId, gameToken: stack.relayGameToken };
  // iceServers: []: the players are all on this machine, so no STUN server is asked.
  const p2p = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, ...game, iceServers: [], ...options });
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
async function newRoom(transport, count, { maxPlayers = count, hostOptions = {} } = {}) {
  const host = await (await newPlayer(transport, hostOptions)).createRoom({ maxPlayers, options: { seat: 'host' } });
  const sessions = [host];
  for (let i = 1; i < count; i++) {
    sessions.push(await (await newPlayer(transport)).joinRoom(host.code, { options: { n: i } }));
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

// Counts the calls this player's SDK makes to GameFuse from now on. calls: [{ method, path }].
// answer(path, method) may return { status, body } to answer a call itself, without GameFuse.
function watchCalls(session, answer = () => null) {
  const p2p = session.link?.p2p ?? session;   // a session, or a GameFuseP2PMultiplayer
  const real = p2p.fetch;
  const calls = [];
  p2p.fetch = async (url, init) => {
    const call = { method: init?.method ?? 'GET', path: new URL(url).pathname };
    calls.push(call);
    const own = answer(call.path, call.method);
    if (own) return { ok: own.status < 400, status: own.status, json: async () => own.body ?? {} };
    return real(url, init);
  };
  return { calls, syncs: () => calls.filter((c) => c.path.endsWith('/sync')).length, stop: () => { p2p.fetch = real; } };
}

// Nobody in the room has anything left to tell GameFuse (direct).
function quiet(sessions) {
  return until(() => sessions.every((s) => !s.link.syncing && !s.link.needsSync()), 'every player to stop calling GameFuse', 15_000);
}

// The host goes without a word: no leave(), its connections just stop.
function vanish(session) {
  if (session.transport === 'direct') session.link.stop();        // stops syncing and closes its peer connections
  else session.link.room.inner.leave(false);                       // drops its socket to the multiplayer server
}

for (const transport of TRANSPORTS) {
  test(`${transport}: two players matched through the queue; send, sendTo, broadcast and the round`, async (t) => {
    const queue = newQueue();
    const a = await (await newPlayer(transport)).joinQueue(queue, { maxPlayers: 2, clientVersion: '1', options: { skin: 'red' } });
    const b = await (await newPlayer(transport)).joinQueue(queue, { maxPlayers: 2, clientVersion: '1', options: { skin: 'blue' } });
    t.after(() => leaveAll(a, b));
    const [seenA, seenB] = [inbox(a), inbox(b)];
    b.send('early', { n: 1 }); // sent before b is connected to the host: kept and sent when it is

    assert.equal(b.code, a.code, 'the second player joined the first one\'s room');
    assert.match(a.code, /^[A-Z0-9]{6}$/);
    assert.equal(a.transport, transport);
    assert.equal(b.transport, transport);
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
    if (transport === 'direct') assert.deepEqual(a.players.map((p) => p.options), [{ skin: 'red' }, { skin: 'blue' }], 'the host sees what each player joined with');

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
    const c = await (await newPlayer(transport)).joinQueue(queue, { maxPlayers: 2, clientVersion: '1' });
    t.after(() => leaveAll(c));
    assert.notEqual(c.code, a.code);
    assert.equal(c.isHost, true);
  });

  test(`${transport}: three players; messages between two clients go through the host`, async (t) => {
    const [a, b, c] = await newRoom(transport, 3);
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

  test(`${transport}: setState and updateState reach the clients and a player who joins later; only the host may call them`, async (t) => {
    const [a, b] = await newRoom(transport, 2, { maxPlayers: 3 });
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
    const c = await (await newPlayer(transport)).joinRoom(a.code);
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

  test(`${transport}: lock keeps new players out; kick removes one player with a reason`, async (t) => {
    const [a, b, c] = await newRoom(transport, 3, { maxPlayers: 4 });
    t.after(() => leaveAll(a, b, c));
    const seenA = inbox(a);

    await a.lock();
    await sleep(300);
    const late = await newPlayer(transport);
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

  test(`${transport}: end closes the match for everyone with 'ended'`, async () => {
    const [a, b, c] = await newRoom(transport, 3);
    await until(() => a.round, 'the round', 10_000);
    const closed = [a, b, c].map((s) => nextEvent(s, 'closed', 10_000));
    await a.end({
      results: [{ userId: a.me.id, score: 7, place: 1 }, { userId: b.me.id, score: 3, place: 2, metadata: { hits: 2 } }, { userId: c.me.id, score: 0, place: 3 }],
      metadata: { map: 'x' },
    });
    for (const reason of await Promise.all(closed)) assert.equal(reason[0], 'ended');
    assert.deepEqual([a.closed, b.closed, c.closed], [true, true, true]);

    // nothing is sent or changed after the end, and the room is gone
    a.send('late', 1);
    assert.equal(a.leave(), undefined);
    await assert.rejects((await newPlayer(transport)).joinRoom(a.code), (error) => {
      assert.equal(error.code, 'not_found');
      return true;
    });
  });

  test(`${transport}: the host leaves; another player becomes the host, keeps the state, and play goes on`, async (t) => {
    const [a, b, c] = await newRoom(transport, 3);
    t.after(() => leaveAll(b, c));
    a.setState({ score: 5, items: ['key'] });
    a.updateState({ level: 2 });
    await until(() => b.state.level === 2 && c.state.level === 2, 'the state on both clients');

    const hostEvents = { b: [], c: [] };
    b.on('host', (host, isMe) => hostEvents.b.push({ id: host.id, isMe, isHost: b.isHost }));
    c.on('host', (host, isMe) => hostEvents.c.push({ id: host.id, isMe, isHost: c.isHost }));
    const reconnecting = { b: 0, c: 0 };
    b.on('reconnecting', () => { reconnecting.b += 1; });
    c.on('reconnecting', () => { reconnecting.c += 1; });

    const closedA = nextEvent(a, 'closed');
    a.leave();
    assert.deepEqual(await closedA, ['left', undefined]);

    await until(() => b.isHost && c.host?.id === b.me.id, 'the next seat to become the host', 20_000);
    await connected([b, c]);
    // isHost had already flipped when the event fired
    assert.deepEqual(hostEvents.b.at(-1), { id: b.me.id, isMe: true, isHost: true });
    assert.deepEqual(hostEvents.c.at(-1), { id: b.me.id, isMe: false, isHost: false });
    assert.equal(b.reconnecting || c.reconnecting, false);
    if (transport === 'direct') assert.ok(reconnecting.c >= 1, 'the client said it was reconnecting while it changed host');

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

  test(`${transport}: the host vanishes without leaving; the others find a new host and carry on`, async (t) => {
    // autoReconnect false: on relay, the vanished host must not come straight back
    const [a, b, c] = await newRoom(transport, 3, { hostOptions: { autoReconnect: false } });
    t.after(() => leaveAll(a, b, c));
    a.setState({ score: 1 });
    a.updateState({ round: { n: 4 } });
    await until(() => b.state.round?.n === 4 && c.state.round?.n === 4, 'the state on both clients');
    const events = [];
    c.on('reconnecting', () => events.push('reconnecting'));
    c.on('reconnected', () => events.push('reconnected'));

    vanish(a);

    await until(() => b.isHost && c.host?.id === b.me.id && c.connected, 'the others to find a new host', 30_000);
    assert.equal(c.isHost, false);
    assert.equal(b.closed || c.closed, false);
    if (transport === 'direct') assert.deepEqual(events, ['reconnecting', 'reconnected']);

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

  test(`${transport}: a client that misses one updateState asks the host for the whole state again`, async (t) => {
    const [a, b] = await newRoom(transport, 2);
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

  test(`${transport}: join errors carry a code; leaveQueue closes a waiting session with 'left'`, async (t) => {
    const p2p = await newPlayer(transport);
    await assert.rejects(p2p.joinRoom('ZZZZZZ'), (error) => {
      assert.equal(error.code, 'not_found');
      assert.match(error.message, /ZZZZZZ/);
      return true;
    });

    const [a, b] = await newRoom(transport, 2);
    t.after(() => leaveAll(a, b));
    await assert.rejects(p2p.joinRoom(a.code), (error) => {
      assert.equal(error.code, 'full');
      return true;
    });

    const unsigned = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.p2pGameId, gameToken: stack.p2pGameToken });
    await assert.rejects(unsigned.joinQueue('1v1'), /Sign in before joining/);
    await assert.rejects(p2p.createRoom({ maxPlayers: 1 }), /maxPlayers must be a whole number from 2 to/);

    const waiting = await p2p.joinQueue(newQueue(), { clientVersion: '1' });
    assert.equal(waiting.isHost, true);
    assert.deepEqual(waiting.players.map((p) => p.id), [waiting.me.id]);
    const closed = nextEvent(waiting, 'closed');
    p2p.leaveQueue();
    assert.equal((await closed)[0], 'left');
    assert.equal(waiting.closed, true);
    p2p.leaveQueue(); // nothing is waiting: does nothing
  });
}

test('direct: a queue session nobody joins closes with no_match after waitSeconds', async () => {
  const p2p = await newPlayer('direct', { waitSeconds: 1 });
  const session = await p2p.joinQueue(newQueue(), { clientVersion: '1' });
  const [reason, detail] = await nextEvent(session, 'closed');
  assert.equal(reason, 'no_match');
  assert.match(detail, /No one is online/);
  // it left the room: the next player in that queue opens a new one
  assert.equal(session.closed, true);
});

test('a game set up for room code on servers is refused with code wrong_setup', async () => {
  const p2p = new GameFuseP2PMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.gameId, gameToken: stack.gameToken });
  await p2p.signInAsGuest();
  await assert.rejects(p2p.createRoom(), (error) => {
    assert.equal(error.code, 'wrong_setup');
    return true;
  });
});

test('direct: where node-datachannel is installed, RTCPeerConnection is found without being passed in', async () => {
  const p2p = await newPlayer('direct', { RTCPeerConnection: undefined });
  assert.equal(typeof await p2p.peerConnectionClass(), 'function');
});

test('direct: a join with no RTCPeerConnection rejects with code no_direct before GameFuse is asked for a room', async () => {
  const p2p = await newPlayer('direct', { RTCPeerConnection: undefined });
  const watch = watchCalls(p2p);
  // Outside a browser and outside Node there is nothing to connect with. The SDK looks at
  // `process` to know it is in Node, so it is hidden from the moment the config has been read.
  const realProcess = globalThis.process;
  const realFetch = p2p.fetch;
  p2p.fetch = async (url, init) => {
    const response = await realFetch(url, init);
    const body = await response.json();
    globalThis.process = undefined;
    return { ok: response.ok, status: response.status, json: async () => body };
  };
  let error;
  try {
    await p2p.createRoom();
  } catch (caught) {
    error = caught;
  } finally {
    globalThis.process = realProcess;
  }
  assert.equal(error?.code, 'no_direct');
  assert.match(error.message, /npm install node-datachannel/);
  assert.match(error.message, /Relay/);
  assert.deepEqual(watch.calls.map((c) => c.path), ['/api/v3/p2p/config'], 'only the config was read');
});

test('direct: a game that has used its plan\'s P2P matchmaking is refused with code plan_limit', async (t) => {
  const p2p = await newPlayer('direct');
  const other = await (await newPlayer('direct')).createRoom({ maxPlayers: 3 });
  t.after(() => leaveAll(other));
  t.after(() => p2p.api('POST', '/test/allowance', { allowed: 10_000 }));
  assert.equal((await p2p.api('POST', '/test/allowance', { allowed: 0 })).ok, true);
  for (const join of [() => p2p.createRoom(), () => p2p.joinQueue(newQueue()), () => p2p.joinRoom(other.code)]) {
    await assert.rejects(join(), (error) => {
      assert.equal(error.code, 'plan_limit');
      assert.equal(error.status, 402);
      assert.match(error.message, /P2P matchmaking/);
      return true;
    });
  }
  await p2p.api('POST', '/test/allowance', { allowed: 10_000 });
  const session = await p2p.createRoom();
  t.after(() => leaveAll(session));
  assert.equal(session.isHost, true);
});

test('direct: once everyone is connected and the room is locked, nobody calls GameFuse', async (t) => {
  const [a, b] = await newRoom('direct', 2); // a room that fills is locked
  t.after(() => leaveAll(a, b));
  await quiet([a, b]);
  assert.equal(a.link.room.status, 'locked');
  const [callsA, callsB] = [watchCalls(a), watchCalls(b)];
  const seenA = inbox(a);

  await sleep(4000); // the host called every 2 s and the client every 1 s before they were connected
  a.updateState({ tick: 1 });
  b.send('still', 'here');
  assert.equal((await seenA.next('still')).data, 'here');
  await until(() => b.state.tick === 1, 'a state change on the client');
  assert.deepEqual(callsA.calls, [], 'the host made no call');
  assert.deepEqual(callsB.calls, [], 'the client made no call');
});

test('direct: the host of a room that still takes players keeps calling; lock stops it', async (t) => {
  const [a, b] = await newRoom('direct', 2, { maxPlayers: 3 });
  t.after(() => leaveAll(a, b));
  const [callsA, callsB] = [watchCalls(a), watchCalls(b)];
  await until(() => callsA.syncs() >= 2, 'the host of an open room to keep asking for new players', 10_000);
  assert.equal(callsB.syncs(), 0, 'the connected client does not');

  await a.lock();
  await quiet([a, b]);
  const before = callsA.calls.length;
  await sleep(3000);
  assert.equal(callsA.calls.length, before, 'the host made no call after the lock');
  assert.equal(callsB.calls.length, 0);
});

test('direct: a client that drops gets back; the host calls GameFuse again until it is, then both stop', async (t) => {
  const [a, b] = await newRoom('direct', 2);
  t.after(() => leaveAll(a, b));
  await quiet([a, b]);
  const [callsA, callsB] = [watchCalls(a), watchCalls(b)];
  const events = [];
  b.on('reconnecting', () => events.push('reconnecting'));
  b.on('reconnected', () => events.push('reconnected'));
  a.setState({ kept: 1 });
  await until(() => b.state.kept === 1, 'the state on the client');

  b.link.connection.channel.close(); // the connection goes; nobody left

  await until(() => events.includes('reconnected'), 'the client to get back', 20_000);
  await connected([a, b]);
  assert.deepEqual(events, ['reconnecting', 'reconnected']);
  assert.equal(a.isHost, true, 'the host is still the host');
  assert.equal(b.host.id, a.me.id);
  assert.ok(callsA.syncs() >= 1, 'the host called GameFuse to get the client\'s new offer');
  assert.ok(callsB.syncs() >= 1, 'the client called GameFuse to get back');
  assert.deepEqual(b.state, { kept: 1 });
  const seenA = inbox(a);
  b.send('back', 1);
  assert.equal((await seenA.next('back')).from, b.me.id);

  // and then nobody calls again
  await quiet([a, b]);
  const [beforeA, beforeB] = [callsA.calls.length, callsB.calls.length];
  await sleep(3000);
  assert.deepEqual([callsA.calls.length, callsB.calls.length], [beforeA, beforeB]);
});

test('direct: a connected client hears of a later player\'s game round from the host, not from GameFuse', async (t) => {
  const [a, b] = await newRoom('direct', 2, { maxPlayers: 3 });
  t.after(() => leaveAll(a, b));
  await until(() => a.round && b.round && Object.keys(b.round.gameRoundIds).length === 2, 'the round for the first two', 10_000);
  await until(() => !b.link.syncing && !b.link.needsSync(), 'the client to stop calling GameFuse');
  const callsB = watchCalls(b);
  const rounds = [];
  b.on('round', (round) => rounds.push(round));

  const c = await (await newPlayer('direct')).joinRoom(a.code);
  t.after(() => leaveAll(c));
  await until(() => Object.keys(b.round.gameRoundIds).length === 3, 'the third game round on the client', 15_000);
  assert.deepEqual(b.round, a.round);
  assert.deepEqual(Object.keys(b.round.gameRoundIds).sort(), [a.me.id, b.me.id, c.me.id].map(String).sort());
  assert.deepEqual(rounds.at(-1), b.round, 'the round event fired for it');
  assert.deepEqual(callsB.calls, [], 'the client did not call GameFuse for it');
});

test('direct: end that GameFuse does not take rejects and leaves the match open; the next end closes it', async (t) => {
  const [a, b] = await newRoom('direct', 2);
  t.after(() => leaveAll(a, b));
  let failing = true;
  const callsA = watchCalls(a, (path) => (failing && path.endsWith('/end') ? { status: 503, body: { error: 'GameFuse is busy.' } } : null));
  const results = [{ userId: a.me.id, score: 2, place: 1 }, { userId: b.me.id, score: 1, place: 2 }];

  await assert.rejects(a.end({ results }), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /GameFuse is busy/);
    return true;
  });
  assert.equal(callsA.calls.filter((c) => c.path.endsWith('/end')).length, 1);
  assert.deepEqual([a.closed, b.closed], [false, false]);
  // the players were not told 'ended': a message still gets through, and so does a state change
  const seenA = inbox(a);
  b.send('still', 'open');
  assert.equal((await seenA.next('still')).data, 'open');
  a.updateState({ after: 'failed end' });
  await until(() => b.state.after === 'failed end', 'a state change after the failed end');
  assert.equal(b.closed, false);

  failing = false;
  const closed = [a, b].map((s) => nextEvent(s, 'closed', 10_000));
  await a.end({ results });
  for (const reason of await Promise.all(closed)) assert.equal(reason[0], 'ended');
});

test('direct: GameFuse being busy is tried again; GameFuse refusing the player closes with \'lost\' and its words', async (t) => {
  const a = await (await newPlayer('direct')).createRoom({ maxPlayers: 3 });
  t.after(() => leaveAll(a));
  a.link.times.open_ms = 500; // as if the game's config said so: the tries below fit well inside the time a silent host is given
  let answer = { status: 503, body: { error: 'busy' } };
  const callsA = watchCalls(a, (path) => (path.endsWith('/sync') ? answer : null));
  await until(() => callsA.syncs() >= 2, 'two tries while GameFuse is busy', 10_000);
  assert.equal(a.closed, false);
  answer = { status: 429, body: {} };
  const tries = callsA.syncs();
  await until(() => callsA.syncs() >= tries + 1, 'another try after a 429', 10_000);
  assert.equal(a.closed, false);

  // back to normal: a player can still join and connect
  answer = null;
  const b = await (await newPlayer('direct')).joinRoom(a.code);
  t.after(() => leaveAll(b));
  await connected([a, b]);

  const closed = nextEvent(a, 'closed', 10_000);
  answer = { status: 403, body: { error: 'Multiplayer is not switched on for this game.', reason: 'not_enabled' } };
  assert.deepEqual(await closed, ['lost', 'Multiplayer is not switched on for this game.']);
  const calls = callsA.calls.length;
  await sleep(2500);
  assert.equal(callsA.calls.length, calls, 'and it stops calling');
});

test('relay: a broadcast from a client costs the host one message to the multiplayer server', async (t) => {
  const [a, b, c, d] = await newRoom('relay', 4);
  t.after(() => leaveAll(a, b, c, d));
  const seen = [a, b, c, d].map(inbox);
  // settle: whatever the host sends as players connect is out before the count starts
  a.broadcast('settled', 1);
  await Promise.all([seen[1], seen[2], seen[3]].map((box) => box.next('settled')));
  const sent = [];
  const realSend = a.link.room.send;
  a.link.room.send = function (type, data) {
    sent.push({ type, data });
    return realSend.call(this, type, data);
  };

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

// A direct link with no room behind it, as a client that has just sent an offer.
function offeringLink() {
  const session = { me: { id: 2 } };
  const link = new GameFuseP2PDirectLink({}, session, { id: 1 }, { PeerConnection: null, iceServers: [], waitSeconds: null });
  link.room = { epoch: 4, host_id: 1 };
  const taken = [];
  link.connection = { hostId: 1, epoch: 4, open: false, answered: false, offerId: 'newest', pc: { setRemoteDescription: async (description) => { taken.push(description.sdp); } } };
  return { link, taken };
}

test('direct: an answer to an older offer is dropped; the answer to the newest one, or one with no id, is taken', async () => {
  let { link, taken } = offeringLink();
  link.receiveSignal({ from: 1, data: { t: 'answer', sdp: 'old', epoch: 4, id: 'older' } });
  await sleep(0);
  assert.deepEqual(taken, []);
  assert.equal(link.connection.answered, false);
  link.receiveSignal({ from: 1, data: { t: 'answer', sdp: 'other-epoch', epoch: 3, id: 'newest' } });
  link.receiveSignal({ from: 9, data: { t: 'answer', sdp: 'not-the-host', epoch: 4, id: 'newest' } });
  link.receiveSignal({ from: 1, data: { t: 'answer', sdp: 'new', epoch: 4, id: 'newest' } });
  link.receiveSignal({ from: 1, data: { t: 'answer', sdp: 'again', epoch: 4, id: 'newest' } });
  await sleep(0);
  assert.deepEqual(taken, ['new']);

  ({ link, taken } = offeringLink());
  link.receiveSignal({ from: 1, data: { t: 'answer', sdp: 'no-id', epoch: 4 } }); // from a host on an older SDK
  await sleep(0);
  assert.deepEqual(taken, ['no-id']);
});

test('direct: every offer has its own id', () => {
  const ids = new Set(Array.from({ length: 200 }, () => GameFuseP2PDirectLink.newId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^[a-z0-9]{9,}$/);
});

test('direct: an incoming frame over 64 KB is dropped without being read', () => {
  const parse = GameFuseP2PDirectLink.parse;
  assert.deepEqual(parse('["m",1,"x",{"a":1}]'), ['m', 1, 'x', { a: 1 }]);
  assert.equal(parse(JSON.stringify(['m', 1, 'big', 'x'.repeat(64 * 1024)])), null);
  assert.equal(parse(JSON.stringify(['m', 1, 'big', 'é'.repeat(33 * 1024)])), null, 'measured in bytes, not characters');
  assert.equal(parse(JSON.stringify(['m', 1, 'fits', 'x'.repeat(63 * 1024)]))[2], 'fits');
  assert.equal(parse('not json'), null);
  assert.equal(parse(new Uint8Array(4)), null);
});

test('the size of a message is the size of the whole frame, and what is sent is what was measured', async (t) => {
  const [a, b] = await newRoom('direct', 2);
  t.after(() => leaveAll(a, b));
  const sent = [];
  const realSendOn = b.link.sendOn;
  b.link.sendOn = function (channel, frame) { sent.push(frame); return realSendOn.call(this, channel, frame); };
  const seenA = inbox(a);
  // the data alone fits in 48 KB; with the type around it, it does not
  const type = 't'.repeat(2000);
  assert.throws(() => b.send(type, 'x'.repeat(47 * 1024)), /48 KB/);
  assert.deepEqual(sent, []);
  b.send('odd', { text: 'é"\\\n', none: undefined, list: [undefined, 1] });
  assert.deepEqual((await seenA.next('odd')).data, { text: 'é"\\\n', list: [null, 1] });
  assert.deepEqual(sent, ['["m","odd",{"text":"é\\"\\\\\\n","list":[null,1]}]']);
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

// ---- node-datachannel beside the app, not beside the SDK ----------------------------------------

// The SDK file run as it would be from a folder with no node-datachannel above it: its own
// import of the package is answered by sdkImport (which throws), every other import is real.
// (Its `import(` is swapped for a function here: Node only lets a test answer a script's imports
// with --experimental-vm-modules.)
// cwd: the folder the app was started in. Returns find() and the list of what was imported.
function sdkBesideTheApp({ cwd, sdkImport, fileImport = (specifier) => import(specifier) }) {
  const source = readFileSync(new URL('../V3/gameFuseP2PMultiplayer.js', import.meta.url), 'utf8');
  const swapped = source.replaceAll('await import(', 'await gfTestImport(');
  assert.equal(swapped.split('gfTestImport(').length - 1, 4, 'the SDK\'s imports: the package, node:module, node:url, the file that was found');
  const imported = [];
  const gfTestImport = async (specifier) => {
    imported.push(specifier);
    if (specifier === 'node-datachannel/polyfill') return sdkImport();
    return specifier.startsWith('file:') ? fileImport(specifier) : import(specifier);
  };
  const context = vm.createContext({ console, gfTestImport, process: { versions: { node: process.versions.node }, cwd: () => cwd } });
  const P2P = vm.runInContext(`${swapped}\n;GameFuseP2PMultiplayer`, context, { filename: '/games/sdk/V3/gameFuseP2PMultiplayer.js' });
  return { find: () => P2P.prototype.peerConnectionClass.call({}), imported };
}

// What Node throws when the package is not in any node_modules above the importing file.
const notInstalled = () => {
  throw Object.assign(new Error("Cannot find package 'node-datachannel' imported from /games/sdk/V3/gameFuseP2PMultiplayer.js"), { code: 'ERR_MODULE_NOT_FOUND' });
};

test('direct: node-datachannel that is not beside the SDK is found from the folder the app was started in', async () => {
  const { find, imported } = sdkBesideTheApp({ cwd: process.cwd(), sdkImport: notInstalled });
  assert.equal(typeof await find(), 'function');
  assert.equal(imported[0], 'node-datachannel/polyfill', 'the SDK\'s own folder is tried first');
  assert.match(imported.at(-1), /^file:.*node_modules\/node-datachannel\//, 'then the file found from the app\'s folder');
});

test('direct: node-datachannel found nowhere rejects with no_direct, the advice, and where it was looked for', async () => {
  const nowhere = path.parse(process.cwd()).root; // no node_modules above it
  const { find, imported } = sdkBesideTheApp({ cwd: nowhere, sdkImport: notInstalled });
  await assert.rejects(find(), (error) => {
    assert.equal(error.code, 'no_direct');
    assert.match(error.message, /npm install node-datachannel/);
    assert.match(error.message, /Relay/);
    assert.match(error.message, /looked for from the SDK's folder and from the folder the app was started in \(/);
    assert.ok(error.message.includes(`(${nowhere})`), error.message);
    return true;
  });
  assert.equal(imported.some((specifier) => specifier.startsWith('file:')), false, 'nothing was found, so nothing was loaded');
});

test('direct: node-datachannel that is found but does not load rejects with no_direct and the real error', async () => {
  // found from the app's folder, and loading it throws
  const wrongBuild = () => { throw new Error('The module was compiled against a different Node.js version'); };
  let sdk = sdkBesideTheApp({ cwd: process.cwd(), sdkImport: notInstalled, fileImport: wrongBuild });
  await assert.rejects(sdk.find(), (error) => {
    assert.equal(error.code, 'no_direct');
    assert.match(error.message, /found node-datachannel but could not load it: The module was compiled against a different Node\.js version/);
    assert.match(error.message, /Relay/);
    return true;
  });
  assert.match(sdk.imported.at(-1), /^file:/);

  // found beside the SDK, and loading it throws: the app's folder is still tried, and can save it
  sdk = sdkBesideTheApp({ cwd: path.parse(process.cwd()).root, sdkImport: () => { throw new Error('dlopen failed: wrong architecture'); } });
  await assert.rejects(sdk.find(), (error) => {
    assert.equal(error.code, 'no_direct');
    assert.match(error.message, /could not load it: dlopen failed: wrong architecture/);
    return true;
  });
  sdk = sdkBesideTheApp({ cwd: process.cwd(), sdkImport: () => { throw new Error('dlopen failed: wrong architecture'); } });
  assert.equal(typeof await sdk.find(), 'function');
});

// ---- connect_failed ---------------------------------------------------------------------------------

// A direct link that is the host (player 1) of a room GameFuse never answers for, with no real
// connections: a test says who is in the room with room(), and opens or ends a player's connection itself.
function hostingLink(players) {
  const session = new GameFuseP2PSession('direct');
  const describe = (list) => ({
    id: 1, code: 'ABCDEF', status: 'open', epoch: 1, host_id: 1, me: { id: 1, name: 'host', seat: 0 },
    players: [{ id: 1, present: true }, ...list].map((player, seat) => ({ name: `p${player.id}`, seat, options: {}, ...player })),
  });
  const link = new GameFuseP2PDirectLink({ api: () => new Promise(() => {}) }, session, describe(players), { PeerConnection: null, iceServers: [], waitSeconds: null });
  session.link = link;
  session.me = link.firstRoom.me;
  link.applyRoom(link.firstRoom);
  const failed = [];
  session.on('connect_failed', (...args) => failed.push(args));
  return {
    session,
    link,
    failed,
    room: (list) => link.applyRoom(describe(list)),
    // as when the player's data channel opens on the host
    open: (id) => { link.peers.set(id, { id, pc: null, channel: null, open: true }); link.watchWaiting(); link.reportPlayers(); },
    end: (id) => link.peerEnded(link.peers.get(id)),
  };
}

test('direct: connect_failed is a static 20 s and a known event', () => {
  assert.equal(GameFuseP2PDirectLink.CONNECT_FAILED_MS, 20_000);
  const session = new GameFuseP2PSession('direct');
  assert.equal(typeof session.on('connect_failed', () => {}), 'function');
  assert.throws(() => session.on('connect_fail', () => {}), /The events are: .*connect_failed/);
});

test('direct: the host is told connect_failed once for a player in the room 20 s who never connected', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { session, failed, room } = hostingLink([{ id: 2, present: true }]);
  t.mock.timers.tick(19_999);
  assert.deepEqual(failed, []);
  t.mock.timers.tick(1);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].length, 1, 'one argument: the player');
  assert.deepEqual(failed[0][0], { id: 2, name: 'p2', seat: 1, connected: false, options: {} });
  assert.deepEqual(failed[0][0], session.players[1], 'the same shape as in the players event');

  // not again: not as time goes by, not as GameFuse describes the room again, not if they stop and start being present
  t.mock.timers.tick(60_000);
  room([{ id: 2, present: true }]);
  room([{ id: 2, present: false }]);
  room([{ id: 2, present: true }]);
  t.mock.timers.tick(60_000);
  assert.equal(failed.length, 1);
  assert.equal(session.closed, false, 'the event only tells: the player is still in the room');
  assert.deepEqual(session.players.map((p) => p.id), [1, 2]);
});

test('direct: connect_failed does not fire for a slow player, the host itself, or a player who is not present', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { failed, room, open } = hostingLink([{ id: 2, present: true }, { id: 3, present: false }]);
  t.mock.timers.tick(19_000);
  open(2); // slow, but in time
  t.mock.timers.tick(120_000);
  assert.deepEqual(failed, [], 'not the slow player, not the host, not the one who is away');

  // the 20 s are 20 s of being present, in a row
  room([{ id: 2, present: true }, { id: 3, present: true }]);
  t.mock.timers.tick(15_000);
  room([{ id: 2, present: true }, { id: 3, present: false }]);
  t.mock.timers.tick(15_000);
  room([{ id: 2, present: true }, { id: 3, present: true }]);
  t.mock.timers.tick(19_999);
  assert.deepEqual(failed, []);
  t.mock.timers.tick(1);
  assert.deepEqual(failed.map(([player]) => player.id), [3]);
});

test('direct: connect_failed fires again only for a player who connected and is then stuck again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { failed, open, end } = hostingLink([{ id: 2, present: true }]);
  t.mock.timers.tick(20_000);
  assert.equal(failed.length, 1);
  open(2); // got in after all
  t.mock.timers.tick(60_000);
  assert.equal(failed.length, 1, 'nothing while they are connected');
  end(2);  // dropped, and their new try does not get through
  t.mock.timers.tick(19_999);
  assert.equal(failed.length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(failed.map(([player]) => player.id), [2, 2]);
  t.mock.timers.tick(60_000);
  assert.equal(failed.length, 2);
});

test('direct: connect_failed is not told about a player who left or was kicked, after the session closed, or on a client', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let { session, link, failed, room } = hostingLink([{ id: 2, present: true }, { id: 3, present: true }]);
  t.mock.timers.tick(10_000);
  room([{ id: 3, present: true }]); // player 2 is gone from the room
  t.mock.timers.tick(10_000);
  assert.deepEqual(failed.map(([player]) => player.id), [3]);

  ({ session, link, failed } = hostingLink([{ id: 2, present: true }]));
  session.leave();
  t.mock.timers.tick(60_000);
  assert.deepEqual(failed, []);
  assert.equal(link.waitingFor.size, 0);

  // no longer the host: the clocks stop, and a client's session never has the event
  ({ session, link, failed } = hostingLink([{ id: 2, present: true }]));
  link.hosting = false;
  link.watchWaiting();
  assert.equal(link.waitingFor.size, 0);
  session.hostId = 2;
  session.linkConnectFailed(2);
  t.mock.timers.tick(60_000);
  assert.deepEqual(failed, []);
});

// One client's game cannot make connections at all (as behind a network that blocks them); the 20 s are cut short.
test('connect_failed with real players: the host hears it for the one player who cannot connect; clients and relay never do', async (t) => {
  const real = Object.getOwnPropertyDescriptor(GameFuseP2PDirectLink, 'CONNECT_FAILED_MS');
  Object.defineProperty(GameFuseP2PDirectLink, 'CONNECT_FAILED_MS', { configurable: true, get: () => 2500 });
  t.after(() => Object.defineProperty(GameFuseP2PDirectLink, 'CONNECT_FAILED_MS', real));
  class Blocked { constructor() { throw new Error('blocked'); } }
  const warn = console.warn;
  console.warn = () => {}; // the blocked player's SDK says it could not start a connection
  t.after(() => { console.warn = warn; });

  const a = await (await newPlayer('direct')).createRoom({ maxPlayers: 3 });
  const b = await (await newPlayer('direct', { RTCPeerConnection: Blocked })).joinRoom(a.code);
  const c = await (await newPlayer('direct')).joinRoom(a.code);
  const [ra, rb] = await newRoom('relay', 2);
  t.after(() => leaveAll(a, b, c, ra, rb));
  const failed = { a: [], other: [] };
  a.on('connect_failed', (player) => failed.a.push(player));
  for (const session of [b, c, ra, rb]) session.on('connect_failed', (player) => failed.other.push(player));

  await until(() => failed.a.length > 0, 'connect_failed on the host', 15_000);
  await sleep(4000);
  assert.deepEqual(failed.a.map((player) => player.id), [b.me.id], 'once, and only for the player who could not connect');
  assert.deepEqual(failed.a[0], a.players.find((player) => player.id === b.me.id));
  assert.equal(failed.a[0].connected, false);
  assert.deepEqual(failed.other, []);
  assert.equal(a.players.find((player) => player.id === c.me.id).connected, true);
  assert.deepEqual(a.players.map((player) => player.id), [a.me.id, b.me.id, c.me.id], 'nobody was removed');
});
