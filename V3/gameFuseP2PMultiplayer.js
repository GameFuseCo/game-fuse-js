// V3
// GameFuse P2P Multiplayer: GameFuse matches the players and makes the game round. One player's game
// is the host, the others are clients that talk only to the host. Every message passes through a
// GameFuse multiplayer server that only forwards it: it runs no game code, so there is nothing to
// upload, and it works on every network.
//
//   <script src="gameFuseMultiplayer.js"></script>
//   <script src="gameFuseP2PMultiplayer.js"></script>       (both are included in gameFuseFull.js / .min.js)
//
//   const p2p = new GameFuseP2PMultiplayer({ gameId, gameToken });   // or new GameFuseP2PMultiplayer() after GameFuse.setUpGame
//   await p2p.signInAsGuest();                    // or p2p.useToken() to play as the signed-in GameFuseUser
//   const session = await p2p.joinQueue('1v1', { maxPlayers: 2, clientVersion: '1' });
//   session.on('message', (type, data, from) => { ... });
//   session.on('state', (state) => { ... });
//   session.send('move', { x: 1 });                // to the host
//   if (session.isHost) session.updateState({ score: { red: 1 } });
//
// It needs gameFuseMultiplayer.js (for signing in and for the connection to the multiplayer server).
// In Node: const { GameFuseP2PMultiplayer } = require('./V3/gameFuseP2PMultiplayer.js'). Nothing else to install.

// ---- A session ------------------------------------------------------------------------------
// What a game holds while it is in a match. How frames travel, and who the host is, comes from
// the link below it.
//
// Frames (each a JSON array):
//   client -> host   ["m", type, data]            a message for the host's game
//                    ["to", playerId, type, data] for one other player; the host passes it on
//                    ["all", type, data]          for everyone else
//                    ["resync"]                   "send me the whole state" (a change to it was missed)
//   host -> client   ["m", fromId, type, data]    a message
//                    ["s", version, state]        the whole state
//                    ["d", version, patch]        a change to the state (JSON merge patch)
//                    ["bye", reason, detail]      'ended' | 'kicked'

class GameFuseP2PSession {
    // One message, or the whole state, as JSON.
    static get MESSAGE_MAX_BYTES() { return 48 * 1024; }
    static get BUFFERED_MESSAGES_MAX() { return 200; }
    static get RESYNC_MS() { return 1000; }

    constructor(transport) {
        this.transport = transport;   // always 'relay'
        this.code = null;             // the room's 6-character code
        this.me = null;               // { id, name, seat }
        this.players = [];            // [{ id, name, seat, connected, options }]
        this.state = {};              // the shared state; only the host changes it
        this.round = null;            // null | { multiplayerGameRoundId, gameRoundIds }
        this.closed = false;
        this.reconnecting = false;

        this.link = null;             // a GameFuseP2PRelayLink
        this.hostId = null;
        this.version = 0;             // goes up by 1 with every change to the state
        this.stateBytesAtMost = 2;    // the state as JSON is no bigger than this ("{}" to start with)
        this.lastResync = 0;          // when this client last asked the host for the whole state
        this.connected = false;       // a client: the way to the host is open. The host: always.
        this.started = false;         // has been connected at least once
        this.waitingFrames = [];      // what a client sent before it was first connected
        this.onSettled = null;        // called once somebody else is in, or the session closes

        this.listeners = { players: [], host: [], message: [], state: [], round: [], reconnecting: [], reconnected: [], closed: [] };
        this.unheardMessages = [];    // messages that arrived before anyone called on('message')
        this.unheard = { players: null, host: null, state: null, round: null, closed: null }; // the latest of each, likewise
    }

    // The host player, and whether that is me.
    get host() {
        return this.players.find((player) => player.id === this.hostId) ?? null;
    }

    get isHost() {
        return this.me !== null && this.hostId === this.me.id;
    }

