// V3
// GameFuse Multiplayer: realtime rooms for your game, on GameFuse's multiplayer servers.
//
//   <script src="gameFuseMultiplayer.js"></script>          (also included in gameFuseFull.js / .min.js)
//
//   const mp = new GameFuseMultiplayer({ gameId, gameToken });   // or new GameFuseMultiplayer() after GameFuse.setUpGame
//   await mp.signInAsGuest();                     // or mp.useToken() to play as the signed-in GameFuseUser
//   const room = (await mp.resume())              // back into a room after a page reload, if there was one
//             ?? (await mp.joinQueue('1v1', { clientVersion: '1' }));
//   room.on('message', (type, data) => { ... });
//   room.send('move', { x: 1 });
//
// Same API and events as the GameFuse multiplayer browser client (gamefuse-multiplayer.js), but with
// no dependencies: it speaks the Colyseus 0.16 protocol itself, over the standard WebSocket and fetch,
// with its own small msgpack encoder/decoder. It runs in browsers and in Node 22+.
// In Node: const { GameFuseMultiplayer } = require('./V3/gameFuseMultiplayer.js') (or import it).
// Pass `fetch`, `WebSocket`, `localStorage` and `sessionStorage` to the constructor to replace the built-in ones.

// ---- msgpack -------------------------------------------------------------------------
// Enough of msgpack (https://msgpack.org) for JSON-like values, written to match what the
// server's msgpackr reads and writes: nil, booleans, integers of every width, float32/64,
// strings, binary, arrays, maps, undefined (msgpackr's fixext 0) and dates (timestamp ext -1).

class GameFuseMsgpack {
    static encode(value) {
        const writer = new GameFuseMsgpackWriter();
        writer.write(value);
        return writer.result();
    }

    // Decodes the one value that starts at `start`. Throws if the bytes are not valid msgpack.
    static decode(bytes, start = 0) {
        const it = { offset: start };
        const value = GameFuseMsgpack.read(GameFuseMsgpack.view(bytes), it);
        return value;
    }

    // Reads one value at it.offset and moves it.offset past it.
    static read(bytes, it) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return GameFuseMsgpack.readValue(bytes, view, it);
    }

    static view(bytes) {
        if (bytes instanceof Uint8Array) return bytes;
        if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
        if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        throw new TypeError("GameFuseMsgpack.decode needs a Uint8Array or an ArrayBuffer.");
    }

    static readValue(bytes, view, it) {
        const need = (count) => {
            if (it.offset + count > bytes.length) throw new RangeError("GameFuseMsgpack: the data ended in the middle of a value.");
        };
        need(1);
        const prefix = bytes[it.offset++];

        if (prefix < 0x80) return prefix;                                                   // positive fixint
        if (prefix >= 0xe0) return prefix - 0x100;                                          // negative fixint
        if (prefix >= 0xa0 && prefix <= 0xbf) return GameFuseMsgpack.readString(bytes, it, prefix & 0x1f);
        if (prefix >= 0x90 && prefix <= 0x9f) return GameFuseMsgpack.readArray(bytes, view, it, prefix & 0x0f);
        if (prefix >= 0x80 && prefix <= 0x8f) return GameFuseMsgpack.readMap(bytes, view, it, prefix & 0x0f);

        let at;
        switch (prefix) {
            case 0xc0: return null;
            case 0xc2: return false;
            case 0xc3: return true;
            case 0xc4: need(1); return GameFuseMsgpack.readBinary(bytes, it, bytes[it.offset++]);
            case 0xc5: need(2); at = it.offset; it.offset += 2; return GameFuseMsgpack.readBinary(bytes, it, view.getUint16(at));
            case 0xc6: need(4); at = it.offset; it.offset += 4; return GameFuseMsgpack.readBinary(bytes, it, view.getUint32(at));
            case 0xc7: need(2); at = it.offset; it.offset += 2; return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(at + 1), bytes[at]);
            case 0xc8: need(3); at = it.offset; it.offset += 3; return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(at + 2), view.getUint16(at));
            case 0xc9: need(5); at = it.offset; it.offset += 5; return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(at + 4), view.getUint32(at));
            case 0xca: need(4); at = it.offset; it.offset += 4; return view.getFloat32(at);
            case 0xcb: need(8); at = it.offset; it.offset += 8; return view.getFloat64(at);
            case 0xcc: need(1); return bytes[it.offset++];
            case 0xcd: need(2); at = it.offset; it.offset += 2; return view.getUint16(at);
            case 0xce: need(4); at = it.offset; it.offset += 4; return view.getUint32(at);
            case 0xcf: need(8); at = it.offset; it.offset += 8; return GameFuseMsgpack.safeNumber(view.getBigUint64(at));
            case 0xd0: need(1); at = it.offset; it.offset += 1; return view.getInt8(at);
            case 0xd1: need(2); at = it.offset; it.offset += 2; return view.getInt16(at);
            case 0xd2: need(4); at = it.offset; it.offset += 4; return view.getInt32(at);
            case 0xd3: need(8); at = it.offset; it.offset += 8; return GameFuseMsgpack.safeNumber(view.getBigInt64(at));
            case 0xd4: need(1); return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(it.offset++), 1);
            case 0xd5: need(1); return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(it.offset++), 2);
            case 0xd6: need(1); return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(it.offset++), 4);
            case 0xd7: need(1); return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(it.offset++), 8);
            case 0xd8: need(1); return GameFuseMsgpack.readExt(bytes, view, it, view.getInt8(it.offset++), 16);
            case 0xd9: need(1); return GameFuseMsgpack.readString(bytes, it, bytes[it.offset++]);
            case 0xda: need(2); at = it.offset; it.offset += 2; return GameFuseMsgpack.readString(bytes, it, view.getUint16(at));
            case 0xdb: need(4); at = it.offset; it.offset += 4; return GameFuseMsgpack.readString(bytes, it, view.getUint32(at));
            case 0xdc: need(2); at = it.offset; it.offset += 2; return GameFuseMsgpack.readArray(bytes, view, it, view.getUint16(at));
            case 0xdd: need(4); at = it.offset; it.offset += 4; return GameFuseMsgpack.readArray(bytes, view, it, view.getUint32(at));
            case 0xde: need(2); at = it.offset; it.offset += 2; return GameFuseMsgpack.readMap(bytes, view, it, view.getUint16(at));
            case 0xdf: need(4); at = it.offset; it.offset += 4; return GameFuseMsgpack.readMap(bytes, view, it, view.getUint32(at));
            default: throw new RangeError(`GameFuseMsgpack: 0x${prefix.toString(16)} does not start a msgpack value.`);
        }
    }

    // 64-bit integers come back as numbers when they fit exactly, else as BigInt.
    static safeNumber(big) {
        return big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(big) : big;
    }

    static readString(bytes, it, length) {
        if (it.offset + length > bytes.length) throw new RangeError("GameFuseMsgpack: a string runs past the end of the data.");
        const text = GameFuseMsgpack.utf8Decode(bytes.subarray(it.offset, it.offset + length));
        it.offset += length;
        return text;
    }

    static readBinary(bytes, it, length) {
        if (it.offset + length > bytes.length) throw new RangeError("GameFuseMsgpack: binary data runs past the end of the data.");
        const copy = bytes.slice(it.offset, it.offset + length);
        it.offset += length;
        return copy;
    }

    static readArray(bytes, view, it, length) {
        const array = new Array(length);
        for (let i = 0; i < length; i++) array[i] = GameFuseMsgpack.readValue(bytes, view, it);
        return array;
    }

    // Maps become plain objects (keys turned into strings), as msgpackr does by default.
    static readMap(bytes, view, it, length) {
        const object = {};
        for (let i = 0; i < length; i++) {
            const key = String(GameFuseMsgpack.readValue(bytes, view, it));
            const value = GameFuseMsgpack.readValue(bytes, view, it);
            if (key === "__proto__") Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
            else object[key] = value;
        }
        return object;
    }

    static readExt(bytes, view, it, type, length) {
        if (it.offset + length > bytes.length) throw new RangeError("GameFuseMsgpack: an extension runs past the end of the data.");
        const at = it.offset;
        it.offset += length;
        if (type === 0 && length === 1) return undefined; // how msgpackr writes undefined
        if (type === -1) {                              // timestamp
            if (length === 4) return new Date(view.getUint32(at) * 1000);
            if (length === 8) {
                const high = view.getUint32(at);
                const low = view.getUint32(at + 4);
                const nanoseconds = high >>> 2;
                const seconds = (high & 0x3) * 0x100000000 + low;
                return new Date(seconds * 1000 + nanoseconds / 1e6);
            }
            if (length === 12) return new Date(Number(view.getBigInt64(at + 4)) * 1000 + view.getUint32(at) / 1e6);
        }
        return { type, data: bytes.slice(at, at + length) };
    }

    static utf8Encode(text) {
        return GameFuseMsgpack.textEncoder.encode(text);
    }

    static utf8Decode(bytes) {
        return GameFuseMsgpack.textDecoder.decode(bytes);
    }

    static get textEncoder() {
        if (!this._textEncoder) this._textEncoder = new TextEncoder();
        return this._textEncoder;
    }

    static get textDecoder() {
        if (!this._textDecoder) this._textDecoder = new TextDecoder();
        return this._textDecoder;
    }
}

