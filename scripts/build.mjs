// Puts the error catcher (V3/gameFuseErrors.js) and the multiplayer client (V3/gameFuseMultiplayer.js)
// into the one-file builds:
//   gameFuseFull.js, gameFuseFull.min.js (the CDN files in the README) and V3/gameFuseFull.js, V3/gameFuseFull.min.js.
//
//   npm install && npm run build
//
// The rest of each file is left as it is. These parts sit between marker comments at the end, and
// running this again replaces them, so it is safe to run after every change.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PARTS = [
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
];

for (const part of PARTS) {
  part.code = readFileSync(path.join(root, part.source), 'utf8').replace(/^﻿/, '');
  // A plain script: top-level names (GameFuseErrors, GameFuseMultiplayer, ...) stay as they are.
  part.minified = (await transform(part.code, { minify: true, target: 'es2022', legalComments: 'none' })).code.trim();
}

function withParts(file, minified) {
  const full = path.join(root, file);
  let text = readFileSync(full, 'utf8');
  const starts = PARTS.map((part) => text.indexOf(part.start)).filter((at) => at !== -1);
  if (starts.length) text = text.slice(0, Math.min(...starts));
  text = text.replace(/\s+$/, '');
  for (const part of PARTS) {
    text += `\n\n${part.start}\n${(minified ? part.minified : part.code).trim()}\n${part.end}`;
  }
  text += '\n';
  writeFileSync(full, text);
  console.log(`${file}: ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);
}

for (const dir of ['', 'V3/']) {
  withParts(`${dir}gameFuseFull.js`, false);
  withParts(`${dir}gameFuseFull.min.js`, true);
}