    // Events: 'players' (players) · 'host' (host, isMe) · 'message' (type, data, from) · 'state' (state, patch)
    //         'round' (round) · 'reconnecting' () · 'reconnected' ()
    //         'closed' (reason, detail) with reason 'ended' | 'kicked' | 'left' | 'lost' | 'no_match'
    // Returns a function that removes the listener.
    on(event, listener) {
        // Older versions had a 'connect_failed' event for players who could not connect straight to the host.
        // It can no longer happen; game code that still listens for it keeps working and never hears it.
        if (event === "connect_failed") return () => {};
        const list = this.listeners[event];
        if (!list) throw new Error(`session.on: there is no "${event}" event. The events are: ${Object.keys(this.listeners).join(", ")}.`);
        list.push(listener);

        // Nothing is lost if the game adds its listeners a moment after joining.
        if (event === "message" && this.unheardMessages.length > 0) {
            const unheard = this.unheardMessages;
            this.unheardMessages = [];
            for (const args of unheard) this.call(listener, args);
        } else if (this.unheard[event]) {
            const args = this.unheard[event];
            this.unheard[event] = null;
            this.call(listener, args);
        }
        return () => { this.listeners[event] = this.listeners[event].filter((l) => l !== listener); };
    }

    emit(event, ...args) {
        const list = this.listeners[event];
        if (list.length > 0) {
            for (const listener of [...list]) this.call(listener, args);
        } else if (event === "message") {
            if (this.unheardMessages.length < GameFuseP2PSession.BUFFERED_MESSAGES_MAX) this.unheardMessages.push(args);
        } else if (event in this.unheard) {
            this.unheard[event] = args;
        }
    }

    // An error in the game's listener must not stop the session.
    call(listener, args) {
        try {
            listener(...args);
        } catch (error) {
            console.error?.("GameFuseP2PMultiplayer: a listener threw an error.", error);
        }
    }

    // ---- sending --------------------------------------------------------------------------

    // To the host's game. On the host it is delivered to the host itself.
    // A client that lost the host (between 'reconnecting' and 'reconnected') does not send.
    send(type, data) {
        this.sendMessage("send", "m", undefined, type, data);
    }

    // To one player.
    sendTo(playerId, type, data) {
        this.sendMessage("sendTo", "to", playerId, type, data);
    }

    // To everyone else.
    broadcast(type, data) {
        this.sendMessage("broadcast", "all", undefined, type, data);
    }

    // The data is written as JSON once, and the whole frame is measured.
    sendMessage(call, kind, playerId, type, data) {
        if (typeof type !== "string" || type === "") {
            throw new Error(`session.${call}: the message type must be a non-empty string, for example session.send("move", { x: 1 }).`);
        }
        const typeJson = JSON.stringify(type);
        const dataJson = JSON.stringify(data) ?? "null";
        const text = kind === "to" ? `["to",${JSON.stringify(playerId) ?? "null"},${typeJson},${dataJson}]` : `["${kind}",${typeJson},${dataJson}]`;
        GameFuseP2PSession.limit(text, `session.${call}: this message`);
        if (this.closed) return;
        // What goes out is the JSON that was measured, read back: a copy of the game's data with only JSON values in it.
        data = JSON.parse(dataJson);
        if (this.isHost) {
            const me = this.me.id;
            if (kind === "m" || (kind === "to" && playerId === me)) {
                // To the host's own game, as a client's message would arrive.
                this.emit("message", type, data, this.player(me));
            } else if (kind === "to") {
                this.link.sendToPlayer(playerId, ["m", me, type, data]);
            } else {
                this.link.sendToAll(["m", me, type, data]);
            }
            return;
        }
        const frame = kind === "to" ? ["to", playerId ?? null, type, data] : [kind, type, data];
        if (this.connected) return this.link.sendToHost(frame);
        // Not connected yet: kept and sent when the first connection opens. Lost the host: dropped.
        if (!this.started && this.waitingFrames.length < GameFuseP2PSession.BUFFERED_MESSAGES_MAX) this.waitingFrames.push(frame);
    }

    // How many bytes the text is as UTF-8, or for short text a number it is certainly under
    // (3 for each character), so short text is not measured.
    static bytes(text, limit) {
        return text.length * 3 <= limit ? text.length * 3 : new TextEncoder().encode(text).length;
    }