// A growable byte buffer that writes msgpack values.
class GameFuseMsgpackWriter {
    constructor(initialSize = 256) {
        this.bytes = new Uint8Array(initialSize);
        this.view = new DataView(this.bytes.buffer);
        this.offset = 0;
    }

    result() {
        return this.bytes.slice(0, this.offset);
    }

    ensure(count) {
        if (this.offset + count <= this.bytes.length) return;
        let size = this.bytes.length * 2;
        while (size < this.offset + count) size *= 2;
        const bigger = new Uint8Array(size);
        bigger.set(this.bytes.subarray(0, this.offset));
        this.bytes = bigger;
        this.view = new DataView(bigger.buffer);
    }

    byte(value) {
        this.ensure(1);
        this.bytes[this.offset++] = value;
    }

    raw(bytes) {
        this.ensure(bytes.length);
        this.bytes.set(bytes, this.offset);
        this.offset += bytes.length;
    }

    // prefix byte, then `size` bytes of `value` written big-endian with DataView method `set`
    put(prefix, set, size, value) {
        this.ensure(1 + size);
        this.bytes[this.offset++] = prefix;
        this.view[set](this.offset, value);
        this.offset += size;
    }

    write(value) {
        if (value === null) return this.byte(0xc0);
        switch (typeof value) {
            case "undefined": this.ensure(3); this.byte(0xd4); this.byte(0x00); return this.byte(0x00);
            case "boolean": return this.byte(value ? 0xc3 : 0xc2);
            case "number": return this.number(value);
            case "bigint": return this.bigint(value);
            case "string": return this.string(value);
            case "function":
            case "symbol": return this.byte(0xc0);
            default: return this.object(value);
        }
    }

    // Integers that fit in 32 bits use the smallest integer form; everything else is a float64.
    // (msgpackr does the same, and reads 64-bit integers back as BigInt, which room code does not want.)
    number(value) {
        if (!Number.isInteger(value) || value >= 0x100000000 || value < -0x80000000) return this.put(0xcb, "setFloat64", 8, value);
        if (value >= 0) {
            if (value < 0x80) return this.byte(value);
            if (value < 0x100) return this.put(0xcc, "setUint8", 1, value);
            if (value < 0x10000) return this.put(0xcd, "setUint16", 2, value);
            return this.put(0xce, "setUint32", 4, value);
        }
        if (value >= -32) return this.byte(0x100 + value);
        if (value >= -0x80) return this.put(0xd0, "setInt8", 1, value);
        if (value >= -0x8000) return this.put(0xd1, "setInt16", 2, value);
        return this.put(0xd2, "setInt32", 4, value);
    }

