// GameFuse game files: big files your game downloads while it runs (map backgrounds, music,
// level data, models), uploaded on the Files tab of your game at gamefuse.co or with
// `gamefuse files upload`. A game can only download them.
//
//   const file = await GameFuse.downloadFile('maps/forest.webp');                  // kept in memory only
//   const file = await GameFuse.downloadFile('maps/forest.webp', { store: true }); // also kept on this device
//   picture.src = file.toObjectURL();
//
// Game files are not public: each download sends the game's file key, which GameFuse.setUpGame
// fetches. With { store: true } the file is kept in the browser's Cache Storage: the next call asks
// GameFuse whether it changed and downloads nothing when it did not, and it still works offline.
// Docs: https://docs.gamefuse.co/Game%20Files/loading%20files%20in%20your%20game/

// One downloaded game file.
class GameFuseFile {
    constructor(path, bytes, type, fromDevice, onDevice) {
        this.path = path;             // "maps/forest.webp"
        this.bytes = bytes;           // ArrayBuffer
        this.type = type || "application/octet-stream";
        this.fromDevice = fromDevice; // true when the copy kept on this device was used (nothing was downloaded)
        this.onDevice = onDevice;     // true when a copy is kept on this device
    }

    get size() { return this.bytes.byteLength; }
    toBlob() { return new Blob([this.bytes], { type: this.type }); }
    toText() { return new TextDecoder().decode(this.bytes); }
    toJson() { return JSON.parse(this.toText()); }
    // An address for <img>, <audio>, <video> or a loader. Call URL.revokeObjectURL(address) when done with it.
    toObjectURL() { return URL.createObjectURL(this.toBlob()); }
}

class GameFuseFiles {
    static KEY_HEADER = "gamefuse-file-key";
    static _storage = undefined; // set with setStorage; otherwise the browser's Cache Storage
    static _info = undefined;    // { url, key, gameId } from games/verify

    // Where { store: true } keeps files. By default the browser's Cache Storage. Give your own
    // { get(key), put(key, { bytes, etag, type }), delete(key), clear(prefix) } (each may return a
    // promise) to keep them somewhere else, for example on disk in Electron or Node. Pass nothing to go back.
    static setStorage(storage = undefined) {
        this._storage = storage;
    }

    static _store() {
        if (this._storage) return this._storage;
        if (typeof caches === "undefined") return null;
        const open = () => caches.open("gamefuse-files");
        return {
            async get(key) {
                const hit = await (await open()).match(key);
                if (!hit) return null;
                return { bytes: await hit.arrayBuffer(), etag: hit.headers.get("x-gamefuse-etag") || "", type: hit.headers.get("content-type") || "" };
            },
            async put(key, entry) {
                const headers = { "content-type": entry.type || "application/octet-stream", "x-gamefuse-etag": entry.etag || "" };
                await (await open()).put(key, new Response(entry.bytes, { headers }));
            },
            async delete(key) {
                return (await open()).delete(key);
            },
            async clear(prefix) {
                const cache = await open();
                for (const request of await cache.keys()) {
                    if (request.url.startsWith(prefix)) await cache.delete(request);
                }
            },
        };
    }

