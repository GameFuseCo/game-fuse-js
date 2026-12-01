// The whole one-file build (gameFuseFull.min.js) against a real GameFuse server: sign up, sign in,
// user data, store, leaderboards, friends, chat, groups and game rounds.
//
// Needs a local game-fuse-rails server (not production: it uses the /test_suite helpers) and a
// system-admin service key:
//   GAMEFUSE_TEST_API_URL=http://localhost:3000/api/v3 GAMEFUSE_TEST_KEY_NAME=... GAMEFUSE_TEST_KEY_TOKEN=... npm test
// Without those it is skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const API = process.env.GAMEFUSE_TEST_API_URL;
const KEY = { 'service-key-name': process.env.GAMEFUSE_TEST_KEY_NAME, 'service-key-token': process.env.GAMEFUSE_TEST_KEY_TOKEN };
const skip = API && KEY['service-key-token'] ? false : 'set GAMEFUSE_TEST_API_URL, GAMEFUSE_TEST_KEY_NAME and GAMEFUSE_TEST_KEY_TOKEN to run';

// A fresh copy of the SDK (its own signed-in user), as a browser page would have.
function newSdk() {
  const quiet = { ...console, log() {}, error() {} };
  const context = vm.createContext({ console: quiet, fetch, FormData, URL, URLSearchParams, WebSocket, TextEncoder, TextDecoder, AbortController, setTimeout, clearTimeout });
  vm.runInContext(readFileSync(new URL('../gameFuseFull.min.js', import.meta.url), 'utf8'), context);
  const sdk = vm.runInContext('({ GameFuse, GameFuseUser, GameFuseFriendRequest, GameFuseChat, GameFuseGroup, GameFuseGameRound, GameFuseStoreItem })', context);
  sdk.GameFuse.setBaseURL(API);
  return sdk;
}

// Values made inside the SDK's own vm context are compared as plain data.
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

// Runs an SDK call that reports through callback(message, hasError) and returns that report.
function called(run) {
  return new Promise((resolve) => run((message, hasError) => resolve({ message, hasError })));
}
async function ok(run, what) {
  const result = await called(run);
  assert.equal(result.hasError, false, `${what}: ${result.message}`);
  return result;
}

let game;
before(async () => {
  if (skip) return;
  const made = await fetch(`${API}/test_suite/create_game`, { method: 'POST', headers: KEY });
  assert.equal(made.status, 201, await made.clone().text());
  game = await made.json();
  for (const [name, cost] of [['Gold paddle', 5], ['Red ball', 500]]) {
    const item = await fetch(`${API}/test_suite/create_store_items?game_id=${game.id}&name=${encodeURIComponent(name)}&description=d&category=c&cost=${cost}`, { method: 'POST', headers: KEY });
    assert.equal(item.status, 201);
  }
});
after(async () => {
  if (game) await fetch(`${API}/test_suite/clean_up_test?game_id=${game.id}`, { method: 'DELETE', headers: KEY });
});

let counter = 0;
// Letters only, and none that spell anything: the server turns down rude-looking usernames.
const unique = () => 'tester' + [...String(Date.now() % 1e9) + String(counter++)].map((digit) => 'bdklmnqrvx'[digit]).join('');

// A signed-up player with their own copy of the SDK.
async function newPlayer() {
  const sdk = newSdk();
  await ok((cb) => sdk.GameFuse.setUpGame(game.id, game.token, cb), 'setUpGame');
  const username = unique();
  await ok((cb) => sdk.GameFuse.signUp(`${username}@example.com`, 'password1', 'password1', username, cb), 'signUp');
  return { ...sdk, username, email: `${username}@example.com`, me: () => sdk.GameFuseUser.CurrentUser };
}

test('setUpGame reports a wrong token through the callback', { skip }, async () => {
  const { GameFuse } = newSdk();
  const result = await called((cb) => GameFuse.setUpGame(game.id, 'wrong', cb));
  assert.equal(result.hasError, true);
});

