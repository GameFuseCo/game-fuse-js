// Steam (V3/gameFuse.js, V3/gameFuseUser.js): GameFuse.signInWithSteam, linkSteam, the Steam fields
// on a player and downloadSteamFriends. Runs the one-file build against a small stand-in server that
// answers like GameFuse does for POST /users/steam and GET /steam_friends.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';

const GAME_ID = 42;
const TOKEN = 'game-token';
const GOOD_TICKET = '14000000abcdef';
const ME = { id: 7, username: 'gabe', credits: 12, score: 3, email: '', is_new_user: true,
  last_login: '2026-12-28T10:00:00.000Z', number_of_logins: 1, authentication_token: 'tok-7',
  steam_id: '76561198000000001', steam_name: 'Gabe', steam_avatar_url: 'https://avatars.steamstatic.com/a_full.jpg',
  // the full sign-in answer, like POST /sessions
  game_user_attributes: [{ key: 'level', value: '7' }], game_user_store_items: [],
  friends: [{ id: 9, username: 'sam', credits: 0, score: 1, email: '', is_new_user: false, steam_name: 'Sam on Steam', steam_avatar_url: '' }] };
const EMAIL_PLAYER = { id: 11, username: 'robin', credits: 5, score: 2, email: 'robin@example.com', is_new_user: false,
  last_login: '2026-12-28T10:00:00.000Z', number_of_logins: 4, authentication_token: 'tok-11' };
const FRIEND = { id: 8, username: 'robin h', credits: 0, score: 40, email: '', is_new_user: false,
  steam_id: '76561198000000002', steam_name: 'Robin H', steam_avatar_url: 'https://avatars.steamstatic.com/b_full.jpg' };

const state = {};
function reset() { Object.assign(state, { posts: [], links: [], friendCalls: [], friendsPrivate: false, friendsStatus: 200, friendsUnavailable: null, friendsDelay: 0, linkStatus: 200 }); }
reset();