    // Throws if the JSON text is over 48 KB. Returns its size as bytes() gives it.
    static limit(json, what) {
        const bytes = GameFuseP2PSession.bytes(json, GameFuseP2PSession.MESSAGE_MAX_BYTES);
        if (bytes > GameFuseP2PSession.MESSAGE_MAX_BYTES) {
            throw new Error(`${what} is ${Math.ceil(bytes / 1024)} KB as JSON. The most that can be sent at once is ${GameFuseP2PSession.MESSAGE_MAX_BYTES / 1024} KB.`);
        }
        return bytes;
    }

    // The value as JSON text. Throws if it is not a JSON value, or over 48 KB.
    static json(value, what) {
        const json = JSON.stringify(value);
        if (json === undefined) throw new Error(`${what} cannot be sent: it is not a JSON value.`);
        GameFuseP2PSession.limit(json, what);
        return json;
    }

    // ---- host only -------------------------------------------------------------------------

    hostOnly(what) {
        if (!this.isHost) throw Object.assign(new Error(`Only the host can ${what}. Check session.isHost first.`), { code: "not_host" });
    }

    // Replaces the whole state.
    setState(state) {
        this.hostOnly("set the state");
        if (!GameFuseP2PSession.isObject(state)) throw new Error("session.setState: the state must be an object, for example { score: 0 }.");
        const json = GameFuseP2PSession.json(state, "session.setState: the state");
        if (this.closed) return;
        state = JSON.parse(json); // a copy: the game changing its own object later does not change the state
        this.state = state;
        this.stateBytesAtMost = GameFuseP2PSession.bytes(json, GameFuseP2PSession.MESSAGE_MAX_BYTES);
        this.version += 1;
        this.link.sendToAll(["s", this.version, state]);
        this.emit("state", state, null);
    }

    // Changes part of the state. The patch is a JSON merge patch: objects merge key by key,
    // null removes a key, anything else (arrays included) replaces what was there.
    updateState(patch) {
        this.hostOnly("change the state");
        if (!GameFuseP2PSession.isObject(patch)) throw new Error("session.updateState: the patch must be an object, for example { score: { red: 1 } }.");
        const json = GameFuseP2PSession.json(patch, "session.updateState: the patch");
        patch = JSON.parse(json);
        const state = GameFuseP2PSession.mergePatch(this.state, patch);
        // A patch adds at most its own size to the state, so the whole state is only written out
        // and measured when it could have come near the limit.
        let atMost = this.stateBytesAtMost + GameFuseP2PSession.bytes(json, GameFuseP2PSession.MESSAGE_MAX_BYTES);
        if (atMost > GameFuseP2PSession.MESSAGE_MAX_BYTES) {
            atMost = GameFuseP2PSession.limit(JSON.stringify(state), "session.updateState: the whole state after this change");
        }
        if (this.closed) return;
        this.state = state;
        this.stateBytesAtMost = atMost;
        this.version += 1;
        this.link.sendToAll(["d", this.version, patch]);
        this.emit("state", state, patch);
    }

    // Nobody else may join. Returns a promise for when GameFuse has done it.
    lock() {
        this.hostOnly("lock the room");
        return GameFuseP2PSession.quiet(this.closed ? Promise.resolve() : this.link.lock());
    }

    // Removes a player; they get 'closed' ('kicked', reason).
    kick(playerId, reason) {
        this.hostOnly("kick a player");
        if (playerId === this.me.id) throw new Error("session.kick: the host cannot kick itself. Use session.leave().");
        return GameFuseP2PSession.quiet(this.closed ? Promise.resolve() : this.link.kick(playerId, reason === undefined ? "" : String(reason)));
    }

    // Ends the match for everyone and saves the results to the game round:
    // session.end({ results: [{ userId, score, place, metadata }], metadata })
    end({ results, metadata } = {}) {
        this.hostOnly("end the match");
        if (results !== undefined && !Array.isArray(results)) throw new Error("session.end: results must be a list, for example [{ userId: 12, score: 3, place: 1 }].");
        return GameFuseP2PSession.quiet(this.closed ? Promise.resolve() : this.link.end({ results, metadata }));
    }

    // The promise still rejects for a game that awaits it, but a game that does not is not stopped by it.
    static quiet(promise) {
        promise.catch(() => {});
        return promise;
    }