    bigint(value) {
        if (value >= 0n) {
            if (value > 0xffffffffffffffffn) throw new RangeError("GameFuseMsgpack: a BigInt over 64 bits cannot be sent.");
            return this.put(0xcf, "setBigUint64", 8, value);
        }
        if (value < -0x8000000000000000n) throw new RangeError("GameFuseMsgpack: a BigInt over 64 bits cannot be sent.");
        return this.put(0xd3, "setBigInt64", 8, value);
    }

    string(value) {
        const encoded = GameFuseMsgpack.utf8Encode(value);
        const length = encoded.length;
        if (length < 0x20) this.byte(0xa0 | length);
        else if (length < 0x100) this.put(0xd9, "setUint8", 1, length);
        else if (length < 0x10000) this.put(0xda, "setUint16", 2, length);
        else this.put(0xdb, "setUint32", 4, length);
        this.raw(encoded);
    }

    binary(bytes) {
        const length = bytes.length;
        if (length < 0x100) this.put(0xc4, "setUint8", 1, length);
        else if (length < 0x10000) this.put(0xc5, "setUint16", 2, length);
        else this.put(0xc6, "setUint32", 4, length);
        this.raw(bytes);
    }

    arrayHeader(length) {
        if (length < 0x10) this.byte(0x90 | length);
        else if (length < 0x10000) this.put(0xdc, "setUint16", 2, length);
        else this.put(0xdd, "setUint32", 4, length);
    }

    mapHeader(length) {
        if (length < 0x10) this.byte(0x80 | length);
        else if (length < 0x10000) this.put(0xde, "setUint16", 2, length);
        else this.put(0xdf, "setUint32", 4, length);
    }

    object(value) {
        if (Array.isArray(value)) {
            this.arrayHeader(value.length);
            for (const item of value) this.write(item);
            return;
        }
        if (value instanceof Uint8Array) return this.binary(value);
        if (value instanceof ArrayBuffer) return this.binary(new Uint8Array(value));
        if (ArrayBuffer.isView(value)) return this.binary(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
        if (value instanceof Date) return this.date(value);
        if (value instanceof Map) {
            this.mapHeader(value.size);
            for (const [key, item] of value) {
                this.write(key);
                this.write(item);
            }
            return;
        }
        // A plain object: its own enumerable keys, skipping functions and symbols as JSON does.
        const keys = Object.keys(value).filter((key) => typeof value[key] !== "function" && typeof value[key] !== "symbol");
        this.mapHeader(keys.length);
        for (const key of keys) {
            this.string(key);
            this.write(value[key]);
        }
    }

    // timestamp 96: ext 8 (0xc7 12 -1), nanoseconds (u32), seconds (i64)
    date(value) {
        const milliseconds = value.getTime();
        const seconds = Math.floor(milliseconds / 1000);
        const nanoseconds = (milliseconds - seconds * 1000) * 1e6;
        this.ensure(15);
        this.byte(0xc7);
        this.byte(12);
        this.byte(0xff);
        this.view.setUint32(this.offset, nanoseconds);
        this.view.setBigInt64(this.offset + 4, BigInt(seconds));
        this.offset += 12;
    }
}

// ---- Colyseus 0.16 frames ------------------------------------------------------------
// The first byte of every websocket frame is the protocol code. Room message types are
// written with @colyseus/schema's string/number encoding, which is msgpack-like but puts
// lengths and numbers in little-endian order; the message itself is ordinary msgpack.

class GameFuseMultiplayerProtocol {
    static get JOIN_ROOM() { return 10; }
    static get ERROR() { return 11; }
    static get LEAVE_ROOM() { return 12; }
    static get ROOM_DATA() { return 13; }
    static get ROOM_STATE() { return 14; }
    static get ROOM_STATE_PATCH() { return 15; }
    static get ROOM_DATA_SCHEMA() { return 16; }
    static get ROOM_DATA_BYTES() { return 17; }

    // [13, type, msgpack(message) unless message is undefined]
    static encodeRoomData(type, message) {
        const writer = new GameFuseMsgpackWriter();
        writer.byte(GameFuseMultiplayerProtocol.ROOM_DATA);
        if (typeof type === "string") GameFuseMultiplayerProtocol.writeSchemaString(writer, type);
        else GameFuseMultiplayerProtocol.writeSchemaNumber(writer, type);
        if (message !== undefined) writer.write(message);
        return writer.result();
    }

    static writeSchemaString(writer, text) {
        const encoded = GameFuseMsgpack.utf8Encode(text);
        const length = encoded.length;
        writer.ensure(5);
        if (length < 0x20) {
            writer.byte(0xa0 | length);
        } else if (length < 0x100) {
            writer.byte(0xd9);
            writer.byte(length);
        } else if (length < 0x10000) {
            writer.byte(0xda);
            writer.view.setUint16(writer.offset, length, true);
            writer.offset += 2;
        } else {
            writer.byte(0xdb);
            writer.view.setUint32(writer.offset, length, true);
            writer.offset += 4;
        }
        writer.raw(encoded);
    }

    // Message types are almost always strings; numbers are written the way the schema encoder writes them.
    static writeSchemaNumber(writer, value) {
        writer.ensure(9);
        const little = (prefix, set, size, number) => {
            writer.byte(prefix);
            writer.view[set](writer.offset, number, true);
            writer.offset += size;
        };
        if (!Number.isInteger(value) || !Number.isSafeInteger(value)) return little(0xcb, "setFloat64", 8, Number.isNaN(value) ? 0 : value);
        if (value >= 0) {
            if (value < 0x80) return writer.byte(value);
            if (value < 0x100) return little(0xcc, "setUint8", 1, value);
            if (value < 0x10000) return little(0xcd, "setUint16", 2, value);
            if (value < 0x100000000) return little(0xce, "setUint32", 4, value);
            return little(0xcb, "setFloat64", 8, value);
        }
        if (value >= -32) return writer.byte(0x100 + value);
        if (value >= -0x80) return little(0xd0, "setInt8", 1, value);
        if (value >= -0x8000) return little(0xd1, "setInt16", 2, value);
        if (value >= -0x80000000) return little(0xd2, "setInt32", 4, value);
        return little(0xcb, "setFloat64", 8, value);
    }