test('sign up, sign in, credits, score and custom data', { skip }, async () => {
  const p = await newPlayer();
  assert.equal(p.me().IsSignedIn(), true);
  assert.equal(p.me().getUsername(), p.username);
  assert.ok(p.me().getAuthenticationToken());
  assert.equal(p.GameFuse.getStoreItems().length, 2);

  await ok((cb) => p.me().addCredits(50, cb), 'addCredits');
  assert.equal(p.me().getCredits(), 50);
  await ok((cb) => p.me().setCredits(20, cb), 'setCredits');
  assert.equal(p.me().getCredits(), 20);
  await ok((cb) => p.me().addScore(7, cb), 'addScore');
  await ok((cb) => p.me().setScore(9, cb), 'setScore');
  assert.equal(p.me().getScore(), 9);

  await ok((cb) => p.me().setAttribute('color', 'green', cb), 'setAttribute');
  await ok((cb) => p.me().setAttributes({ hat: 'top', level: '3' }, cb), 'setAttributes');
  same(p.me().getAttributesKeys().sort(), ['color', 'hat', 'level']);
  assert.equal(p.me().getAttributeValue('hat'), 'top');
  p.me().setAttributeLocal('level', '4');
  await ok((cb) => p.me().syncLocalAttributes(cb), 'syncLocalAttributes');
  same({ ...p.me().getDirtyAttributes() }, {});
  await ok((cb) => p.me().removeAttribute('color', cb), 'removeAttribute');
  same(p.me().getAttributesKeys().sort(), ['hat', 'level']);

  // a second page load: sign in brings everything back
  const again = newSdk();
  await ok((cb) => again.GameFuse.setUpGame(game.id, game.token, cb), 'setUpGame');
  const wrong = await called((cb) => again.GameFuse.signIn(p.email, 'not-it', cb));
  assert.equal(wrong.hasError, true);
  assert.equal(wrong.message, 'Incorrect Password');
  const nobody = await called((cb) => again.GameFuse.signIn('nobody@example.com', 'password1', cb));
  assert.equal(nobody.message, 'User Not Found!');
  await ok((cb) => again.GameFuse.signIn(p.email, 'password1', cb), 'signIn');
  assert.ok(Math.abs(again.GameFuseUser.CurrentUser.getLastLogin().getTime() - Date.now()) < 2 * 86_400_000, String(again.GameFuseUser.CurrentUser.getLastLogin()));
  const me = again.GameFuseUser.CurrentUser;
  assert.equal(me.getCredits(), 20);
  assert.equal(me.getScore(), 9);
  assert.equal(me.getAttributeValue('level'), '4');
  await ok((cb) => me.refreshUserData(cb), 'refreshUserData');
  assert.equal(me.getAttributeValue('hat'), 'top');
});

test('signing up twice with one email reports an error', { skip }, async () => {
  const p = await newPlayer();
  const result = await called((cb) => p.GameFuse.signUp(p.email, 'password1', 'password1', p.username, cb));
  assert.equal(result.hasError, true);
  assert.match(result.message, /^User could not sign up: /);
  const short = await called((cb) => p.GameFuse.signUp(`${unique()}@example.com`, 'abc', 'abc', unique(), cb));
  assert.equal(short.hasError, true);
});

test('store: buy and remove an item', { skip }, async () => {
  const p = await newPlayer();
  await ok((cb) => p.me().addCredits(10, cb), 'addCredits');
  const paddle = p.GameFuse.getStoreItems().find((item) => item.getName() === 'Gold paddle');
  const tooDear = await called((cb) => p.me().purchaseStoreItem(p.GameFuse.getStoreItems().find((item) => item.getName() === 'Red ball'), cb));
  assert.equal(tooDear.hasError, true);
  assert.match(tooDear.message, /Not Enough Credits/i);
  await ok((cb) => p.me().purchaseStoreItem(paddle, cb), 'purchaseStoreItem');
  assert.equal(p.me().getCredits(), 5);
  same(p.me().getPurchasedStoreItems().map((item) => item.getName()), ['Gold paddle']);
  await ok((cb) => p.me().removeStoreItem(paddle, true, cb), 'removeStoreItem');
  assert.equal(p.me().getCredits(), 10);
  assert.equal(p.me().getPurchasedStoreItems().length, 0);
});

