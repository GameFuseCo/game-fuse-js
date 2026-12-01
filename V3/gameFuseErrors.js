// V3
// GameFuse Errors: sends your game's errors, exceptions and crashes to the Errors tab of your game
// on the GameFuse dashboard.
//
//   <script src="gameFuseErrors.js"></script>   (after gameFuse.js; also included in gameFuseFull.js / .min.js)
//
//   GameFuse.catchErrors();                                  // one line, at start (before or after setUpGame)
//   GameFuse.catchErrors({ release: "1.0.3", captureConsoleErrors: true });
//   GameFuse.sendError(error, { scene: "Level2" });          // send one yourself (needs setUpGame)
//
// Every event is saved to localStorage (gamefuse_errors_<gameId>) first and sent in a batch about
// 2 seconds later, to POST https://gamefuse.co/api/v3/errors. What could not be sent (offline, the
// page closed) is sent the next time catchErrors() runs, marked from_last_session.
// Nothing here ever throws into your game, and errors in sending are never reported.
// In Node: const { GameFuseErrors } = require('./V3/gameFuseErrors.js') (or import it).

class GameFuseErrors {
    static SDK = "game-fuse-js 3.1.0";
    static DEFAULT_API_URL = "https://gamefuse.co";
    static MAX_QUEUE = 50;        // events kept in the saved queue (the oldest are dropped)
    static MAX_BATCH = 25;        // events per request
    static BATCH_MS = 2000;       // wait this long after an event before sending
    static PER_MINUTE = 30;       // events a minute from this player
    static SAME_PER_MINUTE = 5;   // events a minute with the same type + message
    static WAIT_FOR_GAME_MS = 1000; // how often to look for the game id/token before setUpGame has finished

    // The one GameFuse.catchErrors() and GameFuse.sendError() use.
    static get shared() {
        if (!this._shared) this._shared = new GameFuseErrors();
        return this._shared;
    }

    static catchErrors(options = {}) {
        try {
            return GameFuseErrors.shared.start(options);
        } catch {
            return undefined;
        }
    }

    static sendError(errorOrMessage, context = undefined) {
        try {
            GameFuseErrors.shared.sendError(errorOrMessage, context);
        } catch { /* never break the game */ }
    }

    // All optional. release, captureConsoleErrors and apiUrl are the catchErrors() options; the rest
    // replace the built-in ones (for Node and tests):
    //   apiUrl (default https://gamefuse.co, or the one GameFuse.getBaseURL() points at)
    //   gameId, gameToken (default: the ones GameFuse.setUpGame set up), userId (default: the signed-in GameFuseUser)
    //   fetch, localStorage, window (where 'error' / 'unhandledrejection' are listened for), console,
    //   userAgent, url, now (a function returning ms), batchMs
    constructor(options = {}) {
        this.options = {};
        this.started = false;
        this.stopped = false;      // a 401: the game id or token is wrong, so stop sending this session
        this.sending = false;
        this.again = false;        // an event came in while sending
        this.timer = null;
        this.pending = [];         // events from before the game id is known
        this.memoryQueues = {};    // the saved queue, where there is no localStorage
        this.adopted = {};         // game ids whose saved queue was already read this session
        this.sessionIds = new Set(); // ids of events made this session
        this.recent = [];          // times of recent events (flood limit)
        this.recentByKey = new Map();
        this.capturing = false;
        this.nextId = 0;
        this.configure(options);
    }

    configure(options = {}) {
        this.options = { ...this.options, ...options };
        this.fetch = this.options.fetch ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
        this.window = this.options.window ?? (typeof window !== "undefined" ? window : null);
        this.console = this.options.console ?? (typeof console !== "undefined" ? console : null);
        this.batchMs = this.options.batchMs ?? GameFuseErrors.BATCH_MS;
    }

    now() {
        return this.options.now ? this.options.now() : Date.now();
    }

    // ---- turning it on ----------------------------------------------------------------------------

    // Listens for uncaught errors and unhandled promise rejections, and sends what is left in the
    // queue from last time. Calling it again only changes the options.
    start(options = {}) {
        try {
            this.configure(options);
            if (this.started) return this;
            this.started = true;
            const target = this.window;
            if (target && typeof target.addEventListener === "function") {
                this.onError = (event) => this.captureWindowError(event);
                this.onRejection = (event) => this.captureRejection(event);
                target.addEventListener("error", this.onError);
                target.addEventListener("unhandledrejection", this.onRejection);
            }
            if (this.options.captureConsoleErrors) this.hookConsole();
            this.schedule(0); // send what is left from last time, once the game is known
        } catch { /* never break the game */ }
        return this;
    }