    static isSchemaString(bytes, it) {
        const prefix = bytes[it.offset];
        return (prefix >= 0xa0 && prefix < 0xc0) || prefix === 0xd9 || prefix === 0xda || prefix === 0xdb;
    }

    static readSchemaString(bytes, view, it) {
        const prefix = bytes[it.offset++];
        let length;
        if (prefix < 0xc0) length = prefix & 0x1f;
        else if (prefix === 0xd9) length = bytes[it.offset++];
        else if (prefix === 0xda) { length = view.getUint16(it.offset, true); it.offset += 2; }
        else { length = view.getUint32(it.offset, true); it.offset += 4; }
        length = Math.min(length, bytes.length - it.offset);
        const text = GameFuseMsgpack.utf8Decode(bytes.subarray(it.offset, it.offset + length));
        it.offset += length;
        return text;
    }

    static readSchemaNumber(bytes, view, it) {
        const prefix = bytes[it.offset++];
        const little = (get, size) => {
            const value = view[get](it.offset, true);
            it.offset += size;
            return value;
        };
        if (prefix < 0x80) return prefix;
        if (prefix > 0xdf) return prefix - 0x100;
        switch (prefix) {
            case 0xca: return little("getFloat32", 4);
            case 0xcb: return little("getFloat64", 8);
            case 0xcc: return little("getUint8", 1);
            case 0xcd: return little("getUint16", 2);
            case 0xce: return little("getUint32", 4);
            case 0xcf: return Number(little("getBigUint64", 8));
            case 0xd0: return little("getInt8", 1);
            case 0xd1: return little("getInt16", 2);
            case 0xd2: return little("getInt32", 4);
            case 0xd3: return Number(little("getBigInt64", 8));
            default: return undefined;
        }
    }

    // One frame from the server, as an object:
    //   { code: 10, reconnectionToken, serializerId }   JOIN_ROOM
    //   { code: 11, errorCode, message }                ERROR
    //   { code: 12 }                                    LEAVE_ROOM
    //   { code: 13, type, message }                     ROOM_DATA (message undefined if there was none)
    //   { code: 17, type, bytes }                       ROOM_DATA_BYTES
    //   { code }                                        anything else (state frames: gf rooms keep no shared state)
    static decodeFrame(data) {
        const bytes = GameFuseMsgpack.view(data);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const it = { offset: 1 };
        const code = bytes[0];
        const P = GameFuseMultiplayerProtocol;

        if (code === P.JOIN_ROOM) {
            const tokenLength = bytes[it.offset++];
            const reconnectionToken = GameFuseMsgpack.utf8Decode(bytes.subarray(it.offset, it.offset + tokenLength));
            it.offset += tokenLength;
            const serializerLength = bytes[it.offset++];
            const serializerId = GameFuseMsgpack.utf8Decode(bytes.subarray(it.offset, it.offset + serializerLength));
            it.offset += serializerLength;
            return { code, reconnectionToken, serializerId };
        }
        if (code === P.ERROR) {
            const errorCode = P.readSchemaNumber(bytes, view, it);
            const message = it.offset < bytes.length ? P.readSchemaString(bytes, view, it) : "";
            return { code, errorCode, message };
        }
        if (code === P.ROOM_DATA || code === P.ROOM_DATA_BYTES) {
            const type = P.isSchemaString(bytes, it) ? P.readSchemaString(bytes, view, it) : P.readSchemaNumber(bytes, view, it);
            if (code === P.ROOM_DATA_BYTES) return { code, type, bytes: bytes.slice(it.offset) };
            const message = bytes.length > it.offset ? GameFuseMsgpack.decode(bytes, it.offset) : undefined;
            return { code, type, message };
        }
        return { code };
    }
}

// ---- One websocket connection to a room ------------------------------------------------
// What colyseus.js calls a Room: the socket, the join handshake, typed messages, leaving.

class GameFuseRoomConnection {
    constructor(roomId, sessionId, WebSocketClass) {
        this.roomId = roomId;
        this.sessionId = sessionId;
        this.WebSocket = WebSocketClass;
        this.ws = null;
        this.reconnectionToken = null;   // roomId:token, once joined
        this.serializerId = null;
        this.hasJoined = false;
        this.left = false;
        this.handlers = {};              // message type -> [callback]
        this.leaveHandlers = [];
        this.errorHandlers = [];
    }

    // Opens the socket. Resolves once the server has accepted the join; rejects with
    // an Error with .code (an ERROR frame's code, or the close code) if it does not.
    connect(url) {
        return new Promise((resolve, reject) => {
            let ws;
            try {
                ws = new this.WebSocket(url);
            } catch (error) {
                reject(Object.assign(new Error(error?.message ?? String(error)), { code: undefined }));
                return;
            }
            this.ws = ws;
            ws.binaryType = "arraybuffer";
            this.joining = { resolve, reject };
            ws.onmessage = (event) => this.received(event.data);
            ws.onclose = (event) => this.socketClosed(event.code, event.reason);
            ws.onerror = () => {}; // always followed by a close
        });
    }