    // Leaves on purpose. If this player was the host, another player becomes the host.
    leave() {
        if (this.closed) return;
        this.link.leave();
        this.close("left");
    }

    // ---- what the link tells the session ------------------------------------------------------

    // The player list changed.
    linkPlayers(players) {
        if (this.closed) return;
        players = players.map(({ id, name, seat, connected, options }) => ({ id, name, seat, connected: connected === true, options: options ?? {} }));
        if (JSON.stringify(players) === JSON.stringify(this.players)) return;
        this.players = players;
        if (players.length > 1) this.settled();
        this.emit("players", players);
    }

    // Who the host is: when it is first known and whenever it changes.
    linkHost(hostId) {
        if (this.closed || hostId === this.hostId) return;
        const before = this.hostId;
        this.hostId = hostId;
        if (this.isHost) {
            this.connected = true;
            this.started = true;
            if (before !== null) {
                // The host changed to me: my copy of the state is now the state.
                this.version += 1;
                this.link.sendToAll(["s", this.version, this.state]);
            }
            const waiting = this.waitingFrames;
            this.waitingFrames = [];
            for (const frame of waiting) this.hostReceives(this.me.id, frame);
        } else if (before !== null && before === this.me?.id) {
            this.connected = false; // no longer the host: a client again, until the link says it is connected
        }
        this.emit("host", this.host ?? { id: hostId, name: null, seat: null, connected: true, options: {} }, this.isHost);
    }

    // A client: the way to the host is open (again). Also called when this player becomes the host.
    linkUp() {
        if (this.closed) return;
        this.connected = true;
        this.started = true;
        const waiting = this.waitingFrames;
        this.waitingFrames = [];
        if (!this.isHost) for (const frame of waiting) this.link.sendToHost(frame);
        if (this.reconnecting) {
            this.reconnecting = false;
            this.emit("reconnected");
        }
    }

    // Lost the connection to the multiplayer server.
    linkDown() {
        if (this.closed) return;
        if (!this.isHost) this.connected = false;
        if (!this.reconnecting) {
            this.reconnecting = true;
            this.emit("reconnecting");
        }
    }

    // The host: this player can now be sent to. They get the whole state.
    linkPeerUp(playerId) {
        if (this.closed || !this.isHost) return;
        this.link.sendToPlayer(playerId, ["s", this.version, this.state]);
    }

    linkRound(round) {
        if (this.closed || !round || JSON.stringify(round) === JSON.stringify(this.round)) return;
        this.round = round;
        this.emit("round", round);
    }

    linkFrame(fromId, frame) {
        if (this.closed || !Array.isArray(frame)) return;
        if (this.isHost) {
            if (fromId !== this.me.id) this.hostReceives(fromId, frame);
        } else if (fromId === this.hostId) {
            this.clientReceives(frame);
        }
    }

    linkClosed(reason, detail) {
        this.close(reason, detail);
    }

    // ---- inside ------------------------------------------------------------------------------

    player(id) {
        return this.players.find((player) => player.id === id) ?? { id, name: null, seat: null, connected: false, options: {} };
    }

    // The host's side of a frame from a client (or from the host's own game).
    hostReceives(fromId, frame) {
        const mine = fromId === this.me.id;
        if (frame[0] === "m") {
            this.emit("message", frame[1], frame[2], this.player(fromId));
        } else if (frame[0] === "to") {
            if (frame[1] === this.me.id) this.emit("message", frame[2], frame[3], this.player(fromId));
            else if (frame[1] !== fromId) this.link.sendToPlayer(frame[1], ["m", fromId, frame[2], frame[3]]);
        } else if (frame[0] === "all") {
            this.link.sendToAll(["m", fromId, frame[1], frame[2]], fromId);
            if (!mine) this.emit("message", frame[1], frame[2], this.player(fromId));
        } else if (frame[0] === "resync") {
            if (!mine) this.link.sendToPlayer(fromId, ["s", this.version, this.state]);
        }
    }

