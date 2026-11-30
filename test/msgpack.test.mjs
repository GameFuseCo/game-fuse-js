// Unit tests for the multiplayer client's msgpack encoder/decoder and its Colyseus 0.16 frames.
// Where game-fuse-rails/multiplayer is present, the bytes are also checked against the real
// msgpackr and @colyseus/schema the server uses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameFuseMsgpack, GameFuseMultiplayerProtocol } from '../V3/gameFuseMultiplayer.js';
import path from 'node:path';
import { MULTIPLAYER_DIR, multiplayerDirExists, multiplayerRequire } from './helpers.mjs';

const hex = (bytes) => Buffer.from(bytes).toString('hex');
const fromHex = (text) => new Uint8Array(Buffer.from(text.replace(/\s+/g, ''), 'hex'));
const roundTrip = (value) => GameFuseMsgpack.decode(GameFuseMsgpack.encode(value));

const serverLibs = multiplayerDirExists();
const skipWithoutServer = serverLibs ? false : 'game-fuse-rails/multiplayer is not available';

test('msgpack: nil, booleans and undefined', () => {
  assert.equal(hex(GameFuseMsgpack.encode(null)), 'c0');
  assert.equal(hex(GameFuseMsgpack.encode(false)), 'c2');
  assert.equal(hex(GameFuseMsgpack.encode(true)), 'c3');
  assert.equal(hex(GameFuseMsgpack.encode(undefined)), 'd40000'); // msgpackr's undefined
  assert.equal(GameFuseMsgpack.decode(fromHex('c0')), null);
  assert.equal(GameFuseMsgpack.decode(fromHex('c2')), false);
  assert.equal(GameFuseMsgpack.decode(fromHex('c3')), true);
  assert.equal(GameFuseMsgpack.decode(fromHex('d40000')), undefined);
});

test('msgpack: integers use the smallest width that fits', () => {
  const cases = [
    [0, '00'], [127, '7f'], [128, 'cc80'], [255, 'ccff'], [256, 'cd0100'], [65535, 'cdffff'],
    [65536, 'ce00010000'], [4294967295, 'ceffffffff'],
    [-1, 'ff'], [-32, 'e0'], [-33, 'd0df'], [-128, 'd080'], [-129, 'd1ff7f'], [-32768, 'd18000'],
    [-32769, 'd2ffff7fff'], [-2147483648, 'd280000000'],
    // beyond 32 bits: float64, as msgpackr does (it would read a uint64 back as a BigInt)
    [4294967296, 'cb41f0000000000000'], [-2147483649, 'cbc1e0000000200000'], [Number.MAX_SAFE_INTEGER, 'cb433fffffffffffff'],
  ];
  for (const [value, expected] of cases) {
    assert.equal(hex(GameFuseMsgpack.encode(value)), expected, `encode ${value}`);
    assert.equal(GameFuseMsgpack.decode(fromHex(expected)), value, `decode ${expected}`);
  }
});

test('msgpack: decodes every integer width other encoders may pick', () => {
  assert.equal(GameFuseMsgpack.decode(fromHex('cc05')), 5);
  assert.equal(GameFuseMsgpack.decode(fromHex('cd0005')), 5);
  assert.equal(GameFuseMsgpack.decode(fromHex('ce00000005')), 5);
  assert.equal(GameFuseMsgpack.decode(fromHex('cf0000000000000005')), 5);
  assert.equal(GameFuseMsgpack.decode(fromHex('cf001fffffffffffff')), Number.MAX_SAFE_INTEGER);
  assert.equal(GameFuseMsgpack.decode(fromHex('d0fb')), -5);
  assert.equal(GameFuseMsgpack.decode(fromHex('d1fffb')), -5);
  assert.equal(GameFuseMsgpack.decode(fromHex('d2fffffffb')), -5);
  assert.equal(GameFuseMsgpack.decode(fromHex('d3fffffffffffffffb')), -5);
  // too big for a JS number: a BigInt
  assert.equal(GameFuseMsgpack.decode(fromHex('cfffffffffffffffff')), 0xffffffffffffffffn);
  assert.equal(GameFuseMsgpack.decode(fromHex('d38000000000000000')), -0x8000000000000000n);
  assert.equal(hex(GameFuseMsgpack.encode(5n)), 'cf0000000000000005');
  assert.equal(hex(GameFuseMsgpack.encode(-5n)), 'd3fffffffffffffffb');
});