    received(data) {
        if (typeof data === "string") return; // the protocol is binary only
        let frame;
        try {
            frame = GameFuseMultiplayerProtocol.decodeFrame(data);
        } catch (error) {
            console.warn?.(`GameFuseMultiplayer: could not read a message from the server (${error.message}).`);
            return;
        }
        const P = GameFuseMultiplayerProtocol;
        if (frame.code === P.JOIN_ROOM) {
            this.reconnectionToken = `${this.roomId}:${frame.reconnectionToken}`;
            this.serializerId = frame.serializerId;
            this.hasJoined = true;
            this.sendRaw(new Uint8Array([P.JOIN_ROOM])); // acknowledge the join
            const joining = this.joining;
            this.joining = null;
            joining?.resolve(this);
        } else if (frame.code === P.ERROR) {
            if (this.joining) {
                const joining = this.joining;
                this.joining = null;
                joining.reject(Object.assign(new Error(frame.message), { code: frame.errorCode }));
            }
            for (const handler of [...this.errorHandlers]) handler(frame.errorCode, frame.message);
        } else if (frame.code === P.LEAVE_ROOM) {
            this.leave(true);
        } else if (frame.code === P.ROOM_DATA) {
            this.dispatch(frame.type, frame.message);
        } else if (frame.code === P.ROOM_DATA_BYTES) {
            this.dispatch(frame.type, frame.bytes);
        }
        // ROOM_STATE / ROOM_STATE_PATCH: gf rooms use the "none" serializer and keep no shared state.
    }

    dispatch(type, message) {
        const key = typeof type === "number" ? `i${type}` : type;
        for (const handler of [...(this.handlers[key] ?? [])]) handler(message);
    }

    socketClosed(code, reason) {
        if (this.joining) {
            const joining = this.joining;
            this.joining = null;
            joining.reject(Object.assign(new Error(`The room's connection closed before joining (${code}${reason ? `: ${reason}` : ""}).`), { code }));
            for (const handler of [...this.errorHandlers]) handler(code, reason);
            return;
        }
        if (this.left) return;
        this.left = true;
        const handlers = this.leaveHandlers;
        this.handlers = {};
        this.leaveHandlers = [];
        this.errorHandlers = [];
        for (const handler of handlers) handler(code, reason);
    }

    onMessage(type, callback) {
        const key = typeof type === "number" ? `i${type}` : type;
        (this.handlers[key] ??= []).push(callback);
    }

    onLeave(callback) {
        this.leaveHandlers.push(callback);
    }

    onError(callback) {
        this.errorHandlers.push(callback);
    }

    get isOpen() {
        return this.ws !== null && this.ws.readyState === 1; // OPEN
    }

    sendRaw(bytes) {
        if (this.isOpen) this.ws.send(bytes);
    }

    send(type, message) {
        this.sendRaw(GameFuseMultiplayerProtocol.encodeRoomData(type, message));
    }

    // consented: tell the server we are leaving (it answers by closing with 4000); otherwise just drop the socket.
    leave(consented = true) {
        if (!this.ws) return;
        if (consented && this.isOpen) this.sendRaw(new Uint8Array([GameFuseMultiplayerProtocol.LEAVE_ROOM]));
        else if (this.ws.readyState < 2) this.ws.close();
    }
}

// ---- The multiplayer host ----------------------------------------------------------------
// What colyseus.js calls a Client: turns a seat reservation into a connection, and reconnects.

class GameFuseMultiplayerHost {
    constructor(hostUrl, { fetch, WebSocket }) {
        const url = new URL(hostUrl);
        this.secure = url.protocol === "https:" || url.protocol === "wss:";
        this.hostname = url.hostname;
        const port = Number(url.port || (this.secure ? 443 : 80));
        this.port = port !== 80 && port !== 443 ? `:${port}` : "";
        this.pathname = url.pathname.replace(/\/+$/, "");
        this.fetch = fetch;
        this.WebSocket = WebSocket;
    }

    httpEndpoint(path) {
        return `${this.secure ? "https" : "http"}://${this.hostname}${this.port}${this.pathname}${path}`;
    }

    // reservation: { room: { processId, roomId, publicAddress? }, sessionId, reconnectionToken? }
    socketEndpoint(reservation) {
        const room = reservation.room;
        let query = `sessionId=${reservation.sessionId}`;
        if (reservation.reconnectionToken) query += `&reconnectionToken=${reservation.reconnectionToken}`;
        const address = room.publicAddress ? room.publicAddress : `${this.hostname}${this.port}${this.pathname}`;
        return `${this.secure ? "wss" : "ws"}://${address}/${room.processId}/${room.roomId}?${query}`;
    }

    async consumeSeatReservation(reservation) {
        const connection = new GameFuseRoomConnection(reservation.room.roomId, reservation.sessionId, this.WebSocket);
        return connection.connect(this.socketEndpoint(reservation));
    }

    // reconnectionToken: the roomId:token of the connection that dropped.
    async reconnect(reconnectionToken) {
        const [roomId, token] = String(reconnectionToken).split(":");
        if (!roomId || !token) throw new Error("Invalid reconnection token format. The format should be roomId:reconnectionToken");
        const response = await this.fetch(this.httpEndpoint(`/matchmake/reconnect/${roomId}`), {
            method: "POST",
            headers: { "Accept": "application/json", "Content-Type": "application/json" },
            body: JSON.stringify({ reconnectionToken: token }),
        });
        const reservation = await response.json().catch(() => ({}));
        if (!response.ok || reservation?.error || !reservation?.room) {
            throw Object.assign(new Error(reservation?.error ?? `The multiplayer server refused to reconnect (${response.status}).`), { code: reservation?.code ?? response.status });
        }
        reservation.reconnectionToken = token;
        return this.consumeSeatReservation(reservation);
    }
}

// ---- A room -------------------------------------------------------------------------------

class GameFuseRoom {
    // How long to wait before each try at getting back into a room; the last value repeats.
    static get RETRY_SECONDS() { return [0.5, 1, 2, 3, 4, 5]; }
    // The server can take a few seconds to notice a connection that went silent, and it
    // only starts holding the seat then. Keep trying for this much longer than reconnectSeconds.
    static get SERVER_NOTICE_SECONDS() { return 6; }
    static get BUFFERED_MESSAGES_MAX() { return 200; }
    // Why the server closed the socket (the same numbers as the host's limits.js).
    static get CLOSE_LEFT() { return 4000; }
    static get CLOSE_REASONS() { return { 4100: "ended", 4101: "kicked", 4102: "error", 4103: "no_match" }; }
    // Colyseus's answer when the room no longer exists; retrying cannot help.
    static get ROOM_GONE() { return 4212; }