    // A client's side of a frame from the host.
    clientReceives(frame) {
        if (frame[0] === "m") {
            this.emit("message", frame[2], frame[3], this.player(frame[1]));
        } else if (frame[0] === "s") {
            this.version = frame[1];
            this.state = frame[2];
            this.stateBytesAtMost = Infinity; // not measured here; measured if this player becomes the host
            this.emit("state", this.state, null);
        } else if (frame[0] === "d") {
            if (frame[1] !== this.version + 1) {
                // One was missed (or this one came twice): ask the host for the whole state, at most once a second.
                if (frame[1] > this.version + 1 && Date.now() - this.lastResync >= GameFuseP2PSession.RESYNC_MS) {
                    this.lastResync = Date.now();
                    this.link.sendToHost(["resync"]);
                }
                return;
            }
            this.stateBytesAtMost = Infinity;
            this.version = frame[1];
            this.state = GameFuseP2PSession.mergePatch(this.state, frame[2]);
            this.emit("state", this.state, frame[2]);
        } else if (frame[0] === "bye") {
            if (frame[1] === "ended" || frame[1] === "kicked") this.close(frame[1], frame[2] === null ? undefined : frame[2]);
        }
    }

    settled() {
        const settled = this.onSettled;
        this.onSettled = null;
        settled?.();
    }

    close(reason, detail) {
        if (this.closed) return;
        this.closed = true;
        this.reconnecting = false;
        this.connected = false;
        this.link.stop();
        this.settled();
        this.emit("closed", reason, detail);
    }

    static isObject(value) {
        return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    // JSON merge patch (RFC 7396). Returns the new value; `target` is not changed.
    static mergePatch(target, patch) {
        if (!GameFuseP2PSession.isObject(patch)) return patch;
        const result = GameFuseP2PSession.isObject(target) ? { ...target } : {};
        for (const key of Object.keys(patch)) {
            if (key === "__proto__") continue;
            if (patch[key] === null) delete result[key];
            else result[key] = GameFuseP2PSession.mergePatch(result[key], patch[key]);
        }
        return result;
    }
}

// ---- The link to the multiplayer server -----------------------------------------------------------
// The frames travel inside 'r' messages of a GameFuseRoom whose room code is GameFuse's built-in relay,
// which only forwards them.
// The multiplayer server says who the host is ('host'), makes the round ('round') and does lock, kick and end.

class GameFuseP2PRelayLink {
    constructor(session, room) {
        this.session = session;
        this.room = room;              // a GameFuseRoom
        this.connected = new Set();    // ids of the players connected at the last list
        this.stopped = false;
        this.hostKnown = new Promise((resolve) => { this.markHostKnown = resolve; });
    }

    start() {
        const { session, room } = this;
        session.code = room.code;
        session.me = room.me;
        room.on("players", (players) => {
            if (this.stopped) return;
            const before = this.connected;
            this.connected = new Set(players.filter((player) => player.connected).map((player) => player.id));
            session.linkPlayers(players);
            // The host gives the whole state to a player who has just joined or come back.
            for (const id of this.connected) {
                if (id !== session.me.id && !before.has(id)) session.linkPeerUp(id);
            }
        });
        room.on("message", (type, data) => {
            if (this.stopped || !data) return;
            if (type === "host") {
                session.linkHost(data.id);
                if (!room.reconnecting) session.linkUp();
                this.markHostKnown();
            } else if (type === "round") {
                session.linkRound({ multiplayerGameRoundId: data.multiplayerGameRoundId, gameRoundIds: data.gameRoundIds });
            } else if (type === "r") {
                session.linkFrame(data.from, data.f);
            }
        });
        room.on("reconnecting", () => { if (!this.stopped) session.linkDown(); });
        room.on("reconnected", () => { if (!this.stopped && session.hostId !== null) session.linkUp(); });
        room.on("closed", (reason, detail) => {
            this.markHostKnown();
            if (!this.stopped) session.linkClosed(reason === "error" ? "lost" : reason, detail);
        });
    }

    sendToHost(frame) {
        this.room.send("r", { to: this.session.hostId, f: frame });
    }

    sendToPlayer(playerId, frame) {
        if (this.connected.has(playerId)) this.room.send("r", { to: playerId, f: frame });
    }