test('leaderboards: add, read for the game and the player, clear', { skip }, async () => {
  const p = await newPlayer();
  await ok((cb) => p.me().addLeaderboardEntry('Wins', 21, { deaths: 3 }, cb), 'addLeaderboardEntry');
  await ok((cb) => p.me().addLeaderboardEntry('Wins', 30, null, cb), 'addLeaderboardEntry without extras');
  await ok((cb) => p.GameFuse.Instance.getLeaderboard(5, false, 'Wins', cb), 'GameFuse.Instance.getLeaderboard');
  const entries = p.GameFuse.Instance.leaderboardEntries;
  same(entries.map((entry) => entry.getScore()), [30, 21]);
  assert.equal(entries[0].getUsername(), p.username);
  same(entries[1].getExtraAttributes(), { deaths: 3 });
  await ok((cb) => p.GameFuse.Instance.getLeaderboard(5, true, 'Wins', cb), 'one per user');
  same(p.GameFuse.Instance.leaderboardEntries.map((entry) => entry.getScore()), [30]);
  await ok((cb) => p.me().getLeaderboard(5, false, cb), 'user getLeaderboard');
  assert.equal(p.GameFuse.Instance.leaderboardEntries.length, 2);
  await ok((cb) => p.me().clearLeaderboardEntries('Wins', cb), 'clearLeaderboardEntries');
  // the server answers "No entries for this leaderboard name" once it is empty
  const empty = await called((cb) => p.GameFuse.Instance.getLeaderboard(5, false, 'Wins', cb));
  assert.equal(empty.hasError, true);
});

test('friends: send, accept, decline, cancel, unfriend', { skip }, async () => {
  const [ava, kim, sam] = await Promise.all([newPlayer(), newPlayer(), newPlayer()]);
  await ok((cb) => ava.GameFuseFriendRequest.send(kim.username, cb), 'send');
  assert.equal(ava.me().getOutgoingFriendRequests()[0].getOtherUser().getUsername(), kim.username);

  await ok((cb) => kim.me().refreshUserData(cb), 'refreshUserData');
  const incoming = kim.me().getIncomingFriendRequests();
  assert.equal(incoming.length, 1);
  await ok((cb) => incoming[0].accept(cb), 'accept');
  same(kim.me().getFriends().map((friend) => friend.getUsername()), [ava.username]);

  await ok((cb) => ava.me().refreshUserData(cb), 'refreshUserData');
  const friend = ava.me().getFriends()[0];
  assert.equal(friend.getUsername(), kim.username);
  await ok((cb) => friend.unfriend(cb), 'unfriend');
  assert.equal(ava.me().getFriends().length, 0);

  await ok((cb) => ava.GameFuseFriendRequest.send(sam.username, cb), 'send');
  await ok((cb) => ava.me().getOutgoingFriendRequests()[0].cancel(cb), 'cancel');
  await ok((cb) => ava.GameFuseFriendRequest.send(sam.username, cb), 'send again');
  await ok((cb) => sam.me().refreshUserData(cb), 'refreshUserData');
  await ok((cb) => sam.me().getIncomingFriendRequests()[0].decline(cb), 'decline');
  assert.equal(sam.me().getFriends().length, 0);
});

test('chat: direct messages, replies, read marks', { skip }, async () => {
  const [ava, kim] = await Promise.all([newPlayer(), newPlayer()]);
  await ok((cb) => ava.GameFuseChat.sendMessage(kim.username, 'rematch?', cb), 'GameFuseChat.sendMessage');
  const chat = ava.me().getDirectChats()[0];
  same(chat.getParticipants().map((user) => user.getUsername()).sort(), [ava.username, kim.username].sort());
  await ok((cb) => chat.sendMessage('one more', cb), 'chat.sendMessage');
  same(chat.getMessages().map((message) => message.getText()), ['one more', 'rematch?']);
  assert.equal(chat.getMessages()[0].getIsFromMe(), true);

  await ok((cb) => kim.GameFuseChat.downloadChats(cb), 'downloadChats');
  const theirs = kim.me().getDirectChats()[0];
  assert.equal(theirs.getMessages().length, 2);
  assert.equal(theirs.getMessages()[0].getIsFromMe(), false);
  assert.equal(theirs.getMessages()[0].getUser().getUsername(), ava.username);
  await ok((cb) => theirs.getMessages()[0].markAsRead(cb), 'markAsRead');
  assert.equal(theirs.getMessages()[0].getIsRead(), true);
  await ok((cb) => theirs.sendMessage('ok', cb), 'reply');
});