    // session: { client, hostUrl, autoReconnect, save(data), clear() }
    constructor(session) {
        this.code = null;      // the room's 6-character code
        this.me = null;        // { id, name, seat }

        this.session = session;
        this.inner = null;             // the GameFuseRoomConnection currently carrying this room
        this.listeners = { message: [], players: [], reconnecting: [], reconnected: [], closed: [] };
        this.unheardMessages = [];     // messages that arrived before anyone called on('message')
        this.players = null;           // the latest list, for listeners added later
        this.reconnectSeconds = 0;
        this.reconnecting = false;
        this.closed = false;
        this.closeDetail = undefined;  // for a kick: the reason room code gave

        this.ready = new Promise((resolve) => { this.markReady = resolve; }); // resolves on the first 'hello'
    }

    // Events: 'message' (type, data) · 'players' (players) · 'reconnecting' () · 'reconnected' ()
    //         'closed' (reason, detail) with reason 'ended' | 'kicked' | 'lost' | 'left' | 'error'
    //         | 'no_match' (nobody else joined in time; detail says so in words)
    // Returns a function that removes the listener.
    on(event, listener) {
        const list = this.listeners[event];
        if (!list) throw new Error(`room.on: there is no "${event}" event. The events are: ${Object.keys(this.listeners).join(", ")}.`);
        list.push(listener);

        // Nothing is lost if the game adds its listeners a moment after joining.
        if (event === "message" && this.unheardMessages.length > 0) {
            const unheard = this.unheardMessages;
            this.unheardMessages = [];
            for (const [type, data] of unheard) listener(type, data);
        }
        if (event === "players" && this.players) listener(this.players);
        return () => { this.listeners[event] = this.listeners[event].filter((l) => l !== listener); };
    }

    emit(event, ...args) {
        for (const listener of [...this.listeners[event]]) listener(...args);
    }

    // Sends a message to the room code's message(room, player, type, data).
    // While the connection is down (between 'reconnecting' and 'reconnected') messages are not sent.
    send(type, data) {
        if (typeof type !== "string" || type === "") {
            throw new Error("room.send: the message type must be a non-empty string, for example room.send(\"move\", { x: 1 }).");
        }
        if (!this.closed && !this.reconnecting) this.inner.send("m", [type, data]);
    }

    // Leaves on purpose. The room code hears playerLeft(..., 'quit') at once.
    leave() {
        if (this.closed) return;
        if (this.reconnecting) this.close("left"); // nothing to tell the server over; it will time the seat out
        else this.inner.leave(true);
    }

    // Wires up a connection (the first one, or a new one after reconnecting).
    attach(inner) {
        this.inner = inner;
        inner.onMessage("hello", (hello) => {
            this.me = hello.me;
            this.code = hello.code;
            this.reconnectSeconds = hello.reconnectSeconds;
            // What mp.resume() needs after a page reload. The token changes on every (re)connect.
            this.session.save({ hostUrl: this.session.hostUrl, token: inner.reconnectionToken });
            this.markReady();
            if (this.reconnecting) {
                this.reconnecting = false;
                this.emit("reconnected");
            }
        });
        inner.onMessage("players", (players) => {
            this.players = players;
            this.emit("players", players);
        });
        inner.onMessage("m", ([type, data]) => {
            if (this.listeners.message.length > 0) this.emit("message", type, data);
            else if (this.unheardMessages.length < GameFuseRoom.BUFFERED_MESSAGES_MAX) this.unheardMessages.push([type, data]);
        });
        inner.onMessage("bye", (bye) => {
            this.closeDetail = bye.detail;
            // The server says why just before it closes the socket. A proxy in front of it (on
            // gamefuse.co) drops the close code, so this is the only place the reason arrives.
            if (Object.values(GameFuseRoom.CLOSE_REASONS).includes(bye.reason)) this.closeReason = bye.reason;
        });
        inner.onLeave((code) => this.socketClosed(inner, code));
        inner.onError(() => {}); // a socket error is always followed by a close, which is handled above
    }

    socketClosed(inner, code) {
        if (this.closed || inner !== this.inner) return;
        if (code === GameFuseRoom.CLOSE_LEFT) return this.close("left");
        if (GameFuseRoom.CLOSE_REASONS[code]) return this.close(GameFuseRoom.CLOSE_REASONS[code]);
        // The server said goodbye first, so this close is final even though its code got lost on the way.
        if (this.closeReason) return this.close(this.closeReason);
        // Anything else is a connection that dropped.
        if (!this.session.autoReconnect || this.reconnectSeconds === 0) return this.close("lost");
        return this.reconnect();
    }

    async reconnect() {
        this.reconnecting = true;
        this.emit("reconnecting");
        const giveUpAt = Date.now() + (this.reconnectSeconds + GameFuseRoom.SERVER_NOTICE_SECONDS) * 1000;
        const retrySeconds = GameFuseRoom.RETRY_SECONDS;

        for (let attempt = 0; ; attempt++) {
            const wait = retrySeconds[Math.min(attempt, retrySeconds.length - 1)] * 1000;
            if (Date.now() + wait > giveUpAt) break;
            await GameFuseMultiplayer.sleep(wait);
            if (this.closed) return; // leave() was called while we waited
            try {
                this.attach(await this.session.client.reconnect(this.inner.reconnectionToken));
                return; // 'reconnected' is emitted when the server's hello arrives
            } catch (error) {
                if (error?.code === GameFuseRoom.ROOM_GONE) break;
                // Otherwise: still offline, or the server has not noticed the drop yet. Try again.
            }
        }
        if (!this.closed) this.close("lost");
    }