    // "maps/forest.webp" from what the game gave. Throws for a path that is not a file inside the game's files.
    static cleanPath(path) {
        const text = String(path ?? "").trim().replace(/^\/_gamefuse\/files\//, "");
        const parts = text.split("/");
        if (!text || text.includes("\\") || text.includes("\0") || text.includes("?") || text.includes("#") ||
            parts.some((part) => part === "" || part === "." || part === "..")) {
            throw new Error(`"${path}" is not a game file path. Give it as on the Files tab, for example "maps/forest.webp".`);
        }
        return text;
    }

    static _encode(path) {
        return path.split("/").map(encodeURIComponent).join("/");
    }

    // The game's files address and file key. They come with GameFuse.setUpGame; `again` asks GameFuse anew.
    static async _getInfo(again = false) {
        const game = GameFuse.Instance;
        if (!game.id || !game.token) throw new Error("Call GameFuse.setUpGame before downloading game files.");
        if (again || !game.filesUrl || !game.filesKey) {
            const reply = await fetch(`${GameFuse.getBaseURL()}/games/verify?game_id=${encodeURIComponent(game.id)}&game_token=${encodeURIComponent(game.token)}`);
            if (!reply.ok) throw new Error(`GameFuse did not give this game's file key (status ${reply.status}). Check the game ID and token.`);
            const data = await reply.json();
            game.filesUrl = data.files_url;
            game.filesKey = data.files_key;
        }
        if (!game.filesUrl || !game.filesKey) throw new Error("This GameFuse server does not have game files.");
        return { url: String(game.filesUrl).replace(/\/+$/, ""), key: game.filesKey };
    }

    static _problem(status, path, reply) {
        if (status === 401) return `GameFuse refused the file key for ${path}. Call GameFuse.setUpGame again; if you made a new key on the Files tab, the old one no longer works.`;
        if (status === 404) return `There is no game file at ${path}. Check the path and capital letters on the Files tab.`;
        if (status === 410) return "This game's files are not available: GameFuse took them offline. Write to support@gamefuse.co.";
        if (status === 429) {
            const wait = Number(reply?.headers?.get("retry-after")) || 0;
            return `Too many downloads for now${wait ? `: try again in ${wait} seconds` : ""}. This device or this game reached a download limit.`;
        }
        return `${path} could not be downloaded (status ${status}). Try again in a moment.`;
    }

    // Downloads one game file. Options:
    //   store: true   also keep it on this device, and use that copy when it did not change or there is no connection
    //   refresh: true download it again even if this device has a copy
    // Resolves with a GameFuseFile, or rejects with an Error that says what went wrong in plain words.
    static async download(path, options = {}) {
        const clean = this.cleanPath(path);
        const store = options.store ? this._store() : null;
        if (options.store && !store) throw new Error("Files cannot be kept on this device here (no Cache Storage). Call GameFuseFiles.setStorage, or download without { store: true }.");

        let info = await this._getInfo();
        const key = () => `${info.url}/${this._encode(clean)}`;
        const kept = store ? await store.get(key()) : null;

        const ask = async () => {
            const headers = { [this.KEY_HEADER]: info.key };
            if (kept && kept.etag && !options.refresh) headers["if-none-match"] = kept.etag;
            return fetch(key(), { headers });
        };

        let reply;
        try {
            reply = await ask();
            // The developer may have made a new key since setUpGame: ask for it once and try again.
            if (reply.status === 401) {
                info = await this._getInfo(true);
                reply = await ask();
            }
        } catch (error) {
            if (kept) return new GameFuseFile(clean, kept.bytes, kept.type, true, true); // no connection: use the copy on this device
            throw new Error(`${clean} could not be downloaded: GameFuse could not be reached (${error?.message ?? error}).`);
        }

        if (reply.status === 304 && kept) return new GameFuseFile(clean, kept.bytes, kept.type, true, true);
        if (!reply.ok) {
            // GameFuse is busy, or a limit was reached: the copy on this device still works.
            if (kept && (reply.status >= 500 || reply.status === 429)) return new GameFuseFile(clean, kept.bytes, kept.type, true, true);
            if (kept && (reply.status === 404 || reply.status === 410)) await store.delete(key()); // deleted or taken offline
            throw new Error(this._problem(reply.status, clean, reply));
        }

        const bytes = await reply.arrayBuffer();
        const type = reply.headers.get("content-type") || "";
        if (store) {
            try {
                await store.put(key(), { bytes, etag: reply.headers.get("etag") || "", type });
            } catch (error) {
                // The device is full or refuses to keep it: the game still gets the file.
                GameFuse.Log(`GameFuse could not keep ${clean} on this device: ${error?.message ?? error}`);
                return new GameFuseFile(clean, bytes, type, false, false);
            }
        }
        return new GameFuseFile(clean, bytes, type, false, Boolean(store));
    }

    // Is a copy of this file kept on this device?
    static async isOnDevice(path) {
        const store = this._store();
        if (!store) return false;
        const info = await this._getInfo();
        return Boolean(await store.get(`${info.url}/${this._encode(this.cleanPath(path))}`));
    }

    // Removes the copy of one file from this device. The file itself stays on GameFuse.
    static async deleteFromDevice(path) {
        const store = this._store();
        if (!store) return false;
        const info = await this._getInfo();
        return Boolean(await store.delete(`${info.url}/${this._encode(this.cleanPath(path))}`));
    }

    // Removes every copy of this game's files from this device.
    static async clearDevice() {
        const store = this._store();
        if (!store) return;
        const info = await this._getInfo();
        await store.clear(`${info.url}/`);
    }

    // The file's full address with the file key in it, for an <img>, <audio> or <video> tag or an
    // engine's loader, which cannot send a header. Nothing is downloaded or kept by this call.
    static async getUrl(path) {
        const info = await this._getInfo();
        return `${info.url}/${this._encode(this.cleanPath(path))}?key=${encodeURIComponent(info.key)}`;
    }
}

// Runs one of the calls above the way the rest of the SDK reports: callback(message, hasError, result).
// Without a callback the promise rejects on an error; with one it never rejects.
function gameFuseFilesCall(work, okMessage, callback) {
    const done = work();
    if (!callback) return done;
    return done.then(
        (result) => { callback(typeof okMessage === "function" ? okMessage(result) : okMessage, false, result); return result; },
        (error) => { callback(error?.message ?? String(error), true, undefined); return undefined; },
    );
}

GameFuse.downloadFile = function (path, options = {}, callback = undefined) {
    if (typeof options === "function") { callback = options; options = {}; }
    return gameFuseFilesCall(() => GameFuseFiles.download(path, options),
        (file) => `${file.path} ${file.fromDevice ? "read from this device" : "downloaded"}`, callback);
};
GameFuse.getFileUrl = function (path, callback = undefined) {
    return gameFuseFilesCall(() => GameFuseFiles.getUrl(path), "file address made", callback);
};
GameFuse.isFileOnDevice = function (path, callback = undefined) {
    return gameFuseFilesCall(() => GameFuseFiles.isOnDevice(path), "checked this device", callback);
};
GameFuse.deleteFileFromDevice = function (path, callback = undefined) {
    return gameFuseFilesCall(() => GameFuseFiles.deleteFromDevice(path), "removed from this device", callback);
};
GameFuse.clearFilesOnDevice = function (callback = undefined) {
    return gameFuseFilesCall(() => GameFuseFiles.clearDevice(), "this device's copies were removed", callback);
};
