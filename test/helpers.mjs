// Shared by the tests: starts the GameFuse multiplayer test stack (a fake GameFuse API plus the
// real multiplayer host, from game-fuse-rails) and has small helpers for players and waiting.
//
// The stack lives in game-fuse-rails/multiplayer. Point GAMEFUSE_MULTIPLAYER_DIR at it if it is
// not next to this repo (the default is ../game-fuse-rails/multiplayer).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameFuseMultiplayer } from '../V3/gameFuseMultiplayer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MULTIPLAYER_DIR = path.resolve(repoRoot, process.env.GAMEFUSE_MULTIPLAYER_DIR ?? '../game-fuse-rails/multiplayer');
// The stack's ports. Set GF_TEST_RAILS_PORT / GF_TEST_HOST_PORT when something else is using them.
export const RAILS_PORT = Number(process.env.GF_TEST_RAILS_PORT) || 3191;
export const HOST_PORT = Number(process.env.GF_TEST_HOST_PORT) || 2691;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// require() for packages in the multiplayer folder's node_modules (msgpackr, @colyseus/schema, ...).
export function multiplayerRequire(name) {
  return createRequire(path.join(MULTIPLAYER_DIR, 'package.json'))(name);
}

export function multiplayerDirExists() {
  return existsSync(path.join(MULTIPLAYER_DIR, 'scripts', 'test-stack.mjs'));
}

// Starts the stack. Resolves with { apiUrl, hostUrl, gameId, gameToken, p2pGameId, p2pGameToken,
// relayGameId, relayGameToken, close() }: game 1 runs the SDK test room code, the p2p game is set up
// for P2P Multiplayer (direct) and the relay game for its relay setup.
// p2pFast: shorter P2P host-change times, so tests of a host that vanishes do not wait.
export async function startStack({ p2pFast = false } = {}) {
  const script = path.join(MULTIPLAYER_DIR, 'scripts', 'test-stack.mjs');
  if (!existsSync(script)) {
    throw new Error(`The multiplayer test stack is not at ${script}. Set GAMEFUSE_MULTIPLAYER_DIR to game-fuse-rails/multiplayer.`);
  }
  const child = spawn(process.execPath, [script, '--rails-port', String(RAILS_PORT), '--host-port', String(HOST_PORT), '--exit-with-stdin', ...(p2pFast ? ['--p2p-fast'] : [])], {
    cwd: MULTIPLAYER_DIR,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const info = await new Promise((resolve, reject) => {
    let stdout = '';
    const timer = setTimeout(() => reject(new Error(`The test stack did not start within 20 s.\n${stderr}`)), 20_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      for (const line of stdout.split('\n')) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed.ready) {
            clearTimeout(timer);
            resolve(parsed);
            return;
          }
        } catch { /* not the whole line yet */ }
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The test stack exited (${code}) before it was ready.\n${stderr}`));
    });
  });
  child.stdout.resume();

  return {
    ...info,
    async close() {
      child.stdin.end();
      const killer = setTimeout(() => child.kill('SIGKILL'), 3000);
      child.kill('SIGTERM');
      await exited;
      clearTimeout(killer);
    },
  };
}

// A client for the stack's game. Each one has its own (in-memory) storage, so its own guest.
export function newClient(stack, options = {}) {
  return new GameFuseMultiplayer({ apiUrl: stack.apiUrl, gameId: stack.gameId, gameToken: stack.gameToken, ...options });
}

// A new guest player, signed in and ready to join.
export async function newPlayer(stack, options = {}) {
  const mp = newClient(stack, options);
  await mp.signInAsGuest();
  return mp;
}

// Two new guests matched into one room through the queue. Returns [roomA, roomB].
export async function matchedPair(stack, queue = '1v1') {
  const [a, b] = await Promise.all([newPlayer(stack), newPlayer(stack)]);
  return Promise.all([a.joinQueue(queue, { clientVersion: '1' }), b.joinQueue(queue, { clientVersion: '1' })]);
}

// Collects a room's messages so a test can wait for one.
export function inbox(room) {
  const messages = []; // [{ type, data }]
  const waiters = [];
  room.on('message', (type, data) => {
    messages.push({ type, data });
    for (const waiter of [...waiters]) waiter();
  });
  return {
    messages,
    ofType: (type) => messages.filter((m) => m.type === type).map((m) => m.data),
    // Resolves with the data of the nth message of that type (the first, by default).
    next(type, nth = 1, timeoutMs = 5000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const found = messages.filter((m) => m.type === type);
          if (found.length < nth) return;
          clearTimeout(timer);
          waiters.splice(waiters.indexOf(check), 1);
          resolve(found[nth - 1].data);
        };
        const timer = setTimeout(() => {
          waiters.splice(waiters.indexOf(check), 1);
          reject(new Error(`No "${type}" message (number ${nth}) arrived within ${timeoutMs} ms. Got: ${JSON.stringify(messages)}`));
        }, timeoutMs);
        waiters.push(check);
        check();
      });
    },
  };
}

// Resolves with the arguments of the next `event` the room emits.
export function nextEvent(room, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => reject(new Error(`No "${event}" event within ${timeoutMs} ms.`)), timeoutMs);
    const off = room.on(event, (...args) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      queueMicrotask(() => off()); // the listener can be called before on() returns (a replayed event)
      resolve(args);
    });
  });
}

// Polls until check() returns something truthy.
export async function until(check, what, timeoutMs = 5000) {
  const giveUpAt = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > giveUpAt) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(25);
  }
}

// Leaves rooms that are still open, so the next test starts clean.
export async function leaveAll(...rooms) {
  const open = rooms.filter((room) => room && !room.closed);
  const closed = open.map((room) => nextEvent(room, 'closed', 8000).catch(() => {}));
  for (const room of open) room.leave();
  await Promise.all(closed);
}