    close(reason) {
        this.closed = true;
        this.reconnecting = false;
        this.session.clear();
        this.emit("closed", reason, this.closeDetail);
    }
}

// ---- The entry point ------------------------------------------------------------------------

class GameFuseMultiplayer {
    static get DEFAULT_API_URL() { return "https://gamefuse.co"; }
    static get HELLO_TIMEOUT_MS() { return 10000; }

    static sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // gameId, gameToken: the same values the rest of the GameFuse SDK uses. Leave them out after
    //   GameFuse.setUpGame(...) has finished and the ones it was set up with are used.
    // apiUrl (optional, default https://gamefuse.co): only for pointing at another GameFuse, e.g. http://localhost:3000.
    // autoReconnect (default true): set false to get 'closed' ('lost') at once when the connection drops.
    // fetch, WebSocket, localStorage, sessionStorage: replacements for the built-in ones (for Node and tests).
    constructor({ apiUrl, gameId, gameToken, autoReconnect = true, fetch, WebSocket, localStorage, sessionStorage } = {}) {
        const setUp = GameFuseMultiplayer.fromGameFuseSdk();
        if (gameId === undefined || gameId === null || gameId === "") {
            gameId = setUp.gameId;
            if (gameToken === undefined) gameToken = setUp.gameToken;
        }
        if (gameId === undefined || gameId === null || gameId === "") {
            throw new Error("GameFuseMultiplayer needs { gameId, gameToken }, for example { gameId: 12, gameToken: \"...\" }. Both are on the game's page on the GameFuse dashboard. (Or call GameFuse.setUpGame first.)");
        }
        this.apiUrl = String(apiUrl ?? setUp.apiUrl ?? GameFuseMultiplayer.DEFAULT_API_URL).replace(/\/+$/, "");
        this.gameId = gameId;
        this.gameToken = gameToken;
        this.autoReconnect = autoReconnect;
        this.fetch = fetch ?? globalThis.fetch.bind(globalThis);
        this.WebSocket = WebSocket ?? globalThis.WebSocket;
        if (!this.WebSocket) throw new Error("GameFuseMultiplayer needs WebSocket. Use a browser, or Node 22 or later, or pass { WebSocket } to the constructor.");
        this.localStorage = localStorage ?? GameFuseMultiplayer.browserStorage("localStorage");
        this.sessionStorage = sessionStorage ?? GameFuseMultiplayer.browserStorage("sessionStorage");
        this.token = null;        // the player's GameFuse authentication token
        this.isGuest = false;
    }

    // The game GameFuse.setUpGame connected to, if the rest of the SDK is loaded and set up.
    static fromGameFuseSdk() {
        const found = {};
        try {
            if (typeof GameFuse !== "undefined" && GameFuse.Instance) {
                if (GameFuse.getGameId()) found.gameId = GameFuse.getGameId();
                if (GameFuse.getGameToken()) found.gameToken = GameFuse.getGameToken();
                // getBaseURL() is the API root (https://gamefuse.co/api/v3); multiplayer wants the site.
                const base = GameFuse.getBaseURL();
                if (typeof base === "string" && base) found.apiUrl = base.replace(/\/api\/v\d+\/?$/, "");
            }
        } catch { /* the SDK's environment is not set up: use the defaults */ }
        return found;
    }

    // Stands in for localStorage / sessionStorage where there is none (Node, or a browser with storage blocked).
    static memoryStorage() {
        const items = new Map();
        return {
            getItem: (key) => (items.has(key) ? items.get(key) : null),
            setItem: (key, value) => { items.set(key, String(value)); },
            removeItem: (key) => { items.delete(key); },
        };
    }

    static browserStorage(name) {
        try {
            if (typeof window !== "undefined" && window[name]) return window[name];
        } catch { /* storage is blocked: fall through */ }
        return GameFuseMultiplayer.memoryStorage();
    }

    get guestKey() { return `gamefuse.guest.${this.gameId}`; }
    get sessionKey() { return `gamefuse.room.${this.gameId}`; }

    // Plays as a guest. The first call makes a guest player; later calls (and later
    // visits from this browser) reuse it, so a guest keeps their scores.
    async signInAsGuest() {
        this.isGuest = true;
        this.token = this.localStorage.getItem(this.guestKey);
        if (this.token) return;
        const guest = await this.request(`${this.apiUrl}/api/v3/users/guest`, { game_id: this.gameId, game_token: this.gameToken });
        if (!guest.ok) throw new Error(guest.body.error ?? `GameFuse could not make a guest player (${guest.status}). Check gameId and gameToken.`);
        this.token = guest.body.authentication_token;
        this.localStorage.setItem(this.guestKey, this.token);
    }

    // Plays as a signed-in player: pass the authentication token GameFuse gave them.
    // With no argument, uses the player signed in with GameFuse.signIn (GameFuseUser.CurrentUser).
    useToken(authenticationToken) {
        if (authenticationToken === undefined) {
            const user = typeof GameFuseUser !== "undefined" ? GameFuseUser.CurrentUser : null;
            authenticationToken = user?.getAuthenticationToken?.();
            if (!authenticationToken) {
                throw new Error("mp.useToken(): nobody is signed in with GameFuse. Sign in first (GameFuse.signIn), pass a token, or call mp.signInAsGuest().");
            }
        }
        this.isGuest = false;
        this.token = authenticationToken;
    }

    // Waits in a queue room until enough players arrive. The queue name is the game mode:
    // joinQueue('superpong') runs the room code uploaded with --mode superpong (or the
    // "default" mode's, if superpong has none). The promise resolves as soon as
    // you are in the room; your room code's start() tells everyone when the game begins.
    // If the game's room code has findRoom, you wait outside any room until it places you, and
    // the promise resolves when it does. It rejects with error.code 'no_match' if nobody was found
    // within matchmaking.waitSeconds, 'rejected' if findRoom turned you away, or 'cancelled' after
    // mp.leaveQueue().
    joinQueue(queue, options = {}) {
        return this.join({ mode: "queue", queue }, options);
    }