let server, base;
before(async () => {
  server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://x');
    const json = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
    if (url.pathname === '/api/games/verify') return json(200, { id: GAME_ID, name: 'Test', description: '', token: TOKEN, game_variables: [] });
    if (url.pathname === '/api/games/store_items') return json(200, { store_items: [] });
    if (url.pathname === '/api/users/steam' && request.method === 'POST') {
      let text = '';
      request.on('data', (chunk) => { text += chunk; });
      request.on('end', () => {
        const body = JSON.parse(text);
        state.posts.push({ body, type: request.headers['content-type'] });
        if (String(body.game_id) !== String(GAME_ID) || body.game_token !== TOKEN) return json(404, { error: 'Game ID or Token incorrect', code: 'game_not_found' });
        if (body.ticket === 'ee') { response.writeHead(503, { 'content-type': 'application/json', 'retry-after': '7' }); return response.end(JSON.stringify({ error: 'Steam is busy just now. Please try again in a moment.', code: 'steam_busy' })); }
        if (body.ticket !== GOOD_TICKET) return json(401, { error: 'Steam did not accept this ticket. Get a new one with GetAuthTicketForWebApi and try again.', code: 'steam_ticket_refused' });
        json(200, ME);
      });
      return;
    }
    if (url.pathname === '/api/sessions' && request.method === 'POST') return json(200, EMAIL_PLAYER);
    if (url.pathname === '/api/users/steam/link' && request.method === 'POST') {
      let text = '';
      request.on('data', (chunk) => { text += chunk; });
      request.on('end', () => {
        state.links.push({ body: JSON.parse(text), token: request.headers['authentication-token'] });
        if (state.linkStatus === 409) return json(409, { error: 'This Steam account already has a player in this game. Sign in with Steam to use it.', code: 'steam_already_linked' });
        json(200, { id: 11, username: 'robin', credits: 5, score: 2, email: 'robin@example.com', is_new_user: false, steam_id: ME.steam_id, steam_name: 'Gabe', steam_avatar_url: ME.steam_avatar_url });
      });
      return;
    }
    if (url.pathname === '/api/steam_friends') {
      state.friendCalls.push(request.headers['authentication-token']);
      const answer = () => {
        if (state.friendsStatus !== 200) return json(state.friendsStatus, { error: 'Steam is not available just now. Please try again.', code: 'steam_unavailable' });
        if (!['tok-7', 'tok-11'].includes(request.headers['authentication-token'])) { response.writeHead(401); return response.end('no'); }
        if (state.friendsUnavailable) return json(200, { steam_friends: [], steam_friends_private: false, steam_friends_unavailable: state.friendsUnavailable });
        return json(200, state.friendsPrivate ? { steam_friends: [], steam_friends_private: true, steam_friends_unavailable: null } : { steam_friends: [FRIEND], steam_friends_private: false, steam_friends_unavailable: null });
      };
      return state.friendsDelay ? setTimeout(answer, state.friendsDelay) : answer();
    }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(reset);

// A fresh copy of the SDK, as a page would have.
async function newSdk() {
  const quiet = { ...console, log() {}, error() {} };
  const context = vm.createContext({ console: quiet, fetch, FormData, URL, URLSearchParams, WebSocket, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout, Uint8Array, ArrayBuffer });
  vm.runInContext(readFileSync(new URL('../gameFuseFull.min.js', import.meta.url), 'utf8'), context);
  const sdk = vm.runInContext('({ GameFuse, GameFuseUser })', context);
  sdk.GameFuse.setBaseURL(`${base}/api`);
  const set = await called((cb) => sdk.GameFuse.setUpGame(GAME_ID, TOKEN, cb));
  assert.equal(set.hasError, false, set.message);
  return sdk;
}
function called(run) {
  return new Promise((resolve) => run((message, hasError) => resolve({ message, hasError })));
}

test('signInWithSteam sends the game, the ticket as lower-case hex, and signs the player in', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  const result = await called((cb) => GameFuse.signInWithSteam(GOOD_TICKET.toUpperCase(), cb));

  assert.equal(result.hasError, false, result.message);
  assert.deepEqual(state.posts[0].body, { game_id: String(GAME_ID), game_token: TOKEN, ticket: GOOD_TICKET });
  assert.match(state.posts[0].type, /application\/json/);
  assert.equal(GameFuse.getLastSteamError(), null);

  const me = GameFuseUser.CurrentUser;
  assert.equal(me.IsSignedIn(), true);
  assert.equal(me.getID(), 7);
  assert.equal(me.getUsername(), 'gabe');
  assert.equal(me.getCredits(), 12);
  assert.equal(me.getScore(), 3);
  assert.equal(me.getAuthenticationToken(), 'tok-7');
  assert.equal(me.getIsNewUser(), true);
  assert.equal(me.getSteamID(), '76561198000000001');
  assert.equal(me.getSteamName(), 'Gabe');
  assert.equal(me.getSteamAvatarUrl(), 'https://avatars.steamstatic.com/a_full.jpg');
  assert.equal(me.getIsSteamUser(), true);
});

test('signInWithSteam fills the saved data the answer carries, like an email sign-in', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);

  const me = GameFuseUser.CurrentUser;
  assert.equal(me.getAttributeValue('level'), '7');
  const friends = me.getFriends();
  assert.equal(friends.length, 1);
  // another player: Steam name and avatar, but no Steam ID
  assert.equal(friends[0].getSteamName(), 'Sam on Steam');
  assert.equal(friends[0].getSteamID(), undefined);
  assert.equal(friends[0].getIsSteamUser(), true);
});

test('signInWithSteam takes the ticket bytes and an identity, and can be awaited', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(new Uint8Array([0x14, 0, 0, 0, 0xab, 0xcd, 0xef]), undefined, 'my-game');

  assert.equal(state.posts[0].body.ticket, GOOD_TICKET);
  assert.equal(state.posts[0].body.identity, 'my-game');
  assert.equal(GameFuseUser.CurrentUser.IsSignedIn(), true);
});

test('signInWithSteam reports the server\'s own words and code when Steam refuses the ticket, and the promise still resolves', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  let seen;
  await GameFuse.signInWithSteam('00FF', (message, hasError) => { seen = { message, hasError }; });

  assert.equal(seen.hasError, true);
  assert.match(seen.message, /Steam did not accept this ticket/);
  assert.equal(GameFuseUser.CurrentUser.IsSignedIn(), false);
  assert.deepEqual({ ...GameFuse.getLastSteamError() }, { message: seen.message, code: 'steam_ticket_refused', status: 401, retryAfter: undefined });
});