test('groups: create, invite, join requests, admins, messages, data, leave, destroy', { skip }, async () => {
  const [ava, kim, sam] = await Promise.all([newPlayer(), newPlayer(), newPlayer()]);
  await ok((cb) => ava.GameFuseGroup.create({ name: `Red ${unique()}`, maxGroupSize: 4, canAutoJoin: false, isInviteOnly: false }, cb), 'create');
  const team = ava.me().getGroups()[0];
  assert.equal(team.getMaxGroupSize(), 4);

  // invite kim, who accepts
  await ok((cb) => team.invite(kim.username, cb), 'invite');
  assert.equal(team.getInvites().length, 1);
  await ok((cb) => kim.me().refreshUserData(cb), 'refreshUserData');
  const invite = kim.me().getGroupInvites()[0];
  assert.equal(invite.getGroup().getName(), team.getName());
  assert.equal(invite.getInviter().getUsername(), ava.username);
  await ok((cb) => invite.accept(cb), 'invite.accept');
  assert.equal(kim.me().getGroups().length, 1);

  // sam finds the group and asks to join; ava accepts
  await ok((cb) => sam.GameFuseGroup.downloadAvailableGroups(cb), 'downloadAvailableGroups');
  const found = sam.me().getDownloadedAvailableGroups().find((group) => group.getID() === team.getID());
  assert.ok(found, 'the group is in the list');
  await ok((cb) => found.requestToJoin(cb), 'requestToJoin');
  assert.equal(sam.me().getGroupJoinRequests().length, 1);
  await ok((cb) => team.downloadFullData(cb), 'downloadFullData');
  assert.equal(team.getJoinRequests().length, 1);
  await ok((cb) => team.getJoinRequests()[0].accept(cb), 'joinRequest.accept');
  await ok((cb) => team.downloadFullData(cb), 'downloadFullData');
  assert.equal(team.getMembers().length, 3);

  // admin things
  const kimInTeam = team.getMembers().find((user) => user.getUsername() === kim.username);
  const samInTeam = team.getMembers().find((user) => user.getUsername() === sam.username);
  await ok((cb) => team.makeMemberAdmin(kimInTeam, cb), 'makeMemberAdmin');
  await ok((cb) => team.removeMember(samInTeam, cb), 'removeMember');
  await ok((cb) => team.update({ name: `Blue ${unique()}`, maxGroupSize: 8 }, cb), 'update');
  assert.equal(team.getMaxGroupSize(), 8);

  // group chat and group data
  await ok((cb) => team.sendMessage('gg', cb), 'group sendMessage');
  assert.equal(ava.me().getGroupChats()[0].getMessages()[0].getText(), 'gg');
  await ok((cb) => team.createAttribute({ key: 'motto', value: 'never tilt', others_can_edit: true }, cb), 'createAttribute');
  await ok((cb) => team.modifyAttribute('motto', 'sometimes tilt', cb), 'modifyAttribute');
  await ok((cb) => team.getAttributes(cb), 'getAttributes');
  same(team.getLoadedAttributes().map((a) => [a.key, a.value, a.canEdit]), [['motto', 'sometimes tilt', true]]);

  // kim leaves, ava deletes the group
  await ok((cb) => kim.me().getGroups()[0].leave(cb), 'leave');
  assert.equal(kim.me().getGroups().length, 0);
  await ok((cb) => team.destroy(cb), 'destroy');
  assert.equal(ava.me().getGroups().length, 0);
});