    // Stops waiting in a queue: a joinQueue still waiting to be placed rejects with code 'cancelled'.
    leaveQueue() {
        if (this.waiting) this.waiting.abort();
    }

    // Opens a private room. Share room.code so friends can joinRoom(code).
    // createRoom('superpong', options) runs that game mode's room code;
    // createRoom(options) runs the "default" mode's.
    createRoom(gameMode, options = {}) {
        if (gameMode !== null && typeof gameMode === "object") return this.join({ mode: "create" }, gameMode);
        if (gameMode === undefined || gameMode === null) return this.join({ mode: "create" }, options);
        return this.join({ mode: "create", gameMode: String(gameMode) }, options);
    }

    joinRoom(code, options = {}) {
        return this.join({ mode: "code", code }, options);
    }

    // After a page reload: gets back into the room this tab was in, if its seat is
    // still held. Returns the room, or null if there is nothing to go back to.
    async resume() {
        const saved = this.readSession();
        if (!saved) return null;
        const client = this.hostClient(saved.hostUrl);
        // The server may still be noticing that the old page went away; give it a moment.
        for (const wait of [0, 500, 1000]) {
            await GameFuseMultiplayer.sleep(wait);
            try {
                return await this.enter(client, saved.hostUrl, await client.reconnect(saved.token));
            } catch (error) {
                if (error?.code === GameFuseRoom.ROOM_GONE) break;
            }
        }
        this.sessionStorage.removeItem(this.sessionKey);
        return null;
    }

    // ---- inside ------------------------------------------------------------------------

    hostClient(hostUrl) {
        return new GameFuseMultiplayerHost(hostUrl, { fetch: this.fetch, WebSocket: this.WebSocket });
    }

    async join(request, options) {
        const { ticket, host_url: hostUrl } = await this.ticket();
        const waiting = new AbortController();
        this.waiting = waiting;
        let joined;
        try {
            joined = await this.request(`${hostUrl.replace(/^ws/, "http")}/join`, {
                ...request, ticket, clientVersion: options.clientVersion, options,
            }, {}, waiting.signal);
        } catch (error) {
            if (waiting.signal.aborted) throw Object.assign(new Error("You left the queue."), { code: "cancelled" });
            throw error;
        } finally {
            if (this.waiting === waiting) this.waiting = null;
        }
        if (!joined.ok) {
            // error.code: 'no_match' | 'rejected' | 'cancelled' from matchmaking, 'busy' when the game is at
            // its usage limit and no new room could be opened, else undefined
            throw Object.assign(new Error(joined.body.error ?? "The multiplayer server refused the join."), { code: joined.body.reason, status: joined.status });
        }

        const client = this.hostClient(hostUrl);
        let inner;
        try {
            inner = await client.consumeSeatReservation(joined.body.reservation);
        } catch (error) {
            throw new Error(`Could not connect to the room at ${hostUrl}. ${error?.message ?? ""}`.trim());
        }
        return this.enter(client, hostUrl, inner);
    }

    // Wraps a connected room and waits for the server's hello.
    async enter(client, hostUrl, inner) {
        const room = new GameFuseRoom({
            client,
            hostUrl,
            autoReconnect: this.autoReconnect,
            save: (data) => this.sessionStorage.setItem(this.sessionKey, JSON.stringify(data)),
            clear: () => this.sessionStorage.removeItem(this.sessionKey),
        });
        room.attach(inner);
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Connected to the room, but it did not answer. Try joining again.")), GameFuseMultiplayer.HELLO_TIMEOUT_MS);
        });
        try {
            await Promise.race([room.ready, timeout]);
        } catch (error) {
            inner.leave(true);
            throw error;
        } finally {
            clearTimeout(timer);
        }
        return room;
    }

    // A fresh join ticket from GameFuse; every join needs one.
    async ticket() {
        if (!this.token) {
            throw new Error("Sign in before joining: call `await mp.signInAsGuest()` or `mp.useToken(authenticationToken)`.");
        }
        const url = `${this.apiUrl}/api/v3/multiplayer/tickets`;
        let answer = await this.request(url, undefined, { "authentication-token": this.token });
        if (answer.status === 401 && this.isGuest) {
            // The saved guest no longer exists (the game's players were reset?). Make a new one and try once more.
            this.localStorage.removeItem(this.guestKey);
            await this.signInAsGuest();
            answer = await this.request(url, undefined, { "authentication-token": this.token });
        }
        if (!answer.ok) throw new Error(answer.body.error ?? `GameFuse refused to give a join ticket (${answer.status}).`);
        return answer.body;
    }

    // POSTs JSON. Returns { ok, status, body }; only a failure to connect throws.
    async request(url, body, headers = {}, signal = undefined) {
        let response;
        try {
            response = await this.fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...headers },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal,
            });
        } catch (error) {
            if (signal?.aborted) throw error;
            throw new Error(`Could not reach ${new URL(url).origin}. Check your connection, and that the address is right.`);
        }
        const parsed = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, body: parsed ?? {} };
    }

    readSession() {
        try {
            const saved = JSON.parse(this.sessionStorage.getItem(this.sessionKey));
            return saved?.hostUrl && saved.token ? saved : null;
        } catch {
            return null;
        }
    }
}

// Node / bundlers: require('./gameFuseMultiplayer.js') or import { GameFuseMultiplayer } from it.
// In a browser <script> tag the classes above are globals, like the rest of the SDK.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        GameFuseMultiplayer,
        GameFuseRoom,
        GameFuseMsgpack,
        GameFuseMultiplayerProtocol,
        GameFuseRoomConnection,
        GameFuseMultiplayerHost,
    };
}
