// Puts the multiplayer client (V3/gameFuseMultiplayer.js) into the one-file builds:
//   gameFuseFull.js, gameFuseFull.min.js (the CDN files in the README) and V3/gameFuseFull.js, V3/gameFuseFull.min.js.
//
//   npm install && npm run build
//
// The rest of each file is left as it is. The multiplayer part sits between two marker comments
// at the end, and running this again replaces it, so it is safe to run after every change.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'V3/gameFuseMultiplayer.js';
const START = '/* ---- GameFuse Multiplayer (V3/gameFuseMultiplayer.js, added by `npm run build`) ---- */';
const END = '/* ---- end of GameFuse Multiplayer ---- */';

const source = readFileSync(path.join(root, SOURCE), 'utf8').replace(/^﻿/, '');
// A plain script: top-level names (GameFuseMultiplayer, GameFuseRoom, ...) stay as they are.
const minified = (await transform(source, { minify: true, target: 'es2022', legalComments: 'none' })).code.trim();

function withMultiplayer(file, code) {
  const full = path.join(root, file);
  let text = readFileSync(full, 'utf8');
  const at = text.indexOf(START);
  if (at !== -1) text = text.slice(0, at);
  text = `${text.replace(/\s+$/, '')}\n\n${START}\n${code.trim()}\n${END}\n`;
  writeFileSync(full, text);
  console.log(`${file}: ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);
}

for (const dir of ['', 'V3/']) {
  withMultiplayer(`${dir}gameFuseFull.js`, source);
  withMultiplayer(`${dir}gameFuseFull.min.js`, minified);
}