test('groups: an open group can be joined straight away', { skip }, async () => {
  const [ava, kim] = await Promise.all([newPlayer(), newPlayer()]);
  await ok((cb) => ava.GameFuseGroup.create({ name: `Open ${unique()}`, maxGroupSize: 10, canAutoJoin: true, isInviteOnly: false }, cb), 'create');
  await ok((cb) => kim.GameFuseGroup.downloadAvailableGroups(cb), 'downloadAvailableGroups');
  const open = kim.me().getDownloadedAvailableGroups().find((group) => group.getID() === ava.me().getGroups()[0].getID());
  await ok((cb) => kim.GameFuseGroup.downloadAvailableGroups(cb), 'downloadAvailableGroups again');
  assert.equal(kim.me().getDownloadedAvailableGroups().filter((group) => group.getID() === open.getID()).length, 1, 'listed once');
  await ok((cb) => open.join(cb), 'join');
  assert.equal(kim.me().getGroups().length, 1);
});

test('game rounds: single player, update, multiplayer with a second player, destroy', { skip }, async () => {
  const [ava, kim] = await Promise.all([newPlayer(), newPlayer()]);
  const start = new Date(Date.now() - 60_000);
  await ok((cb) => ava.GameFuseGameRound.create({ gameType: 'Time Trial', gameUserID: ava.me().getID(), score: 10, startTime: start, metadata: { track: 'A' } }, cb), 'create');
  const round = ava.me().getGameRounds()[0];
  assert.equal(round.getGameType(), 'Time Trial');
  assert.equal(round.isMultiplayer(), false);
  await ok((cb) => round.update({ score: 25, endTime: new Date() }, cb), 'update');
  assert.equal(round.getScore(), 25);
  assert.ok(round.getEndTime() instanceof Date || typeof round.getEndTime() === 'object');

  await ok((cb) => ava.GameFuseGameRound.create({ gameType: 'Duel', gameUserID: ava.me().getID(), multiplayer: true, place: 1 }, cb), 'create multiplayer');
  const duel = ava.me().getGameRounds()[0];
  assert.equal(duel.isMultiplayer(), true);
  // the second player adds their own result to the same round
  await ok((cb) => kim.GameFuseGameRound.create({ gameType: 'Duel', multiplayerGameRoundID: duel.getMultiplayerGameRoundID(), place: 2, score: 3 }, cb), 'second player');
  const theirs = kim.me().getGameRounds()[0];
  assert.equal(theirs.getMultiplayerGameRoundID(), duel.getMultiplayerGameRoundID());
  assert.equal(theirs.getRankings().length, 2);
  assert.equal(theirs.getNumberOfPlayers(), 2);

  // a fresh page load gets them back
  await ok((cb) => ava.GameFuseGameRound.downloadGameRounds(cb), 'downloadGameRounds');
  same(ava.me().getGameRounds().map((r) => r.getGameType()), ['Duel', 'Time Trial']);
  await ok((cb) => ava.GameFuseGameRound.downloadGameRounds(cb, { gameType: 'Trial' }), 'downloadGameRounds by type');
  assert.equal(ava.me().getGameRounds().length, 1);

  await ok((cb) => ava.me().getGameRounds()[0].destroy(cb), 'destroy');
  assert.equal(ava.me().getGameRounds().length, 0);
});

test('deleteUser removes the account', { skip }, async (t) => {
  const p = await newPlayer();
  const deleted = await called((cb) => p.me().deleteUser(cb));
  // Servers before the "users#destroy" route was allowed answer 500 here.
  if (deleted.hasError && /server error/i.test(String(deleted.message))) return t.skip('this server does not allow DELETE /users/:id yet');
  assert.equal(deleted.hasError, false, deleted.message);
  assert.equal(p.me().IsSignedIn(), false);
  const again = newSdk();
  await ok((cb) => again.GameFuse.setUpGame(game.id, game.token, cb), 'setUpGame');
  const result = await called((cb) => again.GameFuse.signIn(p.email, 'password1', cb));
  assert.equal(result.hasError, true);
});