test('msgpack: floats', () => {
  assert.equal(hex(GameFuseMsgpack.encode(1.5)), 'cb3ff8000000000000');
  assert.equal(GameFuseMsgpack.decode(fromHex('cb3ff8000000000000')), 1.5);
  assert.equal(GameFuseMsgpack.decode(fromHex('ca3fc00000')), 1.5); // float32
  assert.equal(roundTrip(-0.1), -0.1);
  assert.equal(roundTrip(1e300), 1e300);
  assert.equal(roundTrip(2 ** 60), 2 ** 60); // not a safe integer: sent as float64
  assert.ok(Number.isNaN(roundTrip(NaN)));
  assert.equal(roundTrip(Infinity), Infinity);
});

test('msgpack: strings of every length class, including UTF-8', () => {
  assert.equal(hex(GameFuseMsgpack.encode('')), 'a0');
  assert.equal(hex(GameFuseMsgpack.encode('hi')), 'a26869');
  assert.equal(hex(GameFuseMsgpack.encode('é')), 'a2c3a9');
  for (const length of [31, 32, 255, 256, 65535, 65536]) {
    const text = 'x'.repeat(length);
    const encoded = GameFuseMsgpack.encode(text);
    const expectedPrefix = length < 32 ? 0xa0 | length : length < 256 ? 0xd9 : length < 65536 ? 0xda : 0xdb;
    assert.equal(encoded[0], expectedPrefix, `prefix for ${length}`);
    assert.equal(GameFuseMsgpack.decode(encoded), text);
  }
  const emoji = 'game 🎮 über 日本';
  assert.equal(roundTrip(emoji), emoji);
});

test('msgpack: binary', () => {
  const bytes = new Uint8Array([0, 1, 2, 255]);
  assert.equal(hex(GameFuseMsgpack.encode(bytes)), 'c40400 0102ff'.replace(' ', ''));
  assert.deepEqual(roundTrip(bytes), bytes);
  const big = new Uint8Array(70000).fill(7);
  assert.equal(GameFuseMsgpack.encode(big)[0], 0xc6);
  assert.deepEqual(roundTrip(big), big);
  assert.deepEqual(roundTrip(new Uint8Array(300).buffer), new Uint8Array(300));
});

test('msgpack: arrays and maps of every length class', () => {
  assert.equal(hex(GameFuseMsgpack.encode([])), '90');
  assert.equal(hex(GameFuseMsgpack.encode([1, 2])), '920102');
  assert.equal(hex(GameFuseMsgpack.encode({})), '80');
  assert.equal(hex(GameFuseMsgpack.encode({ a: 1 })), '81a16101');
  for (const length of [15, 16, 65535, 65536]) {
    const array = Array.from({ length }, (_, i) => i % 100);
    const encoded = GameFuseMsgpack.encode(array);
    assert.equal(encoded[0], length < 16 ? 0x90 | length : length < 65536 ? 0xdc : 0xdd);
    assert.deepEqual(GameFuseMsgpack.decode(encoded), array);

    const object = Object.fromEntries(Array.from({ length: Math.min(length, 70000) }, (_, i) => [`k${i}`, i]));
    const encodedMap = GameFuseMsgpack.encode(object);
    assert.equal(encodedMap[0], length < 16 ? 0x80 | length : length < 65536 ? 0xde : 0xdf);
    assert.deepEqual(GameFuseMsgpack.decode(encodedMap), object);
  }
  // Map instances encode as maps; non-string keys come back as strings (like msgpackr)
  assert.deepEqual(roundTrip(new Map([[1, 'a'], ['b', 2]])), { 1: 'a', b: 2 });
  // functions are skipped like JSON.stringify does
  assert.deepEqual(roundTrip({ a: 1, f() {} }), { a: 1 });
});

test('msgpack: nested JSON-like values round-trip', () => {
  const value = {
    name: 'Ada', seat: 0, score: -12.75, alive: true, nothing: null,
    position: { x: 1.25, y: -3, z: 1e-9 },
    path: [[0, 0], [1, 2], [300, -70000]],
    tags: ['a', 'b', ''],
    deep: { a: { b: { c: { d: [1, { e: 'f' }] } } } },
    big: 2 ** 40,
  };
  assert.deepEqual(roundTrip(value), value);
});

test('msgpack: dates use the timestamp extension', () => {
  const date = new Date('2026-11-30T12:34:56.789Z');
  assert.equal(roundTrip(date).getTime(), date.getTime());
  assert.equal(GameFuseMsgpack.decode(fromHex('d6ff00000001')).getTime(), 1000); // timestamp 32
  const before1970 = new Date(-1500);
  assert.equal(roundTrip(before1970).getTime(), -1500);
});