    // One message to the multiplayer server whatever the number of players: it passes the frame on
    // to everyone else, but not to `exceptId` (the player a passed-on broadcast came from).
    sendToAll(frame, exceptId) {
        const message = { to: 0, f: frame };
        if (exceptId !== undefined && exceptId !== this.session.me.id) message.except = exceptId;
        this.room.send("r", message);
    }

    async lock() {
        this.room.send("lock", {});
    }

    async kick(playerId, reason) {
        this.room.send("kick", { id: playerId, reason });
    }

    async end({ results, metadata }) {
        this.room.send("end", { results, metadata });
    }

    leave() {
        this.room.leave();
    }

    stop() {
        this.stopped = true;
    }
}

// ---- The entry point --------------------------------------------------------------------------------

class GameFuseP2PMultiplayer {
    static get WAIT_SECONDS() { return 180; }
    static get RELAY_HOST_TIMEOUT_MS() { return 10000; }
    static get MAX_PLAYERS() { return 32; }

    static get NO_MATCH() { return "No one is online right now. Try again later."; }

    // gameId, gameToken: the same values the rest of the GameFuse SDK uses. Leave them out after
    //   GameFuse.setUpGame(...) has finished and the ones it was set up with are used.
    // apiUrl (optional, default https://gamefuse.co): only for pointing at another GameFuse.
    // waitSeconds (default 180): a joinQueue session that is still alone after this long closes with 'no_match'.
    // autoReconnect (default true), fetch, WebSocket, localStorage, sessionStorage: as in GameFuseMultiplayer.
    // Anything else is ignored. That includes iceServers and RTCPeerConnection, which older versions took
    //   for connecting players straight to each other: game code that still passes them keeps working.
    constructor({ apiUrl, gameId, gameToken, waitSeconds = GameFuseP2PMultiplayer.WAIT_SECONDS, autoReconnect = true, fetch, WebSocket, localStorage, sessionStorage } = {}) {
        const Multiplayer = GameFuseP2PMultiplayer.multiplayerClass();
        try {
            // Signing in, guests and the connection to the multiplayer server are the multiplayer client's.
            this.multiplayer = new Multiplayer({ apiUrl, gameId, gameToken, autoReconnect, fetch, WebSocket, localStorage, sessionStorage });
        } catch (error) {
            throw new Error(String(error?.message ?? error).replace(/GameFuseMultiplayer/g, "GameFuseP2PMultiplayer"));
        }
        this.apiUrl = this.multiplayer.apiUrl;
        this.gameId = this.multiplayer.gameId;
        this.gameToken = this.multiplayer.gameToken;
        this.fetch = this.multiplayer.fetch;
        this.waitSeconds = waitSeconds;
        this.queueJoin = null;         // a joinQueue that has not answered yet: { cancelled }
        this.waitingSession = null;    // a joinQueue session nobody else has joined yet
    }

    // gameFuseMultiplayer.js: a global in a browser (load it first), required in Node.
    static multiplayerClass() {
        if (typeof GameFuseMultiplayer !== "undefined") return GameFuseMultiplayer;
        if (typeof require === "function") return require("./gameFuseMultiplayer.js").GameFuseMultiplayer;
        throw new Error("GameFuseP2PMultiplayer needs gameFuseMultiplayer.js. Load it before gameFuseP2PMultiplayer.js, or use gameFuseFull.js, which has both.");
    }

    get token() { return this.multiplayer.token; }
    get isGuest() { return this.multiplayer.isGuest; }

    // Plays as a guest. The first call makes a guest player; later calls (and later
    // visits from this browser) reuse it, so a guest keeps their scores.
    async signInAsGuest() {
        await this.multiplayer.signInAsGuest();
    }

    // Plays as a signed-in player: pass the authentication token GameFuse gave them.
    // With no argument, uses the player signed in with GameFuse.signIn (GameFuseUser.CurrentUser).
    useToken(authenticationToken) {
        try {
            this.multiplayer.useToken(authenticationToken);
        } catch (error) {
            throw new Error(String(error?.message ?? error).replace(/mp\./g, "p2p."));
        }
    }

