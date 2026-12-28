// V3
// GameFuse P2P Multiplayer: GameFuse matches the players and makes the game round; the players then
// send game data straight to each other. One player's game is the host, the others are clients that
// talk only to the host. No room code is uploaded and no multiplayer server runs the game.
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
// A game is set up one of two ways on its Multiplayer tab, and this client asks GameFuse which:
//   direct: players connect to each other with WebRTC data channels (RTCPeerConnection).
//   relay:  the same calls, but every message goes through the GameFuse multiplayer server, which only
//           passes it on. For players whose networks block direct connections.
// Game code is the same for both.
//
// It needs gameFuseMultiplayer.js (for signing in, and for the relay setup). Browsers have RTCPeerConnection.
// In Node: const { GameFuseP2PMultiplayer } = require('./V3/gameFuseP2PMultiplayer.js'), and for the direct
// setup `npm install node-datachannel` in your project (or pass { RTCPeerConnection } to the constructor).

// ---- A session ------------------------------------------------------------------------------
// What a game holds while it is in a match. The same for both setups: everything that differs
// (how frames travel, how the host is chosen) is in the link below it.
//
// Frames (each a JSON array):
//   client -> host   ["m", type, data]            a message for the host's game
//                    ["to", playerId, type, data] for one other player; the host passes it on
//                    ["all", type, data]          for everyone else
//                    ["resync"]                   "send me the whole state" (a change to it was missed)
//   host -> client   ["m", fromId, type, data]    a message
//                    ["p", players]               the player list (direct only)
//                    ["round", round]             the game round (direct only)
//                    ["s", version, state]        the whole state
//                    ["d", version, patch]        a change to the state (JSON merge patch)
//                    ["bye", reason, detail]      'ended' | 'kicked'

class GameFuseP2PSession {
    // One message, or the whole state, as JSON.
    static get MESSAGE_MAX_BYTES() { return 48 * 1024; }
    static get BUFFERED_MESSAGES_MAX() { return 200; }
    // A frame longer than this is dropped before it is read (a sender stays under 48 KB).
    static get FRAME_MAX_BYTES() { return 64 * 1024; }
    static get RESYNC_MS() { return 1000; }