test('msgpack: truncated or invalid data throws', () => {
  assert.throws(() => GameFuseMsgpack.decode(fromHex('cd01')), RangeError);
  assert.throws(() => GameFuseMsgpack.decode(fromHex('a5616263')), RangeError);
  assert.throws(() => GameFuseMsgpack.decode(fromHex('92 01')), RangeError);
  assert.throws(() => GameFuseMsgpack.decode(fromHex('c1')), RangeError);
  assert.throws(() => GameFuseMsgpack.decode(new Uint8Array(0)), RangeError);
});

test('msgpack: decodes at an offset', () => {
  assert.deepEqual(GameFuseMsgpack.decode(fromHex('ffff 92 01 a1 61'), 2), [1, 'a']);
});

// ---- frames ---------------------------------------------------------------------------

test('frames: ROOM_DATA from the client is [13, type, msgpack payload]', () => {
  assert.equal(hex(GameFuseMultiplayerProtocol.encodeRoomData('m', ['move', { x: 1 }])), '0da16d92a46d6f766581a17801');
  // no payload: nothing after the type
  assert.equal(hex(GameFuseMultiplayerProtocol.encodeRoomData('ping')), '0da470696e67');
  // numeric types
  assert.equal(hex(GameFuseMultiplayerProtocol.encodeRoomData(5, null)), '0d05c0');
  // a long type uses str8, a longer one str16 with a little-endian length (as @colyseus/schema does)
  assert.equal(hex(GameFuseMultiplayerProtocol.encodeRoomData('t'.repeat(40)).subarray(0, 3)), '0dd928');
  assert.equal(hex(GameFuseMultiplayerProtocol.encodeRoomData('t'.repeat(300)).subarray(0, 4)), '0dda2c01');
});

test('frames: decodes JOIN_ROOM, ERROR, ROOM_DATA, ROOM_DATA_BYTES, LEAVE_ROOM and state frames', () => {
  const join = new Uint8Array([10, 3, ...Buffer.from('abc'), 4, ...Buffer.from('none')]);
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(join), { code: 10, reconnectionToken: 'abc', serializerId: 'none' });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(join.buffer), { code: 10, reconnectionToken: 'abc', serializerId: 'none' });

  // ERROR: code 4212 as schema uint16 (little-endian), then the message
  const error = fromHex('0b cd 7410 a4 676f6e65');
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(error), { code: 11, errorCode: 4212, message: 'gone' });

  const data = GameFuseMultiplayerProtocol.decodeFrame(fromHex('0d a568656c6c6f 81 a2 6964 07'));
  assert.deepEqual(data, { code: 13, type: 'hello', message: { id: 7 } });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(fromHex('0d a3 627965')), { code: 13, type: 'bye', message: undefined });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(fromHex('0d 05 c3')), { code: 13, type: 5, message: true });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(fromHex('11 a1 62 010203')), { code: 17, type: 'b', bytes: new Uint8Array([1, 2, 3]) });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(fromHex('0c')), { code: 12 });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(fromHex('0e 0102')), { code: 14 });
});

// ---- against the server's own libraries -------------------------------------------------

test('msgpack interop: msgpackr reads what we write and we read what msgpackr writes', { skip: skipWithoutServer }, () => {
  const { Packr, unpack } = multiplayerRequire('@colyseus/msgpackr');
  const packr = new Packr({ useRecords: false }); // as the server does
  const values = [
    null, true, false, 0, 1, -1, 127, 128, 255, 256, 65535, 65536, 2 ** 32, 2 ** 40, -33, -129, -32769, -(2 ** 31) - 1,
    1.5, -0.25, 3.141592653589793, 'hi', 'é🎮', 'x'.repeat(300), [], [1, [2, [3]]], {}, { a: 1, b: [true, null, 'c'], c: { d: -1.5 } },
    Array.from({ length: 20 }, (_, i) => i), Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i])),
  ];
  for (const value of values) {
    assert.deepEqual(unpack(Buffer.from(GameFuseMsgpack.encode(value))), value, `msgpackr reads ${JSON.stringify(value)}`);
    assert.deepEqual(GameFuseMsgpack.decode(packr.pack(value)), value, `we read msgpackr's ${JSON.stringify(value)}`);
  }
  assert.equal(unpack(Buffer.from(GameFuseMsgpack.encode(undefined))), undefined);
  assert.equal(GameFuseMsgpack.decode(packr.pack(undefined)), undefined);
  assert.deepEqual(GameFuseMsgpack.decode(packr.pack({ a: undefined })), { a: undefined });
  assert.deepEqual(new Uint8Array(unpack(Buffer.from(GameFuseMsgpack.encode(new Uint8Array([1, 2]))))), new Uint8Array([1, 2]));
});