    // Joins the oldest waiting room of this queue with the same clientVersion and maxPlayers, or opens
    // one and waits in it as the host. Resolves with the session as soon as you are in the room; the
    // 'players' event says when the others arrive.
    // { maxPlayers (2 to 32, default 2), clientVersion, options (what the other players see on you) }
    // Rejects with error.code: 'cancelled' after p2p.leaveQueue(), or a reason GameFuse gave
    // ('not_enabled', 'wrong_setup', 'country_not_allowed', 'busy', 'no_match').
    async joinQueue(queue, { maxPlayers = 2, clientVersion, options = {} } = {}) {
        if (typeof queue !== "string" || queue === "") throw new Error("p2p.joinQueue: the queue name must be a non-empty string, for example p2p.joinQueue(\"1v1\").");
        const joining = { cancelled: false };
        this.queueJoin = joining;
        const cancelled = () => Object.assign(new Error("You left the queue."), { code: "cancelled" });
        try {
            // The size is part of the version, so only rooms of the same size match.
            const session = await this.join(joining, () => this.multiplayer.joinQueue(queue, { ...options, maxPlayers, clientVersion: `${clientVersion ?? ""}#${maxPlayers}` }), { maxPlayers, options });
            if (joining.cancelled) {
                session.leave();
                throw cancelled();
            }
            if (!session.closed && session.players.length < 2) {
                this.waitingSession = session;
                // Still alone after waitSeconds: leave, and tell the game nobody is online.
                const timer = this.waitSeconds > 0 && Number.isFinite(this.waitSeconds) ? setTimeout(() => {
                    if (session.closed || session.players.length > 1) return;
                    session.link.leave();
                    session.close("no_match", GameFuseP2PMultiplayer.NO_MATCH);
                }, this.waitSeconds * 1000) : null;
                session.onSettled = () => {
                    clearTimeout(timer);
                    if (this.waitingSession === session) this.waitingSession = null;
                };
            }
            return session;
        } catch (error) {
            if (joining.cancelled && error?.code !== "cancelled") throw cancelled();
            throw error;
        } finally {
            if (this.queueJoin === joining) this.queueJoin = null;
        }
    }

    // Stops waiting: a joinQueue that has not answered yet rejects with code 'cancelled', and a
    // joinQueue session that nobody else has joined yet closes with 'left'.
    leaveQueue() {
        if (this.queueJoin) {
            this.queueJoin.cancelled = true;
            this.multiplayer.leaveQueue();
        }
        this.waitingSession?.leave();
    }

    // Opens a private room with this player as the host. Share session.code so friends can joinRoom(code).
    // { maxPlayers (2 to 32, default 2), options }
    createRoom({ maxPlayers = 2, options = {} } = {}) {
        return this.join(null, () => this.multiplayer.createRoom({ ...options, maxPlayers }), { maxPlayers, options });
    }

    // Joins a friend's room by its code. Rejects with error.code 'not_found' or 'full'.
    joinRoom(code, { options = {} } = {}) {
        return this.join(null, () => this.multiplayer.joinRoom(code, options), { options });
    }

    // ---- inside ------------------------------------------------------------------------

    // How the game is set up: { enabled, kind, transport: 'relay' | null, max_players, ... }.
    // Throws unless the game is set to P2P Multiplayer (transport 'relay').
    async config() {
        if (!this.token) {
            throw new Error("Sign in before joining: call `await p2p.signInAsGuest()` or `p2p.useToken(authenticationToken)`.");
        }
        let answer = await this.api("GET", "/config");
        if (answer.status === 401 && this.isGuest) {
            // The saved guest no longer exists (the game's players were reset?). Make a new one and try once more.
            this.multiplayer.localStorage.removeItem(this.multiplayer.guestKey);
            await this.signInAsGuest();
            answer = await this.api("GET", "/config");
        }
        if (!answer.ok) throw GameFuseP2PMultiplayer.error(answer, `GameFuse refused to say how this game's multiplayer is set up (${answer.status}).`);
        const config = answer.body;
        if (config.transport === null || config.transport === undefined) {
            if (!config.enabled) {
                throw Object.assign(new Error("Multiplayer is not turned on for this game. Turn it on in the GameFuse dashboard, on the game's Multiplayer tab."), { code: "not_enabled" });
            }
            throw Object.assign(new Error("This game is not set up for P2P Multiplayer. Choose P2P Multiplayer on the game's Multiplayer tab, or use GameFuseMultiplayer for room code on GameFuse's servers."), { code: "wrong_setup" });
        }
        if (config.transport !== "relay") {
            // GameFuse only answers 'relay'. Anything else is a way of connecting this SDK does not have: nothing is tried.
            throw Object.assign(new Error(`GameFuse says this game's P2P Multiplayer connects players by "${config.transport}", which this version of the GameFuse SDK cannot do. Open the game's Multiplayer tab and choose P2P Multiplayer again, or update the SDK.`), { code: "wrong_setup" });
        }
        return config;
    }