    constructor(transport) {
        this.transport = transport;   // 'direct' | 'relay'
        this.code = null;             // the room's 6-character code
        this.me = null;               // { id, name, seat }
        this.players = [];            // [{ id, name, seat, connected, options }]
        this.state = {};              // the shared state; only the host changes it
        this.round = null;            // null | { multiplayerGameRoundId, gameRoundIds }
        this.closed = false;
        this.reconnecting = false;

        this.link = null;             // a GameFuseP2PDirectLink or a GameFuseP2PRelayLink
        this.hostId = null;
        this.version = 0;             // goes up by 1 with every change to the state
        this.stateBytesAtMost = 2;    // the state as JSON is no bigger than this ("{}" to start with)
        this.lastResync = 0;          // when this client last asked the host for the whole state
        this.connected = false;       // a client: the way to the host is open. The host: always.
        this.started = false;         // has been connected at least once
        this.waitingFrames = [];      // what a client sent before it was first connected
        this.onSettled = null;        // called once somebody else is in, or the session closes

        this.listeners = { players: [], host: [], message: [], state: [], round: [], reconnecting: [], reconnected: [], connect_failed: [], closed: [] };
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
    //         'connect_failed' (player): on the host only, direct only. This player is in the room but their
    //           game could not connect to the host's in 20 seconds (some networks block direct connections).
    //           It only tells: kicking them, or waiting, is the game's choice.
    //         'closed' (reason, detail) with reason 'ended' | 'kicked' | 'left' | 'lost' | 'no_match'
    // Returns a function that removes the listener.
    on(event, listener) {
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

    // The data is written as JSON once: that text is measured and is what goes out.
    sendMessage(call, kind, playerId, type, data) {
        if (typeof type !== "string" || type === "") {
            throw new Error(`session.${call}: the message type must be a non-empty string, for example session.send("move", { x: 1 }).`);
        }
        const typeJson = JSON.stringify(type);
        const dataJson = JSON.stringify(data) ?? "null";
        const text = kind === "to" ? `["to",${JSON.stringify(playerId) ?? "null"},${typeJson},${dataJson}]` : `["${kind}",${typeJson},${dataJson}]`;
        GameFuseP2PSession.limit(text, `session.${call}: this message`);
        if (this.closed) return;
        if (this.isHost) {
            const me = this.me.id;
            if (kind === "m" || (kind === "to" && playerId === me)) {
                // To the host's own game: a copy, as a client's message would arrive.
                this.emit("message", type, JSON.parse(dataJson), this.player(me));
            } else if (kind === "to") {
                this.link.sendToPlayer(playerId, ["m", me, type, data], `["m",${me},${typeJson},${dataJson}]`);
            } else {
                this.link.sendToAll(["m", me, type, data], undefined, `["m",${me},${typeJson},${dataJson}]`);
            }
            return;
        }
        const frame = kind === "to" ? ["to", playerId, type, data] : [kind, type, data];
        if (this.connected) return this.link.sendToHost(frame, text);
        // Not connected yet: kept and sent when the first connection opens. Lost the host: dropped.
        if (!this.started && this.waitingFrames.length < GameFuseP2PSession.BUFFERED_MESSAGES_MAX) this.waitingFrames.push(JSON.parse(text));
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
        this.link.sendToAll(["s", this.version, state], undefined, `["s",${this.version},${json}]`);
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
        this.link.sendToAll(["d", this.version, patch], undefined, `["d",${this.version},${json}]`);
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
        if (this.isHost && this.link.usesPlayerFrames) this.link.sendToAll(["p", players]);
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
            if (this.round && this.link.usesPlayerFrames) this.link.sendToAll(["round", GameFuseP2PSession.roundFrame(this.round)]);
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

    // Lost the host (or, on relay, the multiplayer server).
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
        if (this.link.usesPlayerFrames) {
            this.link.sendToPlayer(playerId, ["p", this.players]);
            this.link.sendToPlayer(playerId, ["round", GameFuseP2PSession.roundFrame(this.round)]);
        }
        this.link.sendToPlayer(playerId, ["s", this.version, this.state]);
    }

    // The host: this player is in the room, but their connection to the host has not opened.
    linkConnectFailed(playerId) {
        if (this.closed || !this.isHost) return;
        this.emit("connect_failed", this.player(playerId));
    }

    linkRound(round) {
        if (this.closed || !round || JSON.stringify(round) === JSON.stringify(this.round)) return;
        this.round = round;
        // Clients do not ask GameFuse anything while they are connected: the host tells them.
        if (this.isHost && this.link.usesPlayerFrames) this.link.sendToAll(["round", GameFuseP2PSession.roundFrame(round)]);
        this.emit("round", round);
    }

    // The round as it travels in a "round" frame (and as GameFuse gives it).
    static roundFrame(round) {
        return round ? { multiplayer_game_round_id: round.multiplayerGameRoundId, game_round_ids: round.gameRoundIds } : null;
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
        } else if (frame[0] === "p") {
            if (this.link.usesPlayerFrames && Array.isArray(frame[1])) this.linkPlayers(frame[1]);
        } else if (frame[0] === "round") {
            const round = frame[1];
            if (this.link.usesPlayerFrames && GameFuseP2PSession.isObject(round)) {
                this.linkRound({ multiplayerGameRoundId: round.multiplayer_game_round_id, gameRoundIds: round.game_round_ids });
            }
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

// ---- The direct link ----------------------------------------------------------------------------
// WebRTC data channels in a star: each client has one connection, to the host. The client offers,
// the host answers; offers and answers travel through GameFuse in the `sync` call, which is also
// how GameFuse is told who is connected and that a host is lost. A player calls it while connecting,
// while its room still takes players, and after a connection drops: once everyone is connected and
// the room is locked, nobody calls GameFuse until the match ends.

class GameFuseP2PDirectLink {
    static get GATHER_MS() { return 3000; }          // how long to wait for this side's addresses
    static get CONNECT_MS() { return 15000; }        // one try at connecting to the host
    static get CONNECT_TRIES() { return 3; }
    static get DISCONNECTED_MS() { return 5000; }    // a connection may be 'disconnected' this long
    static get LOST_MS() { return 30000; }           // how long to try to get back after losing the host
    static get GOODBYE_MS() { return 500; }          // a connection stays open this long after a 'bye' is sent on it
    static get CONNECT_FAILED_MS() { return 20000; } // the host: a player in the room this long and not connected is told to the game
    static get NO_CONNECTION() { return "Could not connect to the host. Some networks block direct connections."; }
    static get NO_MATCH() { return "No one is online right now. Try again later."; }

    // p2p: the GameFuseP2PMultiplayer. room: the room object GameFuse answered the join with.
    constructor(p2p, session, room, { PeerConnection, iceServers, sync, waitSeconds }) {
        this.usesPlayerFrames = true;
        this.p2p = p2p;
        this.session = session;
        this.roomId = room.id;
        this.room = null;
        this.firstRoom = room;
        this.PeerConnection = PeerConnection;
        this.iceServers = iceServers;
        this.times = { fast_ms: 1000, open_ms: 2000, idle_ms: 5000, ...(sync ?? {}) };
        this.waitSeconds = waitSeconds;      // a queue session alone this long closes with 'no_match'; null otherwise

        this.hosting = false;
        this.peers = new Map();    // the host: player id -> { id, pc, channel, open }
        this.connection = null;    // a client: { pc, channel, hostId, epoch, open, answered, timer }
        this.tries = 0;            // tries at connecting to this host, in a row
        this.lost = null;          // a client that lost the host: { at, epoch }
        this.outbox = [];          // signals to send with the next sync
        this.toldConnected = null; // the host: the list of connected players GameFuse last took (null: none yet)
        this.waitingFor = new Map(); // the host: player id -> { timer, told }, the players in the room who are not connected
        this.syncing = false;
        this.syncAgain = false;
        this.failingSince = null;
        this.stopped = false;
        this.leaving = false;
    }

    start() {
        const room = this.firstRoom;
        this.session.code = room.code;
        this.session.me = room.me;
        if (this.waitSeconds !== null) {
            this.waitTimer = setTimeout(() => {
                if (this.stopped || this.room.players.length > 1) return;
                this.leave();
                this.session.linkClosed("no_match", GameFuseP2PDirectLink.NO_MATCH);
            }, this.waitSeconds * 1000);
        }
        this.applyRoom(room);
        this.scheduleSync();
    }

    // ---- the room, as GameFuse last described it ---------------------------------------------

    applyRoom(room) {
        if (this.stopped || !room) return;
        if (room.status === "closed") return this.session.linkClosed("ended");
        const me = this.session.me.id;
        if (!room.players.some((player) => player.id === me)) return this.session.linkClosed("lost");
        this.room = room;
        if (room.round) {
            this.session.linkRound({ multiplayerGameRoundId: room.round.multiplayer_game_round_id, gameRoundIds: room.round.game_round_ids });
        }

        if (room.host_id === me) {
            if (!this.hosting) {
                // I am the host (from the start, or after a change): wait for the others' offers.
                this.dropConnection();
                this.hosting = true;
                this.toldConnected = null;
                this.lost = null;
                this.reportPlayers();
                this.session.linkHost(me);
                this.session.linkUp();
            } else {
                for (const id of [...this.peers.keys()]) {
                    if (!room.players.some((player) => player.id === id)) this.closePeer(id);
                }
                this.reportPlayers();
            }
            this.watchWaiting();
            return;
        }

        if (this.hosting) {
            // No longer the host: close every connection and carry on as a client.
            this.hosting = false;
            for (const id of [...this.peers.keys()]) this.closePeer(id);
            this.watchWaiting();
            this.tries = 0;
            this.loseHost(false);
        }
        const connection = this.connection;
        if (connection && (connection.hostId !== room.host_id || connection.epoch !== room.epoch)) {
            // The host changed under an open connection, or under a try at connecting.
            if (connection.open) this.loseHost(false);
            this.dropConnection();
            this.tries = 0;
        }
        this.reportPlayers();
        this.session.linkHost(room.host_id);
        if (!this.connection) this.connect();
    }

    // The host says who is connected; a client that is not connected goes by what GameFuse knows.
    reportPlayers() {
        if (!this.hosting && this.connection?.open) return; // the host's list (frame "p") is the one to use
        const me = this.session.me.id;
        this.session.linkPlayers(this.room.players.map((player) => ({
            id: player.id,
            name: player.name,
            seat: player.seat,
            connected: this.hosting ? player.id === me || this.peers.get(player.id)?.open === true : player.present === true,
            options: player.options,
        })));
    }

    // ---- sync: signals, who is connected, a lost host ---------------------------------------------

    // The host: the ids of the players whose connection to it is open, in order.
    connectedIds() {
        return [...this.peers.values()].filter((peer) => peer.open).map((peer) => peer.id).sort((a, b) => a - b);
    }

    // Whether there is anything to call GameFuse for.
    // A client: only while it has no open connection to the host.
    // The host: while the room still takes players, or a player in it is not connected, or GameFuse
    // has not yet taken the list of who is connected.
    needsSync() {
        if (this.outbox.length > 0) return true;
        if (!this.hosting) return !this.connection?.open;
        const me = this.session.me.id;
        if (this.room.status === "open") return true;
        if (this.room.players.some((player) => player.id !== me && this.peers.get(player.id)?.open !== true)) return true;
        return this.toldConnected !== this.connectedIds().join(",");
    }

    interval() {
        if (!this.hosting) return this.times.fast_ms;
        // A host with a player on their way in answers them quickly.
        const me = this.session.me.id;
        if (this.room.players.some((player) => player.id !== me && player.present && this.peers.get(player.id)?.open !== true)) return this.times.fast_ms;
        return this.times.open_ms;
    }

    scheduleSync() {
        clearTimeout(this.syncTimer);
        if (!this.stopped && this.needsSync()) this.syncTimer = setTimeout(() => this.sync(), this.interval());
    }

    syncNow() {
        if (this.syncing) {
            this.syncAgain = true;
            return;
        }
        clearTimeout(this.syncTimer);
        this.sync();
    }

    signal(to, data) {
        this.outbox.push({ to, data });
        this.syncNow();
    }

    async sync() {
        if (this.stopped || this.syncing) return;
        this.syncing = true;
        this.syncAgain = false;
        const signals = this.outbox.splice(0, 10);
        const body = {};
        if (signals.length > 0) body.signals = signals;
        const connected = this.hosting ? this.connectedIds() : null;
        if (connected) body.connected = connected;
        if (!this.hosting && this.lost && this.lost.epoch === this.room.epoch) {
            body.host_lost = true;
            body.epoch = this.lost.epoch;
        }
        let answer = null;
        try {
            answer = await this.p2p.api("POST", `/rooms/${this.roomId}/sync`, body);
        } catch { /* could not reach GameFuse: try again below */ }
        this.syncing = false;
        if (this.stopped) return;

        let failed = false;
        if (answer?.ok) {
            this.failingSince = null;
            if (connected && this.hosting) this.toldConnected = connected.join(",");
            this.applyRoom(answer.body.room);
            for (const signal of answer.body.signals ?? []) {
                if (!this.stopped) this.receiveSignal(signal);
            }
        } else if (answer && answer.status === 404) {
            // No longer in the room. A room that is closed was ended by the host.
            const room = answer.body.room;
            if (room?.status === "closed" && room.close_reason === "ended") return this.session.linkClosed("ended");
            // A kicked player is told why in a 'bye' on the connection. GameFuse can say they are out
            // just before it arrives, so an open connection gets a moment to deliver it.
            if (!this.connection?.open) return this.session.linkClosed("lost");
            this.goneTimer ??= setTimeout(() => this.session.linkClosed("lost"), GameFuseP2PDirectLink.GOODBYE_MS * 2);
            return undefined;
        } else if (answer && answer.status >= 400 && answer.status < 500 && answer.status !== 429) {
            // GameFuse refuses this player (the game was disabled, the token is no longer good): trying again will not help.
            return this.session.linkClosed("lost", answer.body.error ?? `GameFuse refused this player (${answer.status}).`);
        } else {
            failed = true;
            this.outbox.unshift(...signals);
            this.failingSince ??= Date.now();
            if (Date.now() - this.failingSince > GameFuseP2PDirectLink.LOST_MS) return this.session.linkClosed("lost", "Lost the connection to GameFuse.");
        }
        if (this.stopped) return;
        if (!this.hosting && this.lost && Date.now() - this.lost.at > GameFuseP2PDirectLink.LOST_MS) {
            return this.session.linkClosed("lost", GameFuseP2PDirectLink.NO_CONNECTION);
        }
        if (!failed && (this.syncAgain || this.outbox.length > 0)) this.sync();
        else this.scheduleSync();
    }

    receiveSignal(signal) {
        const data = signal?.data;
        if (!data || data.epoch !== this.room.epoch) return; // from before a host change
        if (data.t === "offer") {
            if (this.hosting) this.answer(signal.from, data);
        } else if (data.t === "answer") {
            const connection = this.connection;
            if (!connection || connection.hostId !== signal.from || connection.answered) return;
            if (data.id !== undefined && data.id !== connection.offerId) return; // the answer to an older offer
            connection.answered = true;
            Promise.resolve()
                .then(() => connection.pc.setRemoteDescription({ type: "answer", sdp: data.sdp }))
                .catch(() => {}); // a bad answer: the try times out and the next one starts
        }
    }

    // Resolves when this side knows its addresses, or after 3 s with what it has.
    gathered(pc) {
        return new Promise((resolve) => {
            if (pc.iceGatheringState === "complete") return resolve();
            const timer = setTimeout(resolve, GameFuseP2PDirectLink.GATHER_MS);
            pc.onicegatheringstatechange = () => {
                if (pc.iceGatheringState !== "complete") return;
                clearTimeout(timer);
                resolve();
            };
        });
    }

    // ---- a client's connection to the host ---------------------------------------------------

    async connect() {
        this.dropConnection();
        if (!this.lost && this.tries >= GameFuseP2PDirectLink.CONNECT_TRIES) {
            return this.session.linkClosed("lost", GameFuseP2PDirectLink.NO_CONNECTION);
        }
        this.tries += 1;
        const connection = { hostId: this.room.host_id, epoch: this.room.epoch, open: false, answered: false, offerId: GameFuseP2PDirectLink.newId() };
        this.connection = connection;
        connection.timer = setTimeout(() => {
            if (this.connection === connection && !connection.open) this.connect();
        }, GameFuseP2PDirectLink.CONNECT_MS);
        try {
            const pc = new this.PeerConnection({ iceServers: this.iceServers });
            connection.pc = pc;
            const channel = pc.createDataChannel("gf"); // reliable and ordered, the defaults
            connection.channel = channel;
            channel.onopen = () => {
                if (this.connection !== connection || connection.open) return;
                connection.open = true;
                clearTimeout(connection.timer);
                this.tries = 0;
                this.lost = null;
                this.session.linkUp();
                this.scheduleSync(); // connected: this stops the calls to GameFuse
            };
            channel.onmessage = (event) => {
                if (this.connection === connection) this.session.linkFrame(connection.hostId, GameFuseP2PDirectLink.parse(event.data));
            };
            channel.onclose = () => this.connectionEnded(connection);
            pc.onconnectionstatechange = () => this.watch(pc, () => this.connectionEnded(connection));
            await pc.setLocalDescription(await pc.createOffer());
            await this.gathered(pc);
            if (this.connection !== connection || this.stopped) return;
            this.signal(connection.hostId, { t: "offer", sdp: pc.localDescription.sdp, epoch: connection.epoch, id: connection.offerId });
        } catch (error) {
            // Could not even make the offer: the timer above tries again.
            console.warn?.(`GameFuseP2PMultiplayer: could not start a connection to the host (${error?.message ?? error}).`);
        }
    }

    // Calls ended() when the connection has failed, or has been 'disconnected' for 5 s.
    watch(pc, ended) {
        clearTimeout(pc.gfDisconnectedTimer);
        if (pc.connectionState === "failed") ended();
        else if (pc.connectionState === "disconnected") {
            pc.gfDisconnectedTimer = setTimeout(() => { if (pc.connectionState === "disconnected") ended(); }, GameFuseP2PDirectLink.DISCONNECTED_MS);
        }
    }

    // The connection to the host closed and no 'bye' came first (a 'bye' closes the session).
    connectionEnded(connection) {
        if (this.stopped || this.connection !== connection || !connection.open) return;
        this.dropConnection();
        this.loseHost(true);
        this.syncNow(); // says the host is lost; the answer says who the host is now, and connect() follows
    }

    // report: the connection itself went (GameFuse is told, so it can change the host), as against
    // GameFuse saying that the host changed.
    loseHost(report) {
        if (!this.lost) this.lost = { at: Date.now(), epoch: report ? this.room.epoch : null };
        this.session.linkDown();
    }

    dropConnection() {
        const connection = this.connection;
        this.connection = null;
        if (!connection) return;
        clearTimeout(connection.timer);
        GameFuseP2PDirectLink.closePc(connection.pc, connection.channel);
    }

    // ---- the host's connections to the clients -------------------------------------------------

    async answer(fromId, data) {
        if (!this.room.players.some((player) => player.id === fromId) || fromId === this.session.me.id) return;
        this.closePeer(fromId); // a new offer replaces an older connection
        const peer = { id: fromId, pc: null, channel: null, open: false };
        this.peers.set(fromId, peer);
        try {
            const pc = new this.PeerConnection({ iceServers: this.iceServers });
            peer.pc = pc;
            pc.ondatachannel = (event) => {
                const channel = event.channel;
                if (channel.label !== "gf" || this.peers.get(fromId) !== peer) return;
                peer.channel = channel;
                const opened = () => {
                    if (this.peers.get(fromId) !== peer || peer.open) return;
                    peer.open = true;
                    this.watchWaiting();
                    this.reportPlayers();
                    this.session.linkPeerUp(fromId);
                    this.syncNow(); // GameFuse is told who is connected
                };
                channel.onopen = opened;
                channel.onmessage = (message) => {
                    if (this.peers.get(fromId) === peer) this.session.linkFrame(fromId, GameFuseP2PDirectLink.parse(message.data));
                };
                channel.onclose = () => this.peerEnded(peer);
                if (channel.readyState === "open") opened();
            };
            pc.onconnectionstatechange = () => this.watch(pc, () => this.peerEnded(peer));
            await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
            await pc.setLocalDescription(await pc.createAnswer());
            await this.gathered(pc);
            if (this.stopped || this.peers.get(fromId) !== peer) return;
            this.signal(fromId, { t: "answer", sdp: pc.localDescription.sdp, epoch: data.epoch, id: data.id });
        } catch (error) {
            console.warn?.(`GameFuseP2PMultiplayer: could not answer a player's connection (${error?.message ?? error}).`);
            if (this.peers.get(fromId) === peer) this.closePeer(fromId);
        }
    }

    peerEnded(peer) {
        if (this.stopped || this.peers.get(peer.id) !== peer) return;
        this.closePeer(peer.id);
        if (this.hosting) this.reportPlayers();
        this.watchWaiting();
        this.syncNow(); // the calls to GameFuse start again: it is how this player's new offer comes in
    }

    // The host: starts a 20 s clock for each player who is in the room and present but not connected,
    // and stops it when they connect, go, or are no longer present. When it runs out the game is told
    // ('connect_failed'), once: again only if they connected after that and are then stuck again.
    watchWaiting() {
        const me = this.session.me.id;
        const players = this.hosting && !this.stopped ? this.room.players : [];
        for (const [id, waiting] of [...this.waitingFor]) {
            const player = players.find((one) => one.id === id);
            const open = this.peers.get(id)?.open === true;
            if (player && !open && (player.present || waiting.told)) continue;
            clearTimeout(waiting.timer);
            this.waitingFor.delete(id);
        }
        for (const player of players) {
            if (player.id === me || !player.present || this.waitingFor.has(player.id) || this.peers.get(player.id)?.open === true) continue;
            const waiting = { told: false, timer: null };
            waiting.timer = setTimeout(() => {
                if (this.stopped || !this.hosting || this.waitingFor.get(player.id) !== waiting) return;
                waiting.told = true;
                this.session.linkConnectFailed(player.id);
            }, GameFuseP2PDirectLink.CONNECT_FAILED_MS);
            this.waitingFor.set(player.id, waiting);
        }
    }

    // later: leave the connection open a moment, so a 'bye' just sent on it arrives.
    closePeer(id, later = false) {
        const peer = this.peers.get(id);
        if (!peer) return;
        this.peers.delete(id);
        if (later) {
            GameFuseP2PDirectLink.silence(peer.pc, peer.channel);
            setTimeout(() => GameFuseP2PDirectLink.closePc(peer.pc, peer.channel), GameFuseP2PDirectLink.GOODBYE_MS);
        } else {
            GameFuseP2PDirectLink.closePc(peer.pc, peer.channel);
        }
    }

    static silence(pc, channel) {
        if (channel) channel.onopen = channel.onmessage = channel.onclose = null;
        if (pc) {
            clearTimeout(pc.gfDisconnectedTimer);
            pc.onconnectionstatechange = pc.onicegatheringstatechange = pc.ondatachannel = null;
        }
    }

    static closePc(pc, channel) {
        GameFuseP2PDirectLink.silence(pc, channel);
        try { channel?.close(); } catch { /* already closed */ }
        try { pc?.close(); } catch { /* already closed */ }
    }

    static newId() {
        return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    }

    // A frame's text as a value; null for one that is not JSON, or is over 64 KB (not read at all).
    static parse(data) {
        try {
            if (typeof data !== "string") return null;
            const most = GameFuseP2PSession.FRAME_MAX_BYTES;
            if (data.length > most || GameFuseP2PSession.bytes(data, most) > most) return null;
            return JSON.parse(data);
        } catch {
            return null;
        }
    }

    // ---- what the session asks of the link -----------------------------------------------------

    // text: the frame already written as JSON, when the caller has it.
    sendToHost(frame, text) {
        const connection = this.connection;
        if (connection?.open) this.sendOn(connection.channel, text ?? frame);
    }

    sendToPlayer(playerId, frame, text) {
        const peer = this.peers.get(playerId);
        if (peer?.open) this.sendOn(peer.channel, text ?? frame);
    }

    sendToAll(frame, exceptId, text) {
        text ??= JSON.stringify(frame);
        for (const peer of this.peers.values()) {
            if (peer.open && peer.id !== exceptId) this.sendOn(peer.channel, text);
        }
    }

    sendOn(channel, frame) {
        try {
            if (channel.readyState === "open") channel.send(typeof frame === "string" ? frame : JSON.stringify(frame));
        } catch { /* the channel is closing: its close is handled where it is watched */ }
    }

    async hostCall(action, body) {
        const answer = await this.p2p.api("POST", `/rooms/${this.roomId}/${action}`, body);
        if (!answer.ok) throw GameFuseP2PMultiplayer.error(answer, `GameFuse refused to ${action} (${answer.status}).`);
        return answer.body.room;
    }

    async lock() {
        this.applyRoom(await this.hostCall("lock"));
        this.scheduleSync();
    }

    // The player is told first, on the connection, so they hear 'kicked' and not a lost connection.
    async kick(playerId, reason) {
        this.sendToPlayer(playerId, ["bye", "kicked", reason]);
        this.closePeer(playerId, true);
        this.applyRoom(await this.hostCall("kick", { user_id: playerId }));
        this.scheduleSync();
    }

    // GameFuse first: the players are told 'ended' only once the results are saved. If the call
    // fails this throws and the session stays open, so the game can try again.

    async end({ results, metadata }) {
        await this.hostCall("end", {
            results: results?.map((result) => ({ user_id: result.userId, score: result.score, place: result.place, metadata: result.metadata })),
            metadata,
        });
        this.sendToAll(["bye", "ended", ""]);
        for (const id of [...this.peers.keys()]) this.closePeer(id, true);
        this.session.linkClosed("ended");
    }

    // Tells GameFuse first, so that players who then see the connection close find the new host at once.
    leave() {
        if (this.leaving) return;
        this.leaving = true;
        const close = () => this.closeConnections();
        this.stop();
        this.p2p.api("POST", `/rooms/${this.roomId}/leave`).then(close, close);
    }

    // Stops syncing and closes every connection, without telling anyone.
    stop() {
        this.stopped = true;
        clearTimeout(this.syncTimer);
        clearTimeout(this.waitTimer);
        clearTimeout(this.goneTimer);
        this.watchWaiting(); // stopped: this stops every clock
        if (!this.leaving) this.closeConnections();
    }

    closeConnections() {
        this.dropConnection();
        for (const id of [...this.peers.keys()]) this.closePeer(id);
    }
}

// ---- The relay link -------------------------------------------------------------------------------
// The same frames, inside 'r' messages of a GameFuseRoom whose room code is GameFuse's built-in relay.
// The multiplayer server says who the host is ('host'), makes the round ('round') and does lock, kick and end.

class GameFuseP2PRelayLink {
    constructor(session, room) {
        this.usesPlayerFrames = false; // the player list is the room's own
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

    // gameId, gameToken: the same values the rest of the GameFuse SDK uses. Leave them out after
    //   GameFuse.setUpGame(...) has finished and the ones it was set up with are used.
    // apiUrl (optional, default https://gamefuse.co): only for pointing at another GameFuse.
    // iceServers (optional): your own list for direct connections, for example with a TURN server.
    //   By default the list GameFuse gives is used.
    // RTCPeerConnection (optional): the class to make direct connections with, where there is no built-in one.
    // Once the players of a match are connected and its room is full or locked, nobody calls GameFuse
    //   until the host ends the match: game data only travels between the players.
    // waitSeconds (default 180): a joinQueue session that is still alone after this long closes with 'no_match'
    //   (direct; on relay the multiplayer server does this after 180 seconds).
    // autoReconnect (relay only, default true), fetch, WebSocket, localStorage, sessionStorage: as in GameFuseMultiplayer.
    constructor({ apiUrl, gameId, gameToken, iceServers, RTCPeerConnection, waitSeconds = GameFuseP2PMultiplayer.WAIT_SECONDS, autoReconnect = true, fetch, WebSocket, localStorage, sessionStorage } = {}) {
        const Multiplayer = GameFuseP2PMultiplayer.multiplayerClass();
        try {
            // Signing in, guests and the relay setup are the multiplayer client's.
            this.multiplayer = new Multiplayer({ apiUrl, gameId, gameToken, autoReconnect, fetch, WebSocket, localStorage, sessionStorage });
        } catch (error) {
            throw new Error(String(error?.message ?? error).replace(/GameFuseMultiplayer/g, "GameFuseP2PMultiplayer"));
        }
        this.apiUrl = this.multiplayer.apiUrl;
        this.gameId = this.multiplayer.gameId;
        this.gameToken = this.multiplayer.gameToken;
        this.fetch = this.multiplayer.fetch;
        this.iceServers = iceServers;
        this.RTCPeerConnection = RTCPeerConnection;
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
    // { maxPlayers (2 to 16, or 2 to 32 on relay; default 2), clientVersion, options (what the other players see on you) }
    // Rejects with error.code: 'cancelled' after p2p.leaveQueue(), 'no_direct' when this game is set to P2P
    // and there is no RTCPeerConnection here, or a reason GameFuse gave ('not_enabled', 'wrong_setup',
    // 'country_not_allowed', 'plan_limit', 'busy', 'no_match').
    async joinQueue(queue, { maxPlayers = 2, clientVersion, options = {} } = {}) {
        if (typeof queue !== "string" || queue === "") throw new Error("p2p.joinQueue: the queue name must be a non-empty string, for example p2p.joinQueue(\"1v1\").");
        const joining = { cancelled: false };
        this.queueJoin = joining;
        const cancelled = () => Object.assign(new Error("You left the queue."), { code: "cancelled" });
        try {
            const session = await this.join(joining, {
                direct: () => ["/queue", { queue, client_version: clientVersion === undefined ? undefined : String(clientVersion), max_players: maxPlayers, options }],
                relay: () => this.multiplayer.joinQueue(queue, { ...options, maxPlayers, clientVersion: `${clientVersion ?? ""}#${maxPlayers}` }),
            }, { maxPlayers, options });
            if (joining.cancelled) {
                session.leave();
                throw cancelled();
            }
            if (!session.closed && session.players.length < 2) {
                this.waitingSession = session;
                session.onSettled = () => { if (this.waitingSession === session) this.waitingSession = null; };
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
    // { maxPlayers (2 to 16, default 2), options }
    createRoom({ maxPlayers = 2, options = {} } = {}) {
        return this.join(null, {
            direct: () => ["/rooms", { max_players: maxPlayers, options }],
            relay: () => this.multiplayer.createRoom({ ...options, maxPlayers }),
        }, { maxPlayers, options });
    }

    // Joins a friend's room by its code. Rejects with error.code 'not_found' or 'full'.
    joinRoom(code, { options = {} } = {}) {
        return this.join(null, {
            direct: () => ["/rooms/join", { code, options }],
            relay: () => this.multiplayer.joinRoom(code, options),
        }, { options });
    }

    // ---- inside ------------------------------------------------------------------------

    // How the game is set up: { enabled, kind, transport: 'direct' | 'relay' | null, ice_servers, max_players, sync }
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
        if (config.transport !== "direct" && config.transport !== "relay") {
            if (!config.enabled) {
                throw Object.assign(new Error("Multiplayer is not turned on for this game. Turn it on in the GameFuse dashboard, on the game's Multiplayer tab."), { code: "not_enabled" });
            }
            throw Object.assign(new Error("This game is not set up for P2P Multiplayer. Choose P2P or relay on the game's Multiplayer tab, or use GameFuseMultiplayer for room code on GameFuse's servers."), { code: "wrong_setup" });
        }
        return config;
    }

    async join(joining, how, { maxPlayers, options }) {
        if (!GameFuseP2PSession.isObject(options)) throw new Error("The join options must be an object, for example { options: { skin: \"red\" } }.");
        const config = await this.config();
        if (joining?.cancelled) throw Object.assign(new Error("You left the queue."), { code: "cancelled" });
        const most = config.transport === "relay" ? 32 : config.max_players ?? 16;
        if (maxPlayers !== undefined && !(Number.isInteger(maxPlayers) && maxPlayers >= 2 && maxPlayers <= most)) {
            throw new Error(`maxPlayers must be a whole number from 2 to ${most}.`);
        }
        return config.transport === "relay" ? this.joinRelay(how.relay) : this.joinDirect(how.direct(), config, joining);
    }

    async joinDirect([path, body], config, joining) {
        const PeerConnection = await this.peerConnectionClass();
        const answer = await this.api("POST", path, body);
        if (!answer.ok) throw GameFuseP2PMultiplayer.error(answer, `GameFuse refused the join (${answer.status}).`);
        const room = answer.body.room;
        if (joining?.cancelled) {
            this.api("POST", `/rooms/${room.id}/leave`).catch(() => {});
            throw Object.assign(new Error("You left the queue."), { code: "cancelled" });
        }
        const session = new GameFuseP2PSession("direct");
        session.link = new GameFuseP2PDirectLink(this, session, room, {
            PeerConnection,
            iceServers: this.iceServers ?? config.ice_servers ?? [],
            sync: config.sync,
            waitSeconds: joining ? this.waitSeconds : null,
        });
        session.link.start();
        return session;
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

    // RTCPeerConnection: the one passed in, the browser's, or node-datachannel's in Node.
    async peerConnectionClass() {
        if (this.RTCPeerConnection) return this.RTCPeerConnection;
        if (typeof globalThis.RTCPeerConnection === "function") return globalThis.RTCPeerConnection;
        let looked = "";    // where node-datachannel was looked for and not found
        let broken = null;  // it was found, but loading it threw this
        if (typeof process !== "undefined" && process.versions?.node) {
            // The names are put together here so that a bundler for browsers does not go looking for them.
            const name = ["node-datachannel", "polyfill"].join("/");
            const take = (found) => { this.RTCPeerConnection = found.RTCPeerConnection ?? found.default?.RTCPeerConnection; };
            try {
                take(await import(name)); // from the SDK's own folder
            } catch (error) {
                // "Cannot find package 'node-datachannel'": not installed there. Anything else: it is there and did not load.
                const missing = /^(ERR_)?MODULE_NOT_FOUND$/.test(String(error?.code)) && /Cannot find (package|module) ["']node-datachannel/.test(String(error?.message));
                if (!missing) broken = error;
                // The SDK folder sits beside the app (it is not inside the app's node_modules): look from the app's folder too.
                let file = null;
                let appFolder = null;
                try {
                    appFolder = process.cwd();
                    const { createRequire } = await import(["node", "module"].join(":"));
                    const { pathToFileURL } = await import(["node", "url"].join(":"));
                    file = pathToFileURL(createRequire(pathToFileURL(`${appFolder}/`)).resolve(name)).href;
                } catch { /* not installed there either */ }
                if (file) {
                    try {
                        take(await import(file));
                    } catch (second) {
                        broken ??= second;
                    }
                }
                const sdkFolder = typeof __dirname === "string" ? __dirname : null;
                looked = ` It was looked for from the SDK's folder${sdkFolder ? ` (${sdkFolder})` : ""}${appFolder ? ` and from the folder the app was started in (${appFolder})` : ""}.`;
            }
        }
        if (!this.RTCPeerConnection && broken) {
            throw Object.assign(new Error(`GameFuseP2PMultiplayer found node-datachannel but could not load it: ${broken?.message ?? broken}. Run \`npm install node-datachannel\` again in your project, or pass { RTCPeerConnection } to the constructor. Or set the game to Relay for P2P on its Multiplayer tab, which needs none.`), { code: "no_direct" });
        }
        if (!this.RTCPeerConnection) {
            throw Object.assign(new Error(`GameFuseP2PMultiplayer needs RTCPeerConnection to connect players directly. Browsers have it. In Node, run \`npm install node-datachannel\` in your project, or pass { RTCPeerConnection } to the constructor. Or set the game to Relay for P2P on its Multiplayer tab, which needs none.${looked}`), { code: "no_direct" });
        }
        return this.RTCPeerConnection;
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

    // error.code: the reason word GameFuse gave ('not_enabled', 'wrong_setup', 'country_not_allowed', 'plan_limit',
    // 'not_found', 'full', 'not_host', 'not_in_room'), or 'busy' when it is taking too many calls.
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
        GameFuseP2PDirectLink,
        GameFuseP2PRelayLink,
    };
}
