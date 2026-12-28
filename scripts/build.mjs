// Builds the one-file SDK from the V3 source files:
//   gameFuseFull.js, gameFuseFull.min.js (the CDN files in the README and docs)
//   V3/gameFuseFull.js, V3/gameFuseFull.min.js (the same files, kept for older links)
//
//   npm install && npm run build
//
// Every class is in the one file: sign in, user data, store, leaderboards, friends, chat, groups,
// game rounds, the error catcher, the multiplayer client and the P2P multiplayer client. Run this after every change in V3/.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// In load order. A part with start/end is wrapped in marker comments (test/build.test.mjs reads them).
export const PARTS = [
  { source: 'V3/gameFuse.js' },
  { source: 'V3/gameFuseUtilities.js' },
  { source: 'V3/gameFuseJsonHelper.js' },
  { source: 'V3/gameFuseUser.js' },
  { source: 'V3/gameFuseStoreItem.js' },
  { source: 'V3/gameFuseLeaderboardEntry.js' },
  { source: 'V3/gameFuseFriendRequest.js' },
  { source: 'V3/gameFuseChat.js' },
  { source: 'V3/gameFuseMessage.js' },
  { source: 'V3/gameFuseGroup.js' },
  { source: 'V3/gameFuseGroupInvite.js' },
  { source: 'V3/gameFuseGroupJoinRequest.js' },
  { source: 'V3/gameFuseGameRound.js' },
  { source: 'V3/gameFuseFiles.js' },
  {
    source: 'V3/gameFuseErrors.js',
    start: '/* ---- GameFuse Errors (V3/gameFuseErrors.js, added by `npm run build`) ---- */',
    end: '/* ---- end of GameFuse Errors ---- */',
  },
  {
    source: 'V3/gameFuseMultiplayer.js',
    start: '/* ---- GameFuse Multiplayer (V3/gameFuseMultiplayer.js, added by `npm run build`) ---- */',
    end: '/* ---- end of GameFuse Multiplayer ---- */',
  },
  {
    source: 'V3/gameFuseP2PMultiplayer.js',
    start: '/* ---- GameFuse P2P Multiplayer (V3/gameFuseP2PMultiplayer.js, added by `npm run build`) ---- */',
    end: '/* ---- end of GameFuse P2P Multiplayer ---- */',
  },
];

// For Node and bundlers: require('./gameFuseFull.js') gives every class. In a <script> tag they are globals.
const NAMES = ['GameFuse', 'GameFuseUser', 'GameFuseStoreItem', 'GameFuseLeaderboardEntry', 'GameFuseUtilities', 'GameFuseException',
  'GameFuseJsonHelper', 'GameFuseFriendRequest', 'GameFuseChat', 'GameFuseMessage', 'GameFuseGroup', 'GameFuseGroupInvite',
  'GameFuseGroupJoinRequest', 'GameFuseGameRound', 'GameFuseFiles', 'GameFuseFile', 'GameFuseErrors', 'GameFuseMultiplayer', 'GameFuseRoom', 'GameFuseMsgpack',
  'GameFuseP2PMultiplayer', 'GameFuseP2PSession'];
const FOOTER = `if (typeof module !== "undefined" && module.exports) { module.exports = { ${NAMES.join(', ')} }; }`;

const HEADER = '// GameFuse JavaScript SDK, one-file build. Made by `npm run build` from the files in V3/. Do not edit by hand.';

export async function build() {
  for (const part of PARTS) {
    part.code = readFileSync(path.join(root, part.source), 'utf8').replace(/^﻿/, '').trim();
    // A plain script: top-level names (GameFuse, GameFuseUser, GameFuseMultiplayer, ...) stay as they are.
    part.minified = (await transform(part.code, { minify: true, target: 'es2022', legalComments: 'none' })).code.trim();
  }
  const text = (minified) => `${HEADER}\n` + PARTS.map((part) => {
    const body = minified ? part.minified : part.code;
    const label = part.start ?? `/* ---- ${part.source} ---- */`;
    return `\n${label}\n${body}\n${part.end ?? ''}`.trimEnd();
  }).join('\n') + `\n\n${FOOTER}\n`;
  return { 'gameFuseFull.js': text(false), 'gameFuseFull.min.js': text(true) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = await build();
  for (const dir of ['', 'V3/']) {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(root, dir + name), text);
      console.log(`${dir}${name}: ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);
    }
  }
}