test('frames interop: same bytes as colyseus.js for ROOM_DATA, and the schema decoder reads them', { skip: skipWithoutServer }, () => {
  const { Packr, unpack } = multiplayerRequire('@colyseus/msgpackr');
  const { encode, decode } = multiplayerRequire('@colyseus/schema');
  // What colyseus.js Room.send does (its Packr also turns on msgpackr "records" for objects, which
  // only msgpackr understands; the payload values are the same, so compare without records).
  const colyseusSend = (type, message) => {
    const packr = new Packr({ useRecords: false });
    packr.encode(undefined);
    const it = { offset: 1 };
    packr.buffer[0] = 13;
    if (typeof type === 'string') encode.string(packr.buffer, type, it);
    else encode.number(packr.buffer, type, it);
    packr.position = 0;
    return message !== undefined ? packr.pack(message, 2048 + it.offset) : packr.buffer.subarray(0, it.offset);
  };
  for (const [type, message] of [['m', ['move', { x: 1, y: -2.5 }]], ['m', ['s', 'x'.repeat(100)]], ['ping', undefined], ['t'.repeat(40), 1], [7, 'n'], [300, null], ['m', [1, 2, 3]]]) {
    const ours = GameFuseMultiplayerProtocol.encodeRoomData(type, message);
    const theirs = colyseusSend(type, message);
    // the same header (code and type) ...
    const it = { offset: 1 };
    if (typeof type === 'string') decode.string(theirs, it); else decode.number(theirs, it);
    assert.equal(hex(ours.subarray(0, it.offset)), hex(theirs.subarray(0, it.offset)), `header for type ${type}`);
    // ... and a payload msgpackr reads as the same value (msgpackr may pick wider map headers, so not always the same bytes)
    if (message === undefined) assert.equal(ours.length, it.offset);
    else assert.deepEqual(unpack(Buffer.from(ours.subarray(it.offset))), unpack(Buffer.from(theirs.subarray(it.offset))), `payload for type ${type}`);
  }
  // A long type with a str16 header: the server's decoder reads it back
  const bytes = GameFuseMultiplayerProtocol.encodeRoomData('t'.repeat(300), 1);
  const it = { offset: 1 };
  assert.ok(decode.stringCheck(bytes, it));
  assert.equal(decode.string(bytes, it), 't'.repeat(300));
});

test('frames interop: decodes what the Colyseus server sends', { skip: skipWithoutServer }, async () => {
  const { getMessageBytes } = multiplayerRequire(path.join(MULTIPLAYER_DIR, 'node_modules/@colyseus/core/build/Protocol.js'));
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(getMessageBytes[10]('tok-123', 'none')), { code: 10, reconnectionToken: 'tok-123', serializerId: 'none' });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(getMessageBytes[11](4212, 'room gone')), { code: 11, errorCode: 4212, message: 'room gone' });
  const payload = { me: { id: '12', name: 'Guest-1', seat: 0 }, code: 'ABC123', reconnectSeconds: 3 };
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(getMessageBytes.raw(13, 'hello', payload)), { code: 13, type: 'hello', message: payload });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(getMessageBytes.raw(13, 'm', ['you', { id: '12', seat: 1, options: { clientVersion: '1' } }])),
    { code: 13, type: 'm', message: ['you', { id: '12', seat: 1, options: { clientVersion: '1' } }] });
  // a long type: str16 with a little-endian length, built with the server's schema encoder and msgpackr
  const { encode } = multiplayerRequire('@colyseus/schema');
  const { Packr } = multiplayerRequire('@colyseus/msgpackr');
  const header = Buffer.alloc(400);
  const it = { offset: 1 };
  header[0] = 13;
  encode.string(header, 'x'.repeat(300), it);
  const frame = Buffer.concat([header.subarray(0, it.offset), new Packr({ useRecords: false }).pack([1.5])]);
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(frame), { code: 13, type: 'x'.repeat(300), message: [1.5] });
  assert.deepEqual(GameFuseMultiplayerProtocol.decodeFrame(getMessageBytes.raw(13, 42, undefined)), { code: 13, type: 42, message: undefined });
});
