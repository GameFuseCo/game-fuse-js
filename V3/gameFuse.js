// V3
class GameFuse {
    static request;

    constructor() {
        this.id = "";
        this.token = "";
        this.name = "";
        this.description = "";
        this.verboseLogging = false;
        this.authenticationCompleteCallback = undefined; // gets set via GameFuse.setAuthenticationCompleteCallback(callback);
        this.store = [];
        this.leaderboardEntries = [];
    }

    static get Instance() {
        if (!this._instance) {
            this._instance = new GameFuse();
        }
        return this._instance;
    }

    static getBaseURL() {
        if (this._baseUrl) return this._baseUrl;
        // ENV comes from an optional environment.js (used by this repo's own test pages). Most games don't have it.
        if (typeof ENV !== "undefined" && ENV?.baseUrl) return ENV.baseUrl;
        return "https://gamefuse.co/api/v3";
    }

    // Point the SDK at another GameFuse server (for example a local one while testing). Pass nothing to go back.
    static setBaseURL(baseUrl = undefined) {
        this._baseUrl = baseUrl ? String(baseUrl).replace(/\/+$/, "") : undefined;
    }

    static getGameId() {
        return this.Instance.id;
    }

    static getGameName() {
        return this.Instance.name;
    }

    static getGameDescription() {
        return this.Instance.description;
    }

    static getGameToken() {
        return this.Instance.token;
    }

    static getVerboseLogging() {
        return this.Instance.verboseLogging;
    }

    static getGameVariables() {
        return this.Instance.game_variables;
    }

    static setVerboseLogging(_verboseLogging) {
        this.Instance.verboseLogging = _verboseLogging;
    }

    // Sends the game's uncaught errors to the Errors tab on the GameFuse dashboard (needs gameFuseErrors.js,
    // which is in gameFuseFull.js / .min.js). Can be called before setUpGame has finished.
    static catchErrors(options = {}) {
        if (typeof GameFuseErrors !== "undefined") return GameFuseErrors.catchErrors(options);
    }

    // Sends one error (an Error or a message) yourself, with optional extra details. Needs setUpGame.
    static sendError(errorOrMessage, context = undefined) {
        if (typeof GameFuseErrors !== "undefined") GameFuseErrors.sendError(errorOrMessage, context);
    }

    static Log(log) {
        if (this.getVerboseLogging()) {
            console.log(`%c ${log}`, `color=green`);
        }
    }

    Log(log) {
        GameFuse.Log(log)
    }

    static setUpGame(gameId, token, callback = undefined, extraData={}) {
        this.Log(`GameFuse Setting Up Game: ${gameId}: ${token}`);
        return this.Instance.setUpGamePrivate(gameId, token, callback, extraData);
    }

    setUpGamePrivate(gameId, token, callback = undefined, extraData={}) {
        return this.setUpGameRoutine(gameId, token, callback, extraData);
    }

    async setUpGameRoutine(gameId, token, callback = undefined, extraData={}) {
        var body = `client_from_library=js&game_id=${gameId}&game_token=${token}`;
        if (extraData.seedStore == "seedStore") {
            body += "&seed_store=true";
        }
        this.Log(`GameFuse Setting Up Game Sending Request: ${GameFuse.getBaseURL()}/games/verify?${body}`);
        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/games/verify?${body}`);

        let requestIsOk = await GameFuseUtilities.requestIsOk(response)
        if (requestIsOk) {
            this.Log(`GameFuse Setting Up Game Received Request Success: ${gameId}: ${token}`);
            this.id = response.data.id.toString();
            this.name = response.data.name;
            this.description = response.data.description;
            this.token = response.data.token;
            this.game_variables = response.data.game_variables
            // Game files: where this game's files download from, and the key each download sends (gameFuseFiles.js).
            this.filesUrl = response.data.files_url;
            this.filesKey = response.data.files_key;
            this.downloadStoreItemsPrivate(callback);
        } else {
            this.Log(`GameFuse Setting Up Game Received Request Failure: ${gameId}: ${token}`);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has failed to set up!", callback, false);
        }
    }

    static fetchGameVariables(gameId, token, callback = undefined, extraData={}) {
        this.Instance.fetchGameVariablesPrivate(gameId, token, callback, extraData);
    }

    fetchGameVariablesPrivate(gameId, token, callback = undefined, extraData={}) {
        this.fetchGameVariablesRoutine(gameId, token, callback, extraData);
    }

    async fetchGameVariablesRoutine(gameId, token, callback = undefined, extraData={}) {
        var body = `game_id=${gameId}&game_token=${token}`;
        if (extraData.seedStore == "seedStore") {
            body += "&seed_store=true";
        }
        this.Log(`GameFuse Setting Up Game Sending Request: ${GameFuse.getBaseURL()}/games/fetch_game_variables?${body}`);
        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/games/fetch_game_variables?${body}`);