test('getLastSteamError carries Retry-After when Steam is busy', async () => {
  const { GameFuse } = await newSdk();
  const result = await called((cb) => GameFuse.signInWithSteam('EE', cb));

  assert.equal(result.hasError, true);
  const error = GameFuse.getLastSteamError();
  assert.equal(error.code, 'steam_busy');
  assert.equal(error.status, 503);
  assert.equal(error.retryAfter, 7);
});

test('signInWithSteam reports a ticket that is not hex without calling the server', async () => {
  const { GameFuse } = await newSdk();
  const result = await called((cb) => GameFuse.signInWithSteam('not a ticket', cb));

  assert.equal(result.hasError, true);
  assert.match(result.message, /hex string/);
  assert.equal(state.posts.length, 0);
});

test('signInWithSteam before setUpGame calls the callback with the error, and does not reject', async () => {
  const quiet = { ...console, log() {}, error() {} };
  const context = vm.createContext({ console: quiet, fetch, FormData, URL, URLSearchParams, WebSocket, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout, Uint8Array, ArrayBuffer });
  vm.runInContext(readFileSync(new URL('../gameFuseFull.min.js', import.meta.url), 'utf8'), context);
  const { GameFuse } = vm.runInContext('({ GameFuse })', context);
  GameFuse.setBaseURL(`${base}/api`);

  const result = await called((cb) => GameFuse.signInWithSteam(GOOD_TICKET, cb));
  assert.equal(result.hasError, true);
  assert.match(result.message, /set up your game/);
  assert.equal(state.posts.length, 0);
});

test('a Steam call gives up after steamRequestTimeoutMs', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  GameFuse.steamRequestTimeoutMs = 40;
  state.friendsDelay = 400;
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, true);
  assert.equal(GameFuse.getLastSteamError().code, 'timeout');
  await new Promise((resolve) => setTimeout(resolve, 450)); // let the stand-in server finish
});

test('steamTicketToHex: bytes, a used length, plain arrays and hex strings, always lower case', async () => {
  const { GameFuse } = await newSdk();
  assert.equal(GameFuse.steamTicketToHex(new Uint8Array([1, 2, 255])), '0102ff');
  assert.equal(GameFuse.steamTicketToHex(new Uint8Array([1, 2, 255, 0, 0]), 3), '0102ff');
  assert.equal(GameFuse.steamTicketToHex([10, 11]), '0a0b');
  assert.equal(GameFuse.steamTicketToHex(new Uint8Array([9, 8]).buffer), '0908');
  assert.equal(GameFuse.steamTicketToHex(Buffer.from([0xde, 0xad])), 'dead');
  assert.equal(GameFuse.steamTicketToHex(' ABcd '), 'abcd');
  assert.throws(() => GameFuse.steamTicketToHex('abc'), /hex string/);
  assert.throws(() => GameFuse.steamTicketToHex(new Uint8Array(0)), /empty/);
  assert.throws(() => GameFuse.steamTicketToHex(null), /hex string/);
});

test('downloadSteamFriends fills getSteamFriends with players who carry Steam fields', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, false, result.message);
  assert.deepEqual(state.friendCalls, ['tok-7']);
  const friends = GameFuseUser.CurrentUser.getSteamFriends();
  assert.equal(friends.length, 1);
  assert.equal(friends[0].getUsername(), 'robin h');
  assert.equal(friends[0].getID(), 8);
  assert.equal(friends[0].getSteamID(), '76561198000000002');
  assert.equal(friends[0].getSteamName(), 'Robin H');
  assert.equal(friends[0].getSteamAvatarUrl(), 'https://avatars.steamstatic.com/b_full.jpg');
  assert.equal(friends[0].getIsOtherUser(), true);
  assert.equal(GameFuseUser.CurrentUser.getSteamFriendsPrivate(), false);
  assert.equal(GameFuseUser.CurrentUser.getSteamFriendsUnavailable(), undefined);
});

test('downloadSteamFriends keeps the list for 60 seconds, shares one request, and force asks again', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  const me = GameFuseUser.CurrentUser;

  state.friendsDelay = 30;
  const both = await Promise.all([called((cb) => me.downloadSteamFriends(cb)), called((cb) => me.downloadSteamFriends(cb))]);
  assert.deepEqual(both.map((r) => r.hasError), [false, false]);
  assert.equal(state.friendCalls.length, 1);
  state.friendsDelay = 0;

  const again = await called((cb) => me.downloadSteamFriends(cb));
  assert.equal(again.hasError, false);
  assert.equal(state.friendCalls.length, 1);
  assert.equal(me.getSteamFriends().length, 1);

  await called((cb) => me.downloadSteamFriends(cb, true));
  assert.equal(state.friendCalls.length, 2);

  // a new sign-in starts with no kept list
  await GameFuse.signInWithSteam(GOOD_TICKET);
  await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));
  assert.equal(state.friendCalls.length, 3);
});