    // Stops listening (for tests, or to turn it off).
    stop() {
        try {
            if (this.window && this.onError) {
                this.window.removeEventListener("error", this.onError);
                this.window.removeEventListener("unhandledrejection", this.onRejection);
            }
            if (this.console && this.originalConsoleError) this.console.error = this.originalConsoleError;
            this.originalConsoleError = null;
            if (this.timer) clearTimeout(this.timer);
            this.timer = null;
            this.started = false;
        } catch { /* never break the game */ }
    }

    hookConsole() {
        const target = this.console;
        if (!target || this.originalConsoleError || typeof target.error !== "function") return;
        const original = target.error;
        this.originalConsoleError = original;
        const errors = this;
        target.error = function (...args) {
            try {
                errors.captureConsoleError(args);
            } catch { /* never break the game */ }
            return original.apply(this, args);
        };
    }

    // ---- capturing ----------------------------------------------------------------------------------

    sendError(errorOrMessage, context = undefined) {
        try {
            this.capture(this.describe(errorOrMessage), "error", true, context);
        } catch { /* never break the game */ }
    }

    captureWindowError(event) {
        try {
            if (!event) return;
            const described = event.error ? this.describe(event.error) : { message: String(event.message || "Unknown error") };
            if (!described.stack && event.filename) {
                described.stack = `at ${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}`;
            }
            this.capture(described, "exception", false);
        } catch { /* never break the game */ }
    }

    captureRejection(event) {
        try {
            const reason = event?.reason;
            const described = this.describe(reason);
            if (!this.isErrorLike(reason)) {
                described.type = "UnhandledRejection";
                described.message = `Unhandled promise rejection: ${described.message}`;
            }
            this.capture(described, "exception", false);
        } catch { /* never break the game */ }
    }

    captureConsoleError(args) {
        const error = args.find((arg) => this.isErrorLike(arg));
        const message = args.map((arg) => (this.isErrorLike(arg) ? `${arg.name || "Error"}: ${arg.message}` : this.text(arg))).join(" ");
        const described = error ? this.describe(error) : {};
        described.message = message || described.message || "console.error";
        this.capture(described, "error", false);
    }

    isErrorLike(value) {
        return !!value && typeof value === "object" && typeof value.message === "string" && ("stack" in value || "name" in value);
    }

    text(value) {
        if (typeof value === "string") return value;
        try {
            const json = JSON.stringify(value);
            if (json !== undefined) return json;
        } catch { /* a cycle: fall through */ }
        return String(value);
    }

    // { type, message, stack } from an Error, a string or anything else.
    describe(value) {
        if (this.isErrorLike(value)) {
            const type = value.name || value.constructor?.name || "Error";
            return { type, message: value.message || type, stack: typeof value.stack === "string" ? value.stack : undefined };
        }
        return { message: value === undefined ? "Unknown error" : this.text(value) };
    }