    // joinRoom: the multiplayer client's call that gets this player into the room.
    async join(joining, joinRoom, { maxPlayers, options }) {
        if (!GameFuseP2PSession.isObject(options)) throw new Error("The join options must be an object, for example { options: { skin: \"red\" } }.");
        const most = GameFuseP2PMultiplayer.MAX_PLAYERS;
        if (maxPlayers !== undefined && !(Number.isInteger(maxPlayers) && maxPlayers >= 2 && maxPlayers <= most)) {
            throw new Error(`maxPlayers must be a whole number from 2 to ${most}.`);
        }
        await this.config(); // asked on every join, so a change on the Multiplayer tab is picked up by the next match
        if (joining?.cancelled) throw Object.assign(new Error("You left the queue."), { code: "cancelled" });
        return this.joinRelay(joinRoom);
    }

    async joinRelay(joinRoom) {
        let room;
        try {
            room = await joinRoom();
        } catch (error) {
            // The multiplayer server gives a reason word for some refusals only.
            if (error && error.code === undefined) {
                if (error.status === 404) error.code = "not_found";
                else if (error.status === 409 && /full|no longer taking/.test(error.message)) error.code = "full";
                else if (error.status === 403 && /not turned on/.test(error.message)) error.code = "not_enabled";
            }
            throw error;
        }
        const session = new GameFuseP2PSession("relay");
        const link = new GameFuseP2PRelayLink(session, room);
        session.link = link;
        link.start();
        // The relay says who the host is as soon as this player is in, or turns them away when the room is full.
        let timer;
        await Promise.race([link.hostKnown, new Promise((resolve) => { timer = setTimeout(resolve, GameFuseP2PMultiplayer.RELAY_HOST_TIMEOUT_MS); })]);
        clearTimeout(timer);
        if (session.closed) {
            const [reason, detail] = session.unheard.closed ?? [];
            if (reason === "kicked" && detail === "full") throw Object.assign(new Error("That room is full or is no longer taking players."), { code: "full" });
            throw Object.assign(new Error(detail || "The room closed as you joined it."), { code: reason });
        }
        return session;
    }

    // One call to /api/v3/p2p as the signed-in player. Returns { ok, status, body }; only a failure to connect throws.
    async api(method, path, body) {
        const url = `${this.apiUrl}/api/v3/p2p${path}`;
        let response;
        try {
            response = await this.fetch(url, {
                method,
                headers: { "Content-Type": "application/json", "authentication-token": this.token },
                body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
            });
        } catch {
            throw new Error(`Could not reach ${new URL(url).origin}. Check your connection, and that the address is right.`);
        }
        const parsed = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, body: parsed ?? {} };
    }

    // error.code: the reason word GameFuse gave ('not_enabled', 'wrong_setup', 'country_not_allowed'),
    // or 'busy' when it is taking too many calls.
    static error(answer, fallback) {
        const code = answer.body.reason ?? (answer.status === 429 ? "busy" : undefined);
        return Object.assign(new Error(answer.body.error ?? fallback), { code, status: answer.status });
    }
}

// Node / bundlers: require('./gameFuseP2PMultiplayer.js') or import { GameFuseP2PMultiplayer } from it.
// In a browser <script> tag the classes above are globals, like the rest of the SDK.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        GameFuseP2PMultiplayer,
        GameFuseP2PSession,
        GameFuseP2PRelayLink,
    };
}