test('downloadSteamFriends says when the Steam friends list is private', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  state.friendsPrivate = true;
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, false);
  assert.equal(GameFuseUser.CurrentUser.getSteamFriends().length, 0);
  assert.equal(GameFuseUser.CurrentUser.getSteamFriendsPrivate(), true);
});

test('downloadSteamFriends says why the list is empty for a player or a game without Steam', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  state.friendsUnavailable = 'steam_not_set_up';
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, false);
  assert.equal(GameFuseUser.CurrentUser.getSteamFriendsUnavailable(), 'steam_not_set_up');
  assert.equal(GameFuseUser.CurrentUser.getSteamFriendsPrivate(), false);
});

test('downloadSteamFriends reports an error with its code when Steam cannot be reached, and does not keep it', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  await GameFuse.signInWithSteam(GOOD_TICKET);
  state.friendsStatus = 503;
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, true);
  assert.match(result.message, /not available just now/);
  assert.equal(GameFuse.getLastSteamError().code, 'steam_unavailable');

  state.friendsStatus = 200;
  const next = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));
  assert.equal(next.hasError, false);
  assert.equal(state.friendCalls.length, 2);
});

test('downloadSteamFriends before sign-in says so without calling the server', async () => {
  const { GameFuseUser } = await newSdk();
  const result = await called((cb) => GameFuseUser.CurrentUser.downloadSteamFriends(cb));

  assert.equal(result.hasError, true);
  assert.match(result.message, /Sign in before downloading Steam friends/);
  assert.equal(state.friendCalls.length, 0);
});

test('linkSteam links a Steam account to the signed-in email player', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  const signedIn = await called((cb) => GameFuse.signIn('robin@example.com', 'password', cb));
  assert.equal(signedIn.hasError, false, signedIn.message);
  const me = GameFuseUser.CurrentUser;
  assert.equal(me.getIsSteamUser(), false);

  const result = await called((cb) => me.linkSteam(new Uint8Array([0x14, 0, 0, 0, 0xab, 0xcd, 0xef]), cb, 'my-game'));
  assert.equal(result.hasError, false, result.message);
  assert.deepEqual(state.links, [{ body: { ticket: GOOD_TICKET, identity: 'my-game' }, token: 'tok-11' }]);
  assert.equal(me.getSteamID(), ME.steam_id);
  assert.equal(me.getSteamName(), 'Gabe');
  assert.equal(me.getIsSteamUser(), true);
  assert.equal(me.getAuthenticationToken(), 'tok-11');
});

test('linkSteam reports steam_already_linked, and needs a signed-in player', async () => {
  const { GameFuse, GameFuseUser } = await newSdk();
  const early = await called((cb) => GameFuseUser.CurrentUser.linkSteam(GOOD_TICKET, cb));
  assert.equal(early.hasError, true);
  assert.match(early.message, /Sign in before linking/);
  assert.equal(state.links.length, 0);

  await called((cb) => GameFuse.signIn('robin@example.com', 'password', cb));
  state.linkStatus = 409;
  const result = await called((cb) => GameFuseUser.CurrentUser.linkSteam(GOOD_TICKET, cb));
  assert.equal(result.hasError, true);
  assert.equal(GameFuse.getLastSteamError().code, 'steam_already_linked');
  assert.equal(GameFuse.getLastSteamError().status, 409);
  assert.equal(GameFuseUser.CurrentUser.getIsSteamUser(), false);
});

test('a player who did not sign in with Steam has no Steam fields', async () => {
  const { GameFuseUser } = await newSdk();
  assert.equal(GameFuseUser.CurrentUser.getSteamID(), undefined);
  assert.equal(GameFuseUser.CurrentUser.getSteamName(), undefined);
  assert.equal(GameFuseUser.CurrentUser.getIsSteamUser(), false);
  assert.deepEqual(GameFuseUser.CurrentUser.getSteamFriends().length, 0);
});