    // Builds the event, applies the flood limits, saves it, and sends it soon.
    capture(described, level, handled, context = undefined) {
        if (this.capturing || this.stopped) return; // no loops
        this.capturing = true;
        try {
            const event = this.buildEvent(described, level, handled, context);
            if (!this.allowed(event)) return;
            event._id = `${this.now().toString(36)}-${(this.nextId++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            this.sessionIds.add(event._id);
            const credentials = this.credentials();
            if (credentials) {
                this.adopt(credentials.gameId);
                this.saveQueue(credentials.gameId, [...this.loadQueue(credentials.gameId), event]);
            } else {
                this.pending.push(event);
                if (this.pending.length > GameFuseErrors.MAX_QUEUE) this.pending.splice(0, this.pending.length - GameFuseErrors.MAX_QUEUE);
            }
            this.schedule(this.batchMs);
        } catch {
            /* never break the game */
        } finally {
            this.capturing = false;
        }
    }

    buildEvent(described, level, handled, context) {
        const cut = (value, max) => (typeof value === "string" && value.length > max ? value.slice(0, max) : value);
        const agent = this.userAgent();
        const event = {
            level,
            type: cut(described.type, 200),
            message: cut(described.message || "Unknown error", 1000),
            stack: cut(described.stack, 16000),
            handled,
            platform: "js",
            sdk: GameFuseErrors.SDK,
            release: this.options.release !== undefined && this.options.release !== null ? String(this.options.release) : undefined,
            os: cut(GameFuseErrors.osFrom(agent), 200),
            device: cut(GameFuseErrors.deviceFrom(agent), 200),
            user_id: this.userId(),
            occurred_at: new Date(this.now()).toISOString(),
            from_last_session: false,
            context: this.buildContext(context),
        };
        for (const key of Object.keys(event)) if (event[key] === undefined || event[key] === null) delete event[key];
        return event;
    }

    buildContext(extra) {
        const context = {};
        const url = this.pageUrl();
        if (url) context.url = url;
        if (extra !== undefined && extra !== null) {
            if (typeof extra === "object" && !Array.isArray(extra)) Object.assign(context, extra);
            else context.details = extra;
        }
        try {
            const json = JSON.stringify(context);
            if (json.length <= 4096) return JSON.parse(json);
        } catch { /* not JSON: keep only the url */ }
        return url ? { url } : undefined;
    }

    // At most PER_MINUTE events a minute, and SAME_PER_MINUTE with the same type + message.
    allowed(event) {
        const now = this.now();
        const since = now - 60000;
        this.recent = this.recent.filter((t) => t > since);
        if (this.recent.length >= GameFuseErrors.PER_MINUTE) return false;
        const key = `${event.type ?? ""}\n${event.message}`;
        const times = (this.recentByKey.get(key) ?? []).filter((t) => t > since);
        if (times.length >= GameFuseErrors.SAME_PER_MINUTE) {
            this.recentByKey.set(key, times);
            return false;
        }
        times.push(now);
        this.recentByKey.set(key, times);
        this.recent.push(now);
        if (this.recentByKey.size > 200) {
            for (const [k, list] of this.recentByKey) if (!list.some((t) => t > since)) this.recentByKey.delete(k);
        }
        return true;
    }

    // ---- what the event says about the player ----------------------------------------------------------

    userAgent() {
        if (this.options.userAgent !== undefined) return this.options.userAgent;
        try {
            return typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
        } catch {
            return "";
        }
    }

    pageUrl() {
        if (this.options.url !== undefined) return this.options.url;
        try {
            return typeof location !== "undefined" && location.href ? String(location.href) : undefined;
        } catch {
            return undefined;
        }
    }

    userId() {
        if (this.options.userId !== undefined) return this.options.userId;
        try {
            if (typeof GameFuseUser === "undefined") return undefined;
            const user = GameFuseUser.CurrentUser;
            const id = parseInt(user?.getID?.(), 10);
            return user?.signedIn && Number.isFinite(id) && id > 0 ? id : undefined;
        } catch {
            return undefined;
        }
    }

    static osFrom(ua) {
        if (!ua) return undefined;
        let m;
        if ((m = ua.match(/Windows NT (\d+\.\d+)/))) {
            const names = { "10.0": "10", "6.3": "8.1", "6.2": "8", "6.1": "7" };
            return `Windows ${names[m[1]] ?? m[1]}`;
        }
        if ((m = ua.match(/(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/))) return `iOS ${m[1]}.${m[2]}`;
        if ((m = ua.match(/Android (\d+(?:\.\d+)?)/))) return `Android ${m[1]}`;
        if (/CrOS/.test(ua)) return "ChromeOS";
        if ((m = ua.match(/Mac OS X (\d+)[_.](\d+)/))) return `macOS ${m[1]}.${m[2]}`;
        if (/Linux/.test(ua)) return "Linux";
        if ((m = ua.match(/^Node\.js\/(\d+)/))) return "Node.js";
        return undefined;
    }

    static deviceFrom(ua) {
        if (!ua) return undefined;
        const patterns = [
            [/Edg(?:e|A|iOS)?\/(\d+)/, "Edge"],
            [/OPR\/(\d+)/, "Opera"],
            [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
            [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
            [/(?:Chrome|CriOS)\/(\d+)/, "Chrome"],
            [/Version\/(\d+)(?:\.\d+)*.*Safari\//, "Safari"],
            [/^Node\.js\/(\d+)/, "Node.js"],
        ];
        for (const [pattern, name] of patterns) {
            const m = ua.match(pattern);
            if (m) return `${name} ${m[1]}`;
        }
        return undefined;
    }

    // ---- the saved queue ------------------------------------------------------------------------------

    credentials() {
        let gameId = this.options.gameId;
        let gameToken = this.options.gameToken;
        try {
            if ((gameId === undefined || gameId === null || gameId === "") && typeof GameFuse !== "undefined") {
                gameId = GameFuse.getGameId();
                gameToken = GameFuse.getGameToken();
            }
        } catch { /* the SDK is not set up */ }
        if (gameId === undefined || gameId === null || gameId === "" || !gameToken) return null;
        return { gameId, gameToken };
    }

    storage() {
        if (this.options.localStorage !== undefined) return this.options.localStorage;
        try {
            if (typeof localStorage !== "undefined" && localStorage) return localStorage;
        } catch { /* storage is blocked */ }
        return null;
    }

    storageKey(gameId) {
        return `gamefuse_errors_${gameId}`;
    }

    loadQueue(gameId) {
        const storage = this.storage();
        if (storage) {
            try {
                const saved = JSON.parse(storage.getItem(this.storageKey(gameId)) || "[]");
                return Array.isArray(saved) ? saved.filter((e) => e && typeof e === "object") : [];
            } catch { /* not JSON, or blocked: use the copy in memory */ }
        }
        return [...(this.memoryQueues[gameId] ?? [])];
    }

    saveQueue(gameId, queue) {
        const kept = queue.slice(-GameFuseErrors.MAX_QUEUE);
        this.memoryQueues[gameId] = kept;
        const storage = this.storage();
        if (!storage) return;
        try {
            if (kept.length) storage.setItem(this.storageKey(gameId), JSON.stringify(kept));
            else storage.removeItem(this.storageKey(gameId));
        } catch { /* full or blocked: the copy in memory is still sent */ }
    }

    // The first time the game is known: marks what was saved last run as from_last_session and
    // adds the events that were waiting for the game id.
    adopt(gameId) {
        if (this.adopted[gameId]) return;
        this.adopted[gameId] = true;
        const queue = this.loadQueue(gameId).map((event) => {
            if (!this.sessionIds.has(event._id)) event.from_last_session = true;
            if (!event._id) event._id = `old-${(this.nextId++).toString(36)}`;
            return event;
        });
        this.saveQueue(gameId, [...queue, ...this.pending]);
        this.pending = [];
    }

    // ---- sending -----------------------------------------------------------------------------------------

    schedule(ms) {
        try {
            if (this.stopped) return;
            if (this.sending) {
                this.again = true;
                return;
            }
            if (this.timer) {
                if (ms > 0) return; // already coming
                clearTimeout(this.timer);
            }
            this.timer = setTimeout(() => {
                this.timer = null;
                this.flush();
            }, ms);
            this.timer?.unref?.(); // in Node, do not keep the process running for this
        } catch { /* never break the game */ }
    }

    errorsUrl() {
        let base = this.options.apiUrl;
        if (!base) {
            try {
                if (typeof GameFuse !== "undefined") base = GameFuse.getBaseURL();
            } catch { /* the SDK's environment is not set up: use the default */ }
        }
        if (typeof base !== "string" || !base) base = GameFuseErrors.DEFAULT_API_URL;
        base = base.replace(/\/+$/, "").replace(/\/api\/v\d+$/, "");
        return `${base}/api/v3/errors`;
    }

    // Sends the saved queue, 25 at a time. Resolves when done; never rejects.
    async flush() {
        if (this.sending || this.stopped) return;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        const credentials = this.credentials();
        if (!credentials) {
            // Before setUpGame has finished: look again soon, while there is something to send.
            if (this.pending.length || this.started) this.schedule(GameFuseErrors.WAIT_FOR_GAME_MS);
            return;
        }
        this.sending = true;
        this.again = false;
        try {
            const { gameId, gameToken } = credentials;
            this.adopt(gameId);
            const tried = new Set();
            for (;;) {
                const batch = this.loadQueue(gameId).filter((e) => !tried.has(e._id)).slice(0, GameFuseErrors.MAX_BATCH);
                if (!batch.length || !this.fetch) break;
                batch.forEach((e) => tried.add(e._id));
                const events = batch.map(({ _id, ...event }) => event);
                let status = 0;
                try {
                    const body = JSON.stringify({ game_id: gameId, game_token: gameToken, events });
                    const response = await this.fetch(this.errorsUrl(), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body,
                        keepalive: body.length < 60000, // lets it finish if the page is closing (browsers allow 64 KB)
                    });
                    status = response?.status ?? 0;
                    response?.body?.cancel?.().catch?.(() => {});
                } catch {
                    status = 0; // network error
                }
                const done = (status >= 200 && status < 300) || status === 400 || status === 401;
                if (!done) break; // 429, 5xx, network: keep them for the next event or the next start
                const sent = new Set(batch.map((e) => e._id));
                this.saveQueue(gameId, this.loadQueue(gameId).filter((e) => !sent.has(e._id)));
                if (status === 401) {
                    this.stopped = true;
                    break;
                }
            }
        } catch {
            /* never break the game */
        } finally {
            this.sending = false;
        }
        if (this.again && !this.stopped) {
            this.again = false;
            this.schedule(this.batchMs);
        }
    }
}

// Adds GameFuse.catchErrors() and GameFuse.sendError() to the rest of the SDK, when it is loaded.
try {
    if (typeof GameFuse !== "undefined") {
        GameFuse.catchErrors = (options) => GameFuseErrors.catchErrors(options);
        GameFuse.sendError = (errorOrMessage, context) => GameFuseErrors.sendError(errorOrMessage, context);
    }
} catch { /* never break the game */ }

// Node / bundlers: require('./gameFuseErrors.js') or import { GameFuseErrors } from it.
// In a browser <script> tag GameFuseErrors is a global, like the rest of the SDK.
if (typeof module !== "undefined" && module.exports) {
    module.exports = { GameFuseErrors };
}