        if (GameFuseUtilities.RequestIsSuccessful(response)) {
            this.Log(`GameFuse Setting Up Game Received Request Success: ${gameId}: ${token}`);
            this.id = response.data.id.toString();
            this.name = response.data.name;
            this.description = response.data.description;
            this.token = response.data.token;
            this.game_variables = response.data.game_variables
            this.downloadStoreItemsPrivate(callback);
        } else {
            this.Log(`GameFuse Setting Up Game Received Request Failure: ${gameId}: ${token}`);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has failed to set up!", callback, false);
        }
    }

    downloadStoreItemsPrivate(callback = undefined) {
        this.downloadStoreItemsRoutine(callback);
    }

    async downloadStoreItemsRoutine(callback = undefined) {
        this.Log("GameFuse Downloading Store Items");
        const body = `game_id=${this.id}&game_token=${this.token}`;
        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/games/store_items?${body}`);

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
            this.Log("GameFuse Downloading Store Items Success");
            this.Log(response.data.store_items)
            this.store = response.data.store_items.map(storeItem => new GameFuseStoreItem(
                storeItem.name,
                storeItem.category,
                storeItem.description,
                parseInt(storeItem.cost),
                parseInt(storeItem.id),
                storeItem.icon_url
            ));
            
            // figure out if this is coming from oauth - if so, sign them in.
            let tempOauthTransferToken = typeof window !== "undefined" && window.location
                ? new URLSearchParams(window.location.search).get('temp_oauth_transfer_token')
                : null;
            if(tempOauthTransferToken){
                GameFuse.signIn(null, null, callback, tempOauthTransferToken);
            } else {
                GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has been set up!", callback, true);
            }
            
        } else {
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has failed to set up!", callback, false);
            this.Log("GameFuse Downloading Store Items Failed");
        }
    }

    static getStoreItems() {
        return this.Instance.store;
    }

    static signIn(email, password, callback = undefined, tempOauthTransferToken = undefined) {
        return this.Instance.signInPrivate(email, password, callback, tempOauthTransferToken);
    }

    async signInPrivate(email, password, callback = undefined, tempOauthTransferToken = undefined) {
        await this.signInRoutine(email, password, callback, tempOauthTransferToken);
    }

    async signInRoutine(email, password, callback = undefined, tempOauthTransferToken = undefined) {
        this.Log(`GameFuse Sign In: ${email}`);
        if (GameFuse.getGameId() == null) {
            throw new Error("Please set up your game with GameFuse.SetUpGame before signing in users");
        }
        const formData = new FormData();
        formData.append("game_id", GameFuse.getGameId());
        if (tempOauthTransferToken) {
            formData.append("temp_oauth_transfer_token", tempOauthTransferToken);
        } else {
            formData.append("email", email);
            formData.append("password", password);
        }

        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/sessions`, {
            method: "POST",
            body: formData
        });
        const responseOk = await GameFuseUtilities.requestIsOk(response)
        let responseMsg;
        if (responseOk) {
            this.Log(`GameFuse Sign In Success: ${email}`);

            GameFuse.setSignedInUserFromResponse(response.data);

            responseMsg = tempOauthTransferToken ? 'Game setup AND OAuth user has been authenticated' : 'User has been signed in successfully';
        } else {
            this.Log(`GameFuse Sign In Failure: ${email}`);
            
            // the server says why: "User Not Found!", "Incorrect Password", ...
            responseMsg = tempOauthTransferToken ? 'Game setup, but OAuth authentication failed' : GameFuseUtilities.errorText(response);
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, responseMsg, callback, !!responseOk);
    }

    // Makes the answer of a sign-in (email and password, Google, or Steam) the signed-in player.
    static setSignedInUserFromResponse(data) {
        GameFuse.resetGlobalVariables();
        let currentUser = GameFuseUser.CurrentUser;
        currentUser.setSignedInInternal();
        currentUser.setScoreInternal(parseInt(data.score));
        currentUser.setCreditsInternal(parseInt(data.credits));
        currentUser.setUsernameInternal(data.username);
        currentUser.setLastLoginInternal(data.last_login && new Date(data.last_login));
        currentUser.setNumberOfLoginsInternal(parseInt(data.number_of_logins));
        currentUser.setAuthenticationTokenInternal(data.authentication_token);
        currentUser.setIDInternal(parseInt(data.id));
        currentUser.setSteamInternal(data);

        currentUser.isNewUser = data.is_new_user;

        GameFuseJsonHelper.setFullUserData(data, currentUser);

        // add the current user to the UserCache.
        GameFuseUser.UserCache[GameFuseUser.CurrentUser.getID()] = GameFuseUser.CurrentUser;
    }

    // Sign in with Steam. `ticket` is the session ticket from Steamworks
    // GetAuthTicketForWebApi("gamefuse"): a hex string, or the raw bytes (Uint8Array, ArrayBuffer,
    // Buffer or an array of numbers). GameFuse checks it with Steam and signs in the player with that
    // Steam account, making the player the first time. `identity` is only needed when the game
    // passed something other than "gamefuse" to GetAuthTicketForWebApi.
    // Set the Steam App ID and Steam Web API key first: the Steam Integration tab of the game page.
    //
    // The promise resolves when the call is done, also when sign-in failed: read hasError in the
    // callback, or GameFuse.getLastSteamError() (null after a call that worked).
    static signInWithSteam(ticket, callback = undefined, identity = undefined) {
        return this.Instance.signInWithSteamRoutine(ticket, callback, identity);
    }

    async signInWithSteamRoutine(ticket, callback = undefined, identity = undefined) {
        this.Log("GameFuse Sign In With Steam");
        GameFuse.lastSteamError = null;
        let response;
        try {
            // (the id is "" before setUpGame has answered)
            if (!GameFuse.getGameId()) {
                throw new Error("Please set up your game with GameFuse.SetUpGame before signing in users");
            }
            const body = { game_id: GameFuse.getGameId(), game_token: GameFuse.getGameToken(), ticket: GameFuse.steamTicketToHex(ticket) };
            if (identity) body.identity = identity;

            response = await GameFuse.steamRequest(`${GameFuse.getBaseURL()}/users/steam`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify(body)
            });
            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                this.Log("GameFuse Sign In With Steam Success");
                GameFuse.setSignedInUserFromResponse(response.data);
            } else {
                this.Log("GameFuse Sign In With Steam Failure");
                GameFuse.setLastSteamError(response);
            }
            return GameFuseUtilities.HandleCallback(response, responseOk ? "User has been signed in with Steam successfully" : GameFuseUtilities.errorText(response), callback, !!responseOk);
        } catch (error) {
            GameFuse.setLastSteamError(response, error);
            return GameFuseUtilities.HandleCallback(response, GameFuse.lastSteamError.message, callback, false);
        }
    }

    // How long a Steam call (sign in, link, friends) waits for GameFuse before it gives up, in ms.
    static steamRequestTimeoutMs = 15000;
    // The last failed Steam call: { message, code, status, retryAfter }, or null when the last one worked.
    static lastSteamError = null;

    // Why the last Steam call (signInWithSteam, linkSteam, downloadSteamFriends) failed, or null:
    //   message     the server's words
    //   code        a name that does not change: "steam_not_set_up", "steam_ticket_refused",
    //               "steam_ticket_reused", "steam_key_refused", "steam_bad_ticket_format",
    //               "steam_bad_identity", "steam_busy", "steam_unavailable", "steam_already_linked",
    //               "player_already_linked", "game_not_found", "game_disabled"; "timeout" when
    //               GameFuse did not answer in time; undefined for anything else
    //   status      the HTTP status, when there was an answer
    //   retryAfter  seconds to wait before trying again (503 and 429), when the server said
    static getLastSteamError() {
        return GameFuse.lastSteamError;
    }

    static setLastSteamError(response, error = undefined) {
        const data = response?.data;
        const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
        const retry = parseInt(response?.headers?.get?.("Retry-After"));
        GameFuse.lastSteamError = {
            message: timedOut ? "GameFuse did not answer in time. Please try again." : (error ? (error?.message ?? String(error)) : GameFuseUtilities.errorText(response)),
            code: timedOut ? "timeout" : (data && typeof data === "object" && typeof data.code === "string" ? data.code : undefined),
            status: response?.status,
            retryAfter: Number.isFinite(retry) ? retry : undefined
        };
    }

    // processRequest with a time limit, and with a JSON error answer ({ error, code }) parsed.
    static async steamRequest(url, options) {
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), GameFuse.steamRequestTimeoutMs) : null;
        try {
            const response = await GameFuseUtilities.processRequest(url, controller ? { ...options, signal: controller.signal } : options);
            if (typeof response.data === "string") {
                try { response.data = JSON.parse(response.data); } catch { /* plain text */ }
            }
            return response;
        } finally {
            if (timer != null) clearTimeout(timer);
        }
    }

    // The hex string GameFuse and Steam's Web API take, from a Steam session ticket's bytes.
    // `length` is the number of bytes that are the ticket (Steamworks gives a 2560-byte buffer and
    // says how many are used). A string is taken as hex already. Always lower case.
    static steamTicketToHex(ticket, length = undefined) {
        if (typeof ticket === "string") {
            const hex = ticket.trim();
            if (hex === "" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
                throw new Error("The Steam ticket must be a hex string or the ticket's bytes");
            }
            return hex.toLowerCase();
        }
        let bytes;
        if (ticket instanceof ArrayBuffer || Object.prototype.toString.call(ticket) === "[object ArrayBuffer]") bytes = new Uint8Array(ticket);
        else if (ticket && ArrayBuffer.isView(ticket)) bytes = new Uint8Array(ticket.buffer, ticket.byteOffset, ticket.byteLength);
        else if (Array.isArray(ticket)) bytes = Uint8Array.from(ticket);
        else if (ticket && typeof ticket.length === "number") bytes = Uint8Array.from(Array.prototype.slice.call(ticket));
        else throw new Error("The Steam ticket must be a hex string or the ticket's bytes");

        if (length != null) bytes = bytes.subarray(0, length);
        if (bytes.length === 0) throw new Error("The Steam ticket is empty");
        let hex = "";
        for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
        return hex; // lower case, like the Unity and Unreal libraries (GameFuse takes either)
    }

    static signUp(email, password, password_confirmation, username, callback = undefined) {
        return this.Instance.signUpPrivate(email, password, password_confirmation, username, callback);
    }

    signUpPrivate(email, password, password_confirmation, username, callback = undefined) {
        return this.signUpRoutine(email, password, password_confirmation, username, callback);
    }

    async signUpRoutine(email, password, password_confirmation, username, callback = undefined) {
        this.Log("GameFuse Sign Up: " + email);
        if (GameFuse.getGameId() == null)
            throw new GameFuseException("Please set up your game with GameFuse.SetUpGame before signing up users");

        const form = new FormData();
        form.append("email", email);
        form.append("password", password);
        form.append("password_confirmation", password_confirmation);
        form.append("username", username);
        form.append("game_id", GameFuse.getGameId());
        form.append("game_token", GameFuse.getGameToken());

        try {
            const response = await GameFuseUtilities.processRequest(GameFuse.getBaseURL() + "/users", {
                method: "POST",
                body: form
            });
            if (GameFuseUtilities.RequestIsSuccessful(response)) {
                this.Log("GameFuse Sign Up Success: " + email);

                GameFuse.resetGlobalVariables();
                let currentUser = GameFuseUser.CurrentUser;
                currentUser.setSignedInInternal();
                currentUser.setScoreInternal(parseInt(response.data.score));
                currentUser.setCreditsInternal(parseInt(response.data.credits));
                currentUser.setUsernameInternal(response.data.username);
                currentUser.setLastLoginInternal(new Date(response.data.last_login));
                currentUser.setNumberOfLoginsInternal(parseInt(response.data.number_of_logins));
                currentUser.setAuthenticationTokenInternal(response.data.authentication_token);
                currentUser.setIDInternal(parseInt(response.data.id));

                currentUser.isNewUser = response.data.is_new_user;

                GameFuseJsonHelper.setFullUserData(response.data, currentUser);

                // add the current user to the UserCache
                GameFuseUser.UserCache[currentUser.getID()] = currentUser;

                await GameFuseUtilities.HandleCallback(response, "User has been signed up successfully", callback, true);
            } else {
                this.Log("GameFuse Sign Up Failure: " + email);
                let reason = GameFuseUtilities.errorText(response);
                try { const list = JSON.parse(reason); if (Array.isArray(list)) reason = list.join(", "); } catch { /* plain text */ }
                if (reason.includes("has already been taken")) reason = "Username or email already taken";
                await GameFuseUtilities.HandleCallback(response, "User could not sign up: " + reason, callback, false);
            }
        } catch (error) {
            console.error("GameFuse Sign Up Error: " + error);
            if (callback != null)
                callback("An unknown error occurred: " + error, true);
        }
    }

    static resetGlobalVariables() {
        GameFuseUser.resetCurrentUser();
        GameFuseUser.resetUserCache();
        GameFuseUser.resetGroupCache();
    }


    getLeaderboard(limit, onePerUser, LeaderboardName, callback) {
        this.getLeaderboardRoutine(limit, onePerUser, LeaderboardName, callback);
    }

    async getLeaderboardRoutine(limit, onePerUser, LeaderboardName, callback) {
        try {
            GameFuse.Log("GameFuse Get Leaderboard: " + limit.toString());

            if (GameFuse.getGameId() == null) {
                throw new GameFuseException("Please set up your game with GameFuse.SetUpGame before modifying users");
            }

            const parameters = "?limit=" + limit.toString() + "&one_per_user=" + (onePerUser === true || String(onePerUser).toLowerCase() === "true" ? "True" : "False") + "&leaderboard_name=" + LeaderboardName.toString();
            const url = GameFuse.getBaseURL() + "/games/" + GameFuse.getGameId() + "/leaderboard_entries" + parameters;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response)
            if (responseOk) {
                GameFuse.Log("GameFuse Get Leaderboard Success: : " + limit.toString());

                const storeItems = response.data.leaderboard_entries;
                GameFuse.Instance.leaderboardEntries = [];
                for (const storeItem of storeItems) {
                    GameFuse.Instance.leaderboardEntries.push(new GameFuseLeaderboardEntry(
                        storeItem.username,
                        parseInt(storeItem.score),
                        storeItem.leaderboard_name,
                        storeItem.metadata ?? storeItem.extra_attributes,
                        parseInt(storeItem.game_user_id),
                        storeItem.created_at
                    ));
                }
            }

            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Leaderboard recieved", callback, true);
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false);
        }
    }


    static sendPasswordResetEmail(email, callback = undefined) {
        this.Instance.sendPasswordResetEmailPrivate(email, callback);
    }

    async sendPasswordResetEmailPrivate(email, callback = undefined) {
        await this.sendPasswordResetEmailRoutine(email, callback);
    }

    async sendPasswordResetEmailRoutine(email, callback = undefined) {
        this.Log(`GameFuse Send Password Reset: ${email}`);
        if (GameFuse.getGameId() == null) {
            throw new Error("Please set up your game with GameFuse.SetUpGame before signing in users");
        }
        const parameters = "?game_token=" + GameFuse.getGameToken() + "&game_id=" + GameFuse.getGameId().toString() + "&email=" + email;
        const url = GameFuse.getBaseURL() + "/games/" + GameFuse.getGameId() + "/forget_password" + parameters;

        const response = await GameFuseUtilities.processRequest(url, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
            }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, undefined, callback);
        } else {
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : "undefined", "an error occured", callback, false);
        }
    }
}