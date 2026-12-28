// GameFuse JavaScript SDK, one-file build. Made by `npm run build` from the files in V3/. Do not edit by hand.

/* ---- V3/gameFuse.js ---- */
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

/* ---- V3/gameFuseUtilities.js ---- */
// Thrown when the SDK is used before it is ready (for example before GameFuse.setUpGame).
class GameFuseException extends Error {
    constructor(message) {
        super(message);
        this.name = "GameFuseException";
    }
}

class GameFuseUtilities {
    static async HandleCallback(response, responseMessage, callback = undefined, success=true) {
        try {
            if (!success){
                if (callback != null)
                    callback(responseMessage,true)
            }
            else if (response == null) {
                if (callback != null)
                    callback(responseMessage, true)
            }
            else if (response.status >= 400) {
                GameFuse.Log(`Request (${response.url}) had error: ` + response.data);
                if (callback != null)
                    callback(GameFuseUtilities.errorText(response), true);
            } else if (response.status === 299) {
                var errorString = response.data
                if (errorString.includes("has already been taken"))
                    errorString = "Username or email already taken";

                if (callback != null)
                    callback(errorString, true);
            } else {
                if (callback != null)
                    callback(responseMessage, false);
            }
        } catch (error) {
            console.error("response had error: ");
            console.log(error)
            if (callback != null)
                callback("An unknown error occurred: " + error, true);
        }
    }

    // The server's own words for a failed request ("Incorrect Password", "Not Enough Credits", ...).
    static errorText(response) {
        const data = response?.data;
        if (typeof data === "string" && data.trim() !== "" && !data.trim().startsWith("<")) return data.trim();
        if (data && typeof data === "object") {
            if (typeof data.error === "string") return data.error;
            if (Array.isArray(data) && data.length) return data.join(", ");
            if (Array.isArray(data.errors) && data.errors.length) return data.errors.join(", ");
        }
        return "An unknown error occurred: " + (response?.status ?? "no answer");
    }

    static RequestIsSuccessful(response) {
        return response.status.toString()[0] ===  "2"
    }

    // TODO: instead of forcing each method to build out its own headers hash, build the headers hash here.
    //    It is exactly the same in just about every place it is built.
    static async processRequest(url, options) {
        const response = await fetch(url, options);
        let data;
        if (GameFuseUtilities.RequestIsSuccessful(response)) {
            // most answers are JSON; a few (deleting a user, for one) are plain text or empty
            const text = await response.text();
            try {
                data = text === "" ? {} : JSON.parse(text);
            } catch {
                data = text;
            }
        } else {
            data = await response.text();
        }
        response.data = data;

        return response;
    }

    static async requestIsOk(response){
        if (response.status.toString()[0] !==  "2") {
            return false;
        }
        return response.ok
    }
}

/* ---- V3/gameFuseJsonHelper.js ---- */
class GameFuseJsonHelper {
    static formatUserAttributes(attributesArray){
        const attributes = {};
        for (const attribute of attributesArray) {
            attributes[attribute.key] = attribute.value;
        }
        return attributes
    }

    static convertJsonToUser(userData, overrideCache = false) {
        // if we don't want to override the cache, and this user object is already in the cache, then just return the cache object.
        if(!overrideCache && GameFuseUser.UserCache[userData.id]){
            GameFuseUser.UserCache[userData.id].setSteamInternal(userData); // Steam name and avatar, when sent
            return GameFuseUser.UserCache[userData.id]
        }

        let userObj = new GameFuseUser(
            false,
            undefined,
            undefined,
            undefined,
            userData.username,
            userData.score,
            userData.credits,
            userData.id,
            userData.id !== GameFuseUser.CurrentUser?.getID() // will be 'true' if they are not equal (that is, isOtherUser => true)
        );

        userObj.setSteamInternal(userData);

        GameFuseUser.UserCache[userData.id] = userObj;

        return userObj;
    }

    static convertJsonToLeaderboardEntry(leaderboardEntryData){
        return new GameFuseLeaderboardEntry(
            username,
            entry.score,
            entry.leaderboard_name,
            entry.extra_attributes,
            userID,
            entry.created_at
        )
    }

    static convertJsonToStoreItem(storeItemData){
        return new GameFuseStoreItem(
            item.name,
            item.category,
            item.description,
            parseInt(item.cost),
            parseInt(item.id),
            item.icon_url
        )
    }

    static convertJsonToFriendRequest(friendReqData){
        return new GameFuseFriendRequest(
            friendReqData.friendship_id,
            friendReqData.requested_at,
            this.convertJsonToUser(friendReqData, false)
        )
    }

    static convertJsonToChat(chatData) {
        return new GameFuseChat(
            chatData.id,
            chatData.participants.map(userData => {
                // this adds the user to the UserCache, guaranteeing that convertJsonToMessage has access to a user object from the cache (see: convertJsonToMessage).
                return GameFuseJsonHelper.convertJsonToUser(userData, false);
            }),
            chatData.messages.map(messageData => {
                return this.convertJsonToMessage(messageData);
            }),
        );
    }

    static convertJsonToMessage(messageData) {
        return new GameFuseMessage(
            messageData.id,
            messageData.text,
            messageData.created_at,
            // the user object will already be in the UserCache, given that it's either the current user, or it's a chat participant, which is built before message (See convertJsonToChat),
            GameFuseUser.UserCache[messageData.user_id],
            messageData.read,
            messageData.read_by,
        )
    }

    static convertJsonToGroup(groupData) {
        if(GameFuseUser.GroupCache[groupData.id]){
            return GameFuseUser.GroupCache[groupData.id]
        }

        let gameFuseGroup = new GameFuseGroup(
            groupData.id,
            groupData.name,
            groupData.group_type,
            groupData.can_auto_join,
            groupData.is_invite_only,
            groupData.max_group_size,
            groupData.member_count,
            groupData.members == null ? [] : groupData.members.map(memberData => {
                return this.convertJsonToUser(memberData, false);
            }),
            groupData.admins == null ? [] : groupData.admins.map(adminData => {
                return this.convertJsonToUser(adminData, false);
            })
        );

        // do this here after instantiating the object so that we can pass in the group object
        gameFuseGroup.joinRequests = groupData.join_requests == null ? [] : groupData.join_requests.map(joinRequestData => {
            return this.convertJsonToGroupJoinRequest(joinRequestData, gameFuseGroup, null);
        })

        gameFuseGroup.invites = groupData.invites == null ? [] : groupData.invites.map(inviteData => {
            return this.convertJsonToGroupInvite(inviteData, gameFuseGroup, null)
        });

        GameFuseUser.GroupCache[groupData.id] = gameFuseGroup;

        return gameFuseGroup;
    }

    static convertJsonToGroupInvite(groupInviteData, groupObj, userInvitedObj, inviterObj) {
        // sometimes the objects are passed in manually, since we already have them. sometimes data is from the api, like sign-in method and group.downloadFullData.
        return new GameFuseGroupInvite(
            groupInviteData.id,
            groupObj == null ? this.convertJsonToGroup(groupInviteData.group) : groupObj,
            userInvitedObj == null ? this.convertJsonToUser(groupInviteData.user, false) : userInvitedObj,
            inviterObj == null ? this.convertJsonToUser(groupInviteData.inviter, false) : inviterObj
        )
    }

    static convertJsonToGroupJoinRequest(groupJoinRequestData, groupObj, userObj) {
        // sometimes the objects are passed in manually, since we already have them.
        // Ex. group.requestToJoin, we already have the current user and the group, so we pass it in.
        // sometimes the data is passed in from the API. ex. the sign-in response, or downloadFullData.
        return new GameFuseGroupJoinRequest(
            groupJoinRequestData.id,
            groupObj == null ? this.convertJsonToGroup(groupJoinRequestData.group) : groupObj,
            userObj == null ? this.convertJsonToUser(groupJoinRequestData.user, false) : userObj
        )
    }

    static convertJsonToGameRound(gameRoundData, userObj = null) {
        return new GameFuseGameRound(
            gameRoundData.id,
            gameRoundData.game_id,
            gameRoundData.game_type,
            gameRoundData.start_time && new Date(gameRoundData.start_time),
            gameRoundData.end_time && new Date(gameRoundData.end_time),
            gameRoundData.score,
            gameRoundData.place,
            gameRoundData.metadata,
            gameRoundData.multiplayer_game_round_id,
            gameRoundData.multiplayer_game_round_id && gameRoundData.rankings ? GameFuseGameRound.buildRankings(gameRoundData.rankings) : null
        );
    }

    // on sign-in and on downloadFullUserData, takes the response and sets all attributes on the user object.
    static setFullUserData(apiData, userObj){
        
        let friendsData = apiData.friends;
        let incomingFriendReqData = apiData.incoming_friend_requests;
        let outgoingFriendReqData = apiData.outgoing_friend_requests
        let directChats = apiData.direct_chats;
        let groupChats = apiData.group_chats;
        let groupsData = apiData.groups;
        let groupInvitesData = apiData.group_invites;
        let groupJoinRequestsData = apiData.group_join_requests;
        let gameRoundsData = apiData.game_rounds;

        // custom data and bought store items (sent on sign in, sign up and refreshUserData)
        if (apiData.game_user_attributes != null) {
            userObj.attributes = GameFuseJsonHelper.formatUserAttributes(apiData.game_user_attributes);
        }
        if (apiData.game_user_store_items != null) {
            userObj.purchasedStoreItems = apiData.game_user_store_items.map(item => new GameFuseStoreItem(
                item.name, item.category, item.description, parseInt(item.cost), parseInt(item.id), item.icon_url
            ));
        }

        if(friendsData != null) {
            userObj.friends = friendsData.map(friendData => {
                return GameFuseJsonHelper.convertJsonToUser(friendData);
            });
        }

        if(incomingFriendReqData != null) {
            userObj.incomingFriendRequests = incomingFriendReqData.map(friendReqData => {
                return GameFuseJsonHelper.convertJsonToFriendRequest(friendReqData);
            })
        }

        if(outgoingFriendReqData != null) {
            userObj.outgoingFriendRequests = outgoingFriendReqData.map(friendReqData => {
                return GameFuseJsonHelper.convertJsonToFriendRequest(friendReqData);
            })
        }

        if(directChats != null) {
            userObj.directChats = directChats.map(chatData => {
                return GameFuseJsonHelper.convertJsonToChat(chatData);
            });
        }

        if(groupChats != null) {
            userObj.groupChats = groupChats.map(chatData => {
                return GameFuseJsonHelper.convertJsonToChat(chatData);
            });
        }

        if(groupsData != null) {
            userObj.groups = groupsData.map(groupData => {
                return GameFuseJsonHelper.convertJsonToGroup(groupData);
            })
        }

        if(groupInvitesData != null) {
            userObj.groupInvites = groupInvitesData.map(groupInviteData => {
                return GameFuseJsonHelper.convertJsonToGroupInvite(groupInviteData);
            })
        }

        if(groupJoinRequestsData != null) {
            userObj.groupJoinRequests = groupJoinRequestsData.map(groupJoinRequestData => {
                return GameFuseJsonHelper.convertJsonToGroupJoinRequest(groupJoinRequestData);
            })
        }

        if(gameRoundsData != null) {
            userObj.gameRounds = gameRoundsData.map(gameRoundData => {
                return GameFuseJsonHelper.convertJsonToGameRound(gameRoundData);
            })
        }
        
        
        if (apiData.number_of_logins) {
            userObj.numberOfLogins = apiData.number_of_logins;
        }
        if (apiData.last_login) {
            userObj.lastLogin = new Date(apiData.last_login);
        }
        if (apiData.authentication_token) {
            userObj.authenticationToken = apiData.authentication_token;
        }
        if (apiData.username) {
            userObj.username = apiData.username;
        }
        if (apiData.score) {
            userObj.score = apiData.score;
        }
        if (apiData.credits) {
            userObj.credits = apiData.credits;
        }
        if (apiData.id) {
            userObj.id = apiData.id;
        }
    }
}

/* ---- V3/gameFuseUser.js ---- */
// V3
class GameFuseUser {
    constructor(signedIn = false, numberOfLogins = 0, lastLogin = undefined, authenticationToken = "",
        username = "", score = 0, credits = 0, id = 0, isOtherUser = false) {
        this.signedIn = signedIn;
        this.numberOfLogins = numberOfLogins;
        this.lastLogin = lastLogin;
        this.authenticationToken = authenticationToken;
        this.username = username;
        this.score = score;
        this.credits = credits;
        this.id = id;
        this.isOtherUser = isOtherUser;
        
        this.isNewUser = undefined; // this gets set on the sign-in request.

        // All of the below data attributes are set on subsequent requests, after initialization of the object, so we don't need to instantiate them
        // with anything other than empty data structures to show visually/semantically that they are indeed set eventually.
        this.dirtyAttributes = {};
        this.attributes = {};
        this.purchasedStoreItems = [];
        this.leaderboardEntries = [];
        this.friends = [];
        // Steam: set for a player who signed in with Steam (GameFuse.signInWithSteam).
        this.steamId = undefined;
        this.steamName = undefined;
        this.steamAvatarUrl = undefined;
        this.steamFriends = [];          // set by downloadSteamFriends
        this.steamFriendsPrivate = false; // true when this player's Steam friends list is private
        this.steamFriendsUnavailable = undefined; // "not_steam_player" or "steam_not_set_up" when the list is empty for that reason
        this.steamFriendsAt = 0;          // when steamFriends was last downloaded (ms)
        this.steamFriendsRequest = null;  // the download that is running now, if any
        this.outgoingFriendRequests = []; // only the ones that you've sent
        this.incomingFriendRequests = []; // only the ones that you need to respond to

        // start full relational data. These get set when the response arrives back from the signIn method. See: setFullUserData
        this.directChats = [];
        this.groupChats = [];
        this.groups = [];
        this.groupInvites = [];
        this.groupJoinRequests = [];
        this.downloadedAvailableGroups = [];
        this.gameRounds = [];
    }   

    static get CurrentUser() {
        if (!this._instance) {
            this._instance = new GameFuseUser();
        }
        return this._instance;
    }

    static resetCurrentUser() {
        this._instance = new GameFuseUser();
    }

    static get UserCache() {
        if (!this._userCache) {
            this._userCache = {}
        }
        return this._userCache;
    }

    static resetUserCache() {
        this._userCache = {}
    }

    static get GroupCache() {
        if (!this._groupCache) {
            this._groupCache = {}
        }
        return this._groupCache;
    }

    static resetGroupCache() {
        this._groupCache = {}
    }

    // instance setters
    setSignedInInternal() {
        this.signedIn = true;
    }

    setNumberOfLoginsInternal(numberOfLogins) {
        this.numberOfLogins = numberOfLogins;
    }

    setLastLoginInternal(lastLogin) {
        this.lastLogin = lastLogin;
    }

    setAuthenticationTokenInternal(authenticationToken) {
        this.authenticationToken = authenticationToken;
    }

    setUsernameInternal(username) {
        this.username = username;
    }

    setScoreInternal(score) {
        this.score = score;
    }

    setCreditsInternal(credits) {
        this.credits = credits;
    }

    // Reads steam_id, steam_name and steam_avatar_url from a user object the API sent. A player
    // with a Steam account has steam_name and steam_avatar_url; steam_id is only sent for the
    // signed-in player and for Steam friends (downloadSteamFriends).
    setSteamInternal(userData) {
        if (userData == null || (userData.steam_id == null && userData.steam_name == null)) return;
        if (userData.steam_id != null) this.steamId = String(userData.steam_id);
        this.steamName = userData.steam_name || "";
        this.steamAvatarUrl = userData.steam_avatar_url || "";
    }

    setIDInternal(id) {
        this.id = id;
    }

    // instance getters
    IsSignedIn() {
        return this.signedIn;
    }

    getNumberOfLogins() {
        return this.numberOfLogins;
    }

    getLastLogin() {
        return this.lastLogin;
    }

    getAuthenticationToken() {
        return this.authenticationToken;
    }
    
    getIsNewUser() {
        return this.isNewUser;
    }

    getUsername() {
        return this.username;
    }

    getScore() {
        return this.score;
    }

    getCredits() {
        return this.credits;
    }

    getFriends() {
        return this.friends;
    }

    // The player's 64-bit Steam ID as a string. Set for the signed-in player and for Steam friends;
    // undefined for anyone else (other players only carry their Steam name and avatar).
    getSteamID() {
        return this.steamId;
    }

    // The name and avatar the player has on Steam: undefined for a player with no Steam account,
    // and an empty string when Steam did not give them.
    getSteamName() {
        return this.steamName;
    }

    getSteamAvatarUrl() {
        return this.steamAvatarUrl;
    }

    // True for a player who has a Steam account on them (signed in with Steam, or linked one).
    getIsSteamUser() {
        return this.steamId != null || this.steamName != null;
    }

    // Steam friends who also play this game (GameFuseUser objects). Call downloadSteamFriends first.
    getSteamFriends() {
        return this.steamFriends;
    }

    // True when the last downloadSteamFriends found this player's Steam friends list is private.
    getSteamFriendsPrivate() {
        return this.steamFriendsPrivate;
    }

    // Why the list is empty when it is not about privacy: "not_steam_player" (this player has no
    // Steam account on them), "steam_not_set_up" (the game has no Steam settings), or undefined.
    getSteamFriendsUnavailable() {
        return this.steamFriendsUnavailable;
    }

    // How long a downloaded Steam friends list is used before the server is asked again, in ms.
    static steamFriendsKeptForMs = 60000;

    // Downloads the signed-in player's Steam friends who also play this game, into getSteamFriends().
    // The list is kept for 60 seconds: a call inside that time answers from it without a request,
    // unless `force` is true. Two calls at the same moment share one request.
    // The promise resolves when the call is done, also when it failed: read hasError in the callback.
    async downloadSteamFriends(callback = undefined, force = false) {
        GameFuse.lastSteamError = null;
        let response;
        try {
            if (this.getIsOtherUser()) {
                throw new Error('Steam friends can only be downloaded for the signed-in player')
            }
            if (!this.getAuthenticationToken()) {
                throw new Error('Sign in before downloading Steam friends')
            }
            if (!force && this.steamFriendsAt > 0 && Date.now() - this.steamFriendsAt < GameFuseUser.steamFriendsKeptForMs) {
                return GameFuseUtilities.HandleCallback({ status: 200 }, 'Steam friends have been downloaded', callback, true)
            }
            GameFuse.Log("GameFuseUser Download Steam Friends");

            if (this.steamFriendsRequest == null) {
                this.steamFriendsRequest = GameFuse.steamRequest(`${GameFuse.getBaseURL()}/steam_friends`, {
                    method: 'GET',
                    headers: {
                        'Accept': 'application/json',
                        'authentication-token': this.getAuthenticationToken()
                    }
                }).finally(() => { this.steamFriendsRequest = null; });
            }
            response = await this.steamFriendsRequest;

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseUser Download Steam Friends Success");
                this.steamFriends = (response.data.steam_friends || []).map(friendData => GameFuseJsonHelper.convertJsonToUser(friendData));
                this.steamFriendsPrivate = !!response.data.steam_friends_private;
                this.steamFriendsUnavailable = response.data.steam_friends_unavailable || undefined;
                this.steamFriendsAt = Date.now();
            } else {
                GameFuse.setLastSteamError(response);
            }

            return GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Steam friends have been downloaded' : GameFuseUtilities.errorText(response),
                callback,
                !!responseOk
            )
        } catch (error) {
            GameFuse.setLastSteamError(response, error);
            return GameFuseUtilities.HandleCallback(response, GameFuse.lastSteamError.message, callback, false)
        }
    }

    // Links a Steam account to the signed-in player (one who signed up by email or with Google), so
    // the next GameFuse.signInWithSteam with that Steam account signs in this player and makes no
    // new one. `ticket` and `identity` are as for GameFuse.signInWithSteam.
    // Fails with code "steam_already_linked" when that Steam account already has another player in
    // this game, and "player_already_linked" when this player is linked to another Steam account
    // (GameFuse.getLastSteamError().code).
    async linkSteam(ticket, callback = undefined, identity = undefined) {
        GameFuse.lastSteamError = null;
        let response;
        try {
            if (this.getIsOtherUser()) {
                throw new Error('A Steam account can only be linked to the signed-in player')
            }
            if (!this.getAuthenticationToken()) {
                throw new Error('Sign in before linking a Steam account')
            }
            GameFuse.Log("GameFuseUser Link Steam");
            const body = { ticket: GameFuse.steamTicketToHex(ticket) };
            if (identity) body.identity = identity;

            response = await GameFuse.steamRequest(`${GameFuse.getBaseURL()}/users/steam/link`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'authentication-token': this.getAuthenticationToken()
                },
                body: JSON.stringify(body)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseUser Link Steam Success");
                this.setSteamInternal(response.data);
                this.steamFriendsAt = 0; // the friends list of a player with no Steam account was empty
            } else {
                GameFuse.setLastSteamError(response);
            }

            return GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'The Steam account has been linked' : GameFuseUtilities.errorText(response),
                callback,
                !!responseOk
            )
        } catch (error) {
            GameFuse.setLastSteamError(response, error);
            return GameFuseUtilities.HandleCallback(response, GameFuse.lastSteamError.message, callback, false)
        }
    }

    getIncomingFriendRequests() {
        return this.incomingFriendRequests;
    }

    getOutgoingFriendRequests() {
        return this.outgoingFriendRequests;
    }

    getIsOtherUser() {
        return this.isOtherUser;
    }

    getLeaderboardEntries() {
        return this.leaderboardEntries;
    }

    getDirectChats() {
        return this.directChats;
    }

    getGroupChats() {
        return this.groupChats;
    }

    getID() {
        return this.id;
    }

    getGroups() {
        return this.groups;
    }

    getGroupInvites() {
        return this.groupInvites;
    }

    getGroupJoinRequests() {
        return this.groupJoinRequests;
    }

    getDownloadedAvailableGroups() {
        return this.downloadedAvailableGroups;
    }

    getGameRounds() {
        return this.gameRounds;
    }

    // solely for the test scripts
    getTestEmail() {
        return `${this.username}@mundo.com`
    }

    async addCredits(credits, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Add Credits: " + credits.toString());
        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_credits";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify({credits: credits})
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Add Credits Success: " + credits.toString());
          this.setCreditsInternal(parseInt(response.data.credits));
          GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Credits Added!", callback, true);
        } else {
          GameFuse.Log("GameFuseUser Add Credits Failure: " + credits.toString());
          GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Credits Failed To Add!", callback, false);
        }
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false);
      }
    }

    async setCredits(credits, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Set Credits: " + credits.toString());
        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/set_credits";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify({credits: credits})
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Credits Success: " + credits.toString());

          
          this.setCreditsInternal(parseInt(response.data.credits));
        } else {
          GameFuse.Log("GameFuseUser Set Credits Failure: " + credits.toString());
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Credits Added!", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false);
      }
    }

    async addScore(score, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Add Score: " + score.toString());
        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_score";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify({score: score})
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Add Score Succcess: " + score.toString());

          this.setScoreInternal(parseInt(response.data.score));
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Score has been added to user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false);
      }
    }

    async setScore(score, callback=undefined) {
      try {
        GameFuse.Log("GameFuseUser Set Score: " + score.toString());
        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/set_score";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify({score: score})
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Score Success: " + score.toString());

          this.setScoreInternal(parseInt(response.data.score));
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Score has been set for user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    async sendFriendRequest(callback= undefined) {
        if(!this.getIsOtherUser()){
            throw('Cannot send a friend request to yourself, must send to another user!')
        }

        return GameFuseFriendRequest.send(this.getUsername(), callback);
    }

    async unfriend(callback) {
        try {
            if(!this.getIsOtherUser()){
                throw('You can only remove other users from the friends list, not yourself!')
            }

            let currentUser = GameFuseUser.CurrentUser;

            GameFuse.Log("GameFuseFriendRequest unfriend user with username " + this.getUsername());

            const url = `${GameFuse.getBaseURL()}/unfriend`;
            const data = {
                user_id: this.getID()
            }

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseUser Unfriending Success");

                // delete the friend from the friends array. Leave them in the UserCache in case they have a chat with them...
                currentUser.friends = currentUser.friends.filter(user => user.getID() !== this.getID())
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `friendship with user ${this.getUsername()} has been deleted successfully` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    sendMessage(message, callback = undefined) {
        if(!this.getIsOtherUser()){
            throw('Cannot send a message to yourself!');
        }

        return GameFuseChat.sendMessage(this.getUsername(), message, callback)
    }

    inviteToGroup(group, callback= undefined) {
        return group.invite(this, callback);
    }

    getAttributes() {
      return this.attributes;
    }

    getAttributesKeys() {
      return Object.keys(this.attributes);
    }

    getAttributeValue(key) {
      if (this.attributes[key] != null) {
        return this.attributes[key];
      } else {
        return "";
      }
    }

    setAttributeLocal(key, val){
      if (this.attributes.hasOwnProperty(key)) {
        delete this.attributes[key];
      }
      if (this.dirtyAttributes.hasOwnProperty(key)) {
        delete this.dirtyAttributes[key];
      }
      this.attributes[key] = val;
      this.dirtyAttributes[key] = val;
    }

    async syncLocalAttributes(callback= undefined) {
      return this.setAttributes(this.dirtyAttributes, callback, true);
    }

    getDirtyAttributes(){
      return this.dirtyAttributes;
    }

    async setAttribute(key, value, callback=undefined) {
      try {
        GameFuse.Log("GameFuseUser Set Attributes: " + key);

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        let currentUser = GameFuseUser.CurrentUser;

        const url = GameFuse.getBaseURL() + "/users/" + currentUser.id + "/add_game_user_attribute";
        const data = {
          key: key,
          value: value
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': currentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Attributes Success: " + key);
          this.attributes[key] = value;
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Attribute has been added to user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    async setAttributes(newAttributes, callback = undefined, isFromSync = false) {

      try {

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        let currentUser = GameFuseUser.CurrentUser;

        const url = GameFuse.getBaseURL() + "/users/" + currentUser.getID() + "/add_game_user_attribute";

        // syncLocalAttributes sends the ones changed with setAttributeLocal; setAttributes sends the ones passed in
        const toSend = isFromSync ? this.dirtyAttributes : (newAttributes || {});
        const preparedAttributes = Object.entries(toSend).map(([key, value]) => ({ key, value }));
        const body = JSON.stringify({"attributes": preparedAttributes });

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': currentUser.getAuthenticationToken(),
          },
          body: body,
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response);
        if (responseOk) {

          for (const [key, value] of Object.entries(toSend)) {
            this.attributes[key] = value;
          }

          if (isFromSync){
              this.dirtyAttributes = {}
          }
        }

        GameFuseUtilities.HandleCallback(response, responseOk ? "Attributes have been added to user" : response.data, callback, !!responseOk);
      } catch (error) {
        console.log(error);
        GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false);
      }
    }


    async removeAttribute(key, callback=undefined) {
      try {
        GameFuse.Log("GameFuseUser Remove Attributes: " + key);

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        let currentUser = GameFuseUser.CurrentUser;

        const url = GameFuse.getBaseURL() + "/users/" + currentUser.getID() + "/remove_game_user_attribute" + `?game_user_attribute_key=${encodeURIComponent(key)}`;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'authentication-token': currentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Remove Attributes Success: " + key);

          this.attributes = GameFuseJsonHelper.formatUserAttributes(response.data.game_user_attributes);
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Attribute has been removed", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }


    getPurchasedStoreItems() {
      return this.purchasedStoreItems;
    }

    purchaseStoreItem(storeItem, callback = undefined) {
      if (storeItem instanceof GameFuseStoreItem) {
        return this.purchaseStoreItemRoutine(storeItem.getId(), callback);
      } else {
        return this.purchaseStoreItemRoutine(storeItem, callback);
      }
    }

    async purchaseStoreItemRoutine(storeItemId, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Purchase Store Items: ");

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        let currentUser = GameFuseUser.CurrentUser;

        const form = new FormData();
        form.append("store_item_id", storeItemId.toString());

        const url =
          GameFuse.getBaseURL() + "/users/" + currentUser.id + "/purchase_game_user_store_item";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication-token': currentUser.getAuthenticationToken()
          },
          body: form
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Purchase Store Items Success: ");


          const game_user_store_items = response.data["game_user_store_items"];
          this.setCreditsInternal(parseInt(response.data["credits"]));
          this.purchasedStoreItems = []

          for (const item of game_user_store_items) {
            this.purchasedStoreItems.push(new GameFuseStoreItem(
              item["name"],
              item["category"],
              item["description"],
              parseInt(item["cost"]),
              parseInt(item["id"]),
              item["icon_url"]
            ));
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Store Item has been purchased by user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    removeStoreItem(storeItemID, reimburseUser, callback = undefined) {
      if (storeItemID instanceof GameFuseStoreItem) {
        return this.removeStoreItemRoutine(storeItemID.getId(), reimburseUser, callback);
      } else {
        return this.removeStoreItemRoutine(storeItemID, reimburseUser, callback);
      }
    }

    async removeStoreItemRoutine(storeItemID, reimburseUser, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Remove Store Item: " + storeItemID);

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const parameters =
          "?store_item_id=" +
          storeItemID +
          "&reimburse=" +
          reimburseUser.toString();
        const url =
          GameFuse.getBaseURL() +
          "/users/" +
          GameFuseUser.CurrentUser.id +
          "/remove_game_user_store_item" +
          parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'authentication-token':GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Remove Store Item Success: " + storeItemID);

          this.setCreditsInternal(parseInt(response.data["credits"]));
          const game_user_store_items = response.data["game_user_store_items"];
          this.purchasedStoreItems = []

          for (const item of game_user_store_items) {
            this.purchasedStoreItems.push(new GameFuseStoreItem(
              item["name"],
              item["category"],
              item["description"],
              parseInt(item["cost"]),
              parseInt(item["id"]),
              item["icon_url"]
            ));
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Store Item has been removed", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    addLeaderboardEntry(leaderboardName, score, extraAttributes = null, callback = undefined) {
      return this.addLeaderboardEntryRoutine(leaderboardName, score, extraAttributes, callback);
    }

    async addLeaderboardEntryRoutine(leaderboardName, score, extraAttributes, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Adding Leaderboard Entry: " + leaderboardName + ": " + score.toString());

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const extraAttributesJson = JSON.stringify(extraAttributes || {});

        const form = new FormData();
        form.append("leaderboard_name", leaderboardName);
        form.append("extra_attributes", extraAttributesJson);
        form.append("metadata", extraAttributesJson); // the name the v3 server stores it under
        form.append("score", score);

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_leaderboard_entry";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: form
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Add Leaderboard Entry: " + leaderboardName + ": " + score);
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Leaderboard Entry Has Been Added", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    clearLeaderboardEntries(leaderboardName, callback = undefined) {
      return this.clearLeaderboardEntriesRoutine(leaderboardName, callback);
    }

    async clearLeaderboardEntriesRoutine(leaderboardName, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Clearing Leaderboard Entry: " + leaderboardName);

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const form = new FormData();
        form.append("leaderboard_name", leaderboardName);

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/clear_my_leaderboard_entries";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: form
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Clear Leaderboard Entry: " + leaderboardName);
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Leaderboard Entries Have Been Cleared", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }

    getLeaderboard(limit, onePerUser, callback = undefined) {
      return this.getLeaderboardRoutine(limit, onePerUser, callback);
    }

    async getLeaderboardRoutine(limit, onePerUser, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Get Leaderboard: " + limit.toString());

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const parameters =
          "?limit=" +
          limit.toString() +
          "&one_per_user=" +
          (onePerUser === true || String(onePerUser).toLowerCase() === "true" ? "True" : "False"); // the server reads "True"

        const url =
          GameFuse.getBaseURL() +
          "/users/" +
          GameFuseUser.CurrentUser.id +
          "/leaderboard_entries" +
          parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Get Leaderboard Success: : " + limit.toString());
          GameFuse.Instance.leaderboardEntries = [];

          for (const storeItem of response.data["leaderboard_entries"]) {
            GameFuse.Instance.leaderboardEntries.push(new GameFuseLeaderboardEntry(
              storeItem["username"],
              parseInt(storeItem["score"]),
              storeItem["leaderboard_name"],
              storeItem["metadata"] ?? storeItem["extra_attributes"],
              parseInt(storeItem["game_user_id"]),
              storeItem["created_at"]
            ));
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Store Item has been removed", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }
    
    async refreshUserData(callback, dataTypes){
        await this.downloadFullData(callback, dataTypes)
    }

    async downloadFullData(callback, dataTypes = null) {
        try {
            GameFuse.Log(`GameFuseUser getting full user data for ${this.getUsername()}`);

            const url = `${GameFuse.getBaseURL()}/users/${this.getID()}`;

            // TODO: specific dataTypes coming soon, where you can pick specifically which data to pull back from the API.
            // params = { data_types: dataTypes }

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseUser downloadFullData Success");

                GameFuseJsonHelper.setFullUserData(response.data, this);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Full data for user ${this.getUsername()} has been successfully downloaded` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }
    
    async deleteUser(callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Destroying CurrentUser");
    
        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before destroying CurrentUser"
          );
        }
    
    
        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id;
    
        const response = await GameFuseUtilities.processRequest(url, {
          method: 'DELETE',
          headers: {
            'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });
    
        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser deleted and all data cleared " );
          GameFuse.resetGlobalVariables();
        }
    
        GameFuseUtilities.HandleCallback(response, responseOk ? "CurrentUser has been removed" : response.data, callback, !!responseOk);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
      }
    }
}

/* ---- V3/gameFuseStoreItem.js ---- */
class GameFuseStoreItem {
    constructor(name, category, description, cost, id, icon_url) {
        this.name = name;
        this.category = category;
        this.description = description;
        this.cost = cost;
        this.id = id;
        this.icon_url = icon_url;
    }

    getName() {
        return this.name;
    }

    getCategory() {
        return this.category;
    }

    getDescription() {
        return this.description;
    }

    getCost() {
        return this.cost;
    }

    getId() {
        return this.id;
    }

    getIconUrl() {
        return this.icon_url;
    }
}

/* ---- V3/gameFuseLeaderboardEntry.js ---- */
class GameFuseLeaderboardEntry {
    constructor(username, score, leaderboard_name, extra_attributes, game_user_id, created_at) {
        this.username = username;
        this.score = score;
        this.leaderboard_name = leaderboard_name;
        this.extra_attributes = extra_attributes;
        this.game_user_id = game_user_id;
        this.created_at = created_at;

    }

    getUsername() {
        return this.username;
    }

    getScore() {
        return this.score;
    }

    getLeaderboardName() {
        return this.leaderboard_name;
    }

    getTimestamp(){
        return this.created_at
    }

    // The extra values saved with the entry, as an object: { deaths: 3 }
    getExtraAttributes() {
        let extra = this.extra_attributes;
        if (extra == null || extra === "") return {};
        if (typeof extra === "object") return extra;
        try {
            // the server can hand it back as JSON inside a JSON string
            let parsed = JSON.parse(extra);
            for (let i = 0; i < 3 && typeof parsed === "string"; i++) parsed = JSON.parse(parsed);
            return parsed && typeof parsed === "object" ? parsed : {};
        } catch {
            // entries saved by old versions of this SDK: {"deaths": three}
            return String(extra)
                .replace(/[{}\\]/g, "")
                .split(",")
                .map(part => part.split(":"))
                .filter(part => part.length === 2)
                .reduce((acc, [key, value]) => {
                    acc[key.replace(/"/g, "").trim()] = value.replace(/"/g, "").trim();
                    return acc;
                }, {});
        }
    }

    // method to get a user's full profile data
    // NOTE: this is the start of this method, its implementation is not yet done. We will add this on an upcoming PR.
    // This will be an instance method inside of GameFuseUser, with usage such as userObject.downloadFullUserData();
    // async downloadFullUserData() {
    //     // provide all data that we get for friends for a user (hit the show endpoint)
    //
    //     try {
    //         GameFuse.Log("GameFuseUser get user profile");
    //
    //         const url = GameFuse.getBaseURL() + "/users/" + gameUserId + parameters;
    //
    //         const response = await GameFuseUtilities.processRequest(url, {
    //             method: 'GET',
    //             headers: {
    //                 'Content-Type': 'application/json',
    //                 'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
    //             }
    //         });
    //
    //         const responseOk = await GameFuseUtilities.requestIsOk(response)
    //         if (responseOk) {
    //             GameFuse.Log("GameFuseUser Get Attributes Success");
    //             this.attributes = GameFuseJsonHelper.formatUserAttributes(response.data.game_user_attributes);
    //         } else {
    //             GameFuseUtilities.HandleCallback(
    //                 response,
    //                 chainedFromLogin ? "Users have been signed in successfully" : "User attributes have been downloaded",
    //                 callback,
    //                 true
    //             );
    //         }
    //     } catch (error) {
    //         console.log(error)
    //         GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
    //     }
    //     // this.user = userObject
    //
    //     // return this.user
    // }
}

/* ---- V3/gameFuseFriendRequest.js ---- */
class GameFuseFriendRequest { // ==> refers to the Friendship rails model
    constructor(id, requestedAt, otherUser) {
        this.id = id
        this.requestedAt = requestedAt;
        this.otherUser = otherUser;
    }

    getOtherUser() {
        return this.otherUser;
    }

    getID() {
        return this.id;
    }

    getRequestedAt() {
        return this.requestedAt;
    }

    // Send a friend request
    static async send(username, callback = undefined) {
        try {
            let currentUser = GameFuseUser.CurrentUser;

            if(currentUser.getUsername() === username) {
                throw('Cannot send a friend request to yourself!');
            }

            GameFuse.Log("GameFuseUser sending friend request");

            const url = `${GameFuse.getBaseURL()}/friendships`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify({ username: username })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response)
            if (responseOk) {
                GameFuse.Log('GameFuseFriendRequest Send friend request Success!');

                // add this friend request to the front of the friend requests array
                currentUser.outgoingFriendRequests.unshift(
                    GameFuseJsonHelper.convertJsonToFriendRequest(response.data)
                );
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'friend request has been sent successfully' : response.data,
                callback,
                responseOk
            )
        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // cancel a friend request
    async cancel(callback) {
        try {
            GameFuse.Log(`GameFuseFriendRequest Cancel Friend Request with the user of username ${this.getOtherUser()?.getUsername()}`);
            const url = `${GameFuse.getBaseURL()}/friendships/${this.getID()}`;
            let currentUser = GameFuseUser.CurrentUser;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseUser Cancel Friend Request Success");

                // remove this friendship from the friend requests list
                currentUser.outgoingFriendRequests = currentUser.outgoingFriendRequests.filter(friendReq => friendReq.getID() !== this.getID())
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Friend request has been cancelled successfully' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // Accept a friend request
    accept(callback) {
        return this.respond('accepted', callback);
    }

    // Decline a friend request
    decline(callback) {
        return this.respond('declined', callback);
    }

    // Private internal method that responds to a friend request (either accepting or declining)
    async respond(acceptedOrDeclined, callback) {
        try {
            if(!(['accepted', 'declined'].includes(acceptedOrDeclined))){
                throw("first parameter must be 'accepted' or 'declined'");
            }

            GameFuse.Log(`GameFuseFriendRequest Accept Request for user with username ${this.getOtherUser()?.getUsername()}`);
            const url = `${GameFuse.getBaseURL()}/friendships/${this.getID()}`;
            const data = {
                friendship: {
                    status: acceptedOrDeclined
                }
            };

            let currentUser = GameFuseUser.CurrentUser;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseUser Get Friends Success");
                // remove from friend requests
                currentUser.incomingFriendRequests = currentUser.incomingFriendRequests.filter(friendReq => friendReq.getID() !== this.getID());

                if(acceptedOrDeclined === 'accepted'){
                    // add the user to the front of the friends list
                    currentUser.friends.unshift(this.getOtherUser()); // otherUser is a reference to the UserCache object
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `friend request has been ${acceptedOrDeclined} successfully` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }
}

/* ---- V3/gameFuseChat.js ---- */
class GameFuseChat {
    constructor(id, participants, messages){
        // NOTE: the participants parameter must come before messages so that the messages can access the participant user data in the UserCache.
        // See GameFuseJsonHelper.convertJsonToChat, and then see GameFuseJsonHelper.convertJsonToMessage
        this.id = id;
        this.participants = participants;
        this.messages = messages;
    }

    getID() {
        return this.id;
    }

    getMessages() {
        return this.messages;
    }

    getParticipants() {
        return this.participants;
    }

    // Use this method to create a new chat object and add a message to it. It will first search for an existing chat object before creating a new one.
    // recipients => array of usernames, user objects, or a group. Can be multiple in an array or a single object, the method will handle either appropriately.
    static async sendMessage(recipients, firstMessage, callback = undefined){
        try {
            recipients = Array.isArray(recipients) ? recipients : [recipients]
            let usernames, groupId;
            if (recipients.every(recipient => typeof (recipient) === 'string')) {
                usernames = recipients;
            } else if (recipients.every(recipient => recipient instanceof GameFuseUser)) {
                // note: we could use userIDs here, but seemed easier to have just usernames or groupID, without the backend needing to handle the added case of userIds.
                usernames = recipients.map(user => user.getUsername());
            } else if (recipients.every(recipient => recipient instanceof GameFuseGroup)) {
                groupId = recipients[0].getID();
            } else {
                throw('Recipients parameter must all be of the same type: IDs, usernames, GameFuseUser objects, or a GameFuseGroup object')
            }

            // NOTE: current user's username gets added on the backend if it is not already in the recipients parameter.
            let body;
            if(usernames != null){
                // for a direct chat between 2 or more users
                body = {
                    text: firstMessage,
                    usernames: usernames,
                }
            } else {
                // for a chat within an existing group
                body = {
                    text: firstMessage,
                    group_id: groupId
                }
            }
            let currentUser = GameFuseUser.CurrentUser;
            const url = `${GameFuse.getBaseURL()}/chats`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(body)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseUser sendMessage Success");

                // Add (and replace, if applicable) the chat to the front of the chats array (newest chats go first).
                // Even if it's an existing chat, we want to replace it since the new chat data from the API will be the most up-to-date version.
                let chatObject = GameFuseJsonHelper.convertJsonToChat(response.data);
                if(response.data.creator_type === 'Group'){
                    // group chat
                    currentUser.groupChats = currentUser.groupChats.filter(chat => chat.getID() !== chatObject.getID());
                    currentUser.groupChats.unshift(chatObject);
                } else {
                    // direct chat
                    currentUser.directChats = currentUser.directChats.filter(chat => chat.getID() !== chatObject.getID());
                    currentUser.directChats.unshift(chatObject);
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Chat and message added!' : response.data, // message from the api
                callback,
                !!responseOk
            )


        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // Use this method to send a message to an existing chat
    async sendMessage(messageText, callback = undefined){
        try {
            if(messageText == null || typeof messageText !== 'string' || messageText === ''){
                throw('message text must be a string of at least one character!')
            }

            let body = {
                message: {
                    chat_id: this.getID(),
                    text: messageText
                },
            }
            const url = `${GameFuse.getBaseURL()}/messages`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                },
                body: JSON.stringify(body)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseChat sendMessage success");
                // add the message to the front of the chat object messages array (newest messages go first)
                this.messages.unshift(GameFuseJsonHelper.convertJsonToMessage(response.data));
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Message sent!' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // Use this method to fetch older messages beyond the default 25 per chat that the API sends back.
    async getOlderMessages(page = 2, callback = undefined){
        try {
            if(typeof page !== 'number' || page < 2){
                throw('page parameter must be a number of 2 or more! page 1 comes back with the default data on sign in.');
            }

            const url = `${GameFuse.getBaseURL()}/messages/page/${page}?chat_id=${this.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseChat getOlderMessages success");

                // loop over these older messages and add them to the end of the messages array, since they are older.
                // For this to be accurate, the game developer must call this method in order of page number i.e. page 2, then page 3, then page 4, etc., not out of order.
                response.data.forEach(messageJson => {
                    this.messages.push(GameFuseJsonHelper.convertJsonToMessage(messageJson));
                })
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Page ${page} of messages received!` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // Loads the signed-in player's newest chats (with their newest messages) into
    // GameFuseUser.CurrentUser.getDirectChats() and getGroupChats(). Call it after sign in and whenever
    // you want to check for new messages.
    static async downloadChats(callback = undefined) {
        try {
            let currentUser = GameFuseUser.CurrentUser;
            const url = GameFuse.getBaseURL() + `/chats/page/1`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseChat downloadChats success");
                currentUser.directChats = response.data.direct_chats.map(chatJson => GameFuseJsonHelper.convertJsonToChat(chatJson));
                currentUser.groupChats = response.data.group_chats.map(chatJson => GameFuseJsonHelper.convertJsonToChat(chatJson));
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Chats received!' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // get chat objects from API, passing a "page number" to get chats other than the most recent 25.
    static async getOlderChats(page = 2, callback = undefined) {
        try {
            if (typeof page !== 'number' || page < 2) {
                throw ('Page parameter must be a number that is 2 or greater!')
            }

            let currentUser = GameFuseUser.CurrentUser;

            const url = GameFuse.getBaseURL() + `/chats/page/${page}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseChat getOlderChats success");

                // loop over the new chats and add them to the chats array, at the end of the array since they are older.
                response.data.direct_chats.forEach(chatJson => {
                    currentUser.directChats.push(GameFuseJsonHelper.convertJsonToChat(chatJson));
                })

                response.data.group_chats.forEach(chatJson => {
                    currentUser.groupChats.push(GameFuseJsonHelper.convertJsonToChat(chatJson));
                })
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Page ${page} of chats received!` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error)
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }
}

/* ---- V3/gameFuseMessage.js ---- */
class GameFuseMessage {
    constructor(id, text, createdAt, user, isRead, readBy) {
        this.id = id;
        this.text = text;
        this.createdAt = createdAt;
        this.isFromMe = GameFuseUser.CurrentUser.getID() === user.getID();
        this.user = user
        this.isRead = isRead
        this.readBy = readBy
    }

    getText() {
        return this.text;
    }

    getCreatedAt() {
        return this.createdAt;
    }

    getUserID() {
        return this.user?.getID();
    }

    getUser() {
        return this.user;
    }

    getIsFromMe() {
        return this.isFromMe;
    }
    
    getIsRead() {
        return this.isRead;
    }
    
    getReadBy() {
        return this.readBy;
    }
    
    getID() {
        return this.id;
    }
    
    async markAsRead(callback = undefined) {
        try {
            const currentUser = GameFuseUser.CurrentUser;
            const url = `${GameFuse.getBaseURL()}/messages/${this.getID()}/mark_as_read`;
    
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });
    
            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseMessage markAsRead success');
                if (!this.getReadBy().includes(currentUser.getID())) {
                    this.getReadBy().push(currentUser.getID());
                }
                this.isRead = true
            }
    
            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Message marked as read successfully` : response.data,
                callback,
                !!responseOk
            );
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(
                typeof response !== 'undefined' ? response : undefined,
                error.message,
                callback,
                false
            );
        }
    }
}

/* ---- V3/gameFuseGroup.js ---- */
class GameFuseGroup {
    constructor(id, name, groupType, canAutoJoin, isInviteOnly, maxGroupSize, memberCount, members = [], admins = [], joinRequests = [], invites = [], admins_only_can_create_attributes = true) {
        this.id = id;
        this.name = name;
        this.groupType = groupType;
        this.canAutoJoin = canAutoJoin;
        this.isInviteOnly = isInviteOnly;
        this.maxGroupSize = maxGroupSize;
        this.memberCount = memberCount;
        this.members = members; // should include everyone, including admins.
        this.admins = admins;
        this.invites = invites;
        this.joinRequests = joinRequests;
        this.attributes = [];
        this.admins_only_can_create_attributes = admins_only_can_create_attributes;
    };

    getID() {
        return this.id;
    }

    getName() {
        return this.name;
    }

    getCanAutoJoin() {
        return this.canAutoJoin;
    }

    getIsInviteOnly() {
        return this.isInviteOnly;
    }

    getMaxGroupSize() {
        return this.maxGroupSize;
    }

    getMemberCount() {
        return this.memberCount;
    }

    // TODO: without a specific member object, how are we going to be able to include things like joinedAt?
    getMembers() {
        // TODO: if the members aren't downloaded yet, should this download them...? No...
        return this.members;
    }

    getAdmins() {
        return this.admins;
    }

    getJoinRequests() {
        return this.joinRequests;
    }

    getInvites() {
        return this.invites;
    }
    
    getGroupType() {
        return this.groupType;
    }

    static async downloadAvailableGroups(callback = undefined) {
        try {
            GameFuse.Log('Downloading available group');
            let currentUser = GameFuseUser.CurrentUser;

            const url = `${GameFuse.getBaseURL()}/groups`
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseGroup download available groups success");

                // add all the groups to the available groups array
                currentUser.downloadedAvailableGroups = []; // a fresh list each time, not the old one with these added again
                response.data.groups.forEach((groupData) => {
                    currentUser.downloadedAvailableGroups.push(GameFuseJsonHelper.convertJsonToGroup(groupData));
                });
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully downloaded data for ${response.data.length} different groups` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    static async create(attributes, callback = undefined) {
        try {
            GameFuse.Log('Creating a group')

            let expectedKeys = ['name', 'maxGroupSize', 'canAutoJoin', 'isInviteOnly'];
            let actualKeys = Object.keys(attributes)

            let missingKeys = expectedKeys.filter(expectedKey => !actualKeys.includes(expectedKey))
            if(missingKeys.length > 0){
                throw(`The attributes hash is missing the following keys: ${missingKeys.join(', ')}`);
            }

            const url = `${GameFuse.getBaseURL()}/groups`;
            const data = {
                name: attributes.name,
                max_group_size: attributes.maxGroupSize,
                can_auto_join: attributes.canAutoJoin,
                is_invite_only: attributes.isInviteOnly,
                admins_only_can_create_attributes: attributes.admins_only_can_create_attributes,
                group_type: attributes.groupType || 'default'
            };
            let currentUser = GameFuseUser.CurrentUser;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            let groupObject; // have to declare it up here for it to be present in the HandleCallback function.
            if (responseOk) {
                GameFuse.Log("GameFuseGroup create Success");
                // add this group to the user's groups array
                groupObject = GameFuseJsonHelper.convertJsonToGroup(response.data);
                currentUser.groups.unshift(groupObject);
                currentUser.downloadedAvailableGroups.unshift(groupObject);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `group with name ${groupObject.getName()} has been created successfully` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async userIsAdmin(user){
        let admins = this.getAdmins();
        if(admins.length === 0){
            // this means we need to download full data.
            await this.downloadFullData(() => console.log(`downloaded full data for group '${this.getName()}'`));
            admins = this.getAdmins();
        }

        return admins.find(admin => admin.getID() === user.getID());
    }

    async update(attributesToUpdate, callback = undefined) {
        try {
            GameFuse.Log(`Updating group with name ${this.getName()}`);
            let currentUser = GameFuseUser.CurrentUser;

            if(!(await this.userIsAdmin(currentUser))) {
                throw('You must be an admin to update a group!')
            }

            let allowedKeys = ['name', 'maxGroupSize', 'canAutoJoin', 'isInviteOnly'];
            let actualKeys = Object.keys(attributesToUpdate);
            let notAllowedKeys = actualKeys.filter(key => !allowedKeys.includes(key))

            if(notAllowedKeys.length > 0) {
                throw(`The following keys are not allowed in the attributesToUpdate hash for updating a group: ${notAllowedKeys.join(', ')}`);
            } else if (actualKeys.length === 0) {
                throw('You must pass at least one updatable key. See docs.')
            }

            // we could dynamically convert these to snake case using something like str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);,
            // but it seems much clearer/more readable to simply create a map like below.
            let keyMapping = {
                name: 'name',
                maxGroupSize: 'max_group_size',
                canAutoJoin: 'can_auto_join',
                isInviteOnly: 'is_invite_only'
            }

            // we can use all the keys in the attributes hash, since we verified that there were no disallowed keys above.
            let updateParams = {};
            for (let key in attributesToUpdate) {
                let snakeCaseKey = keyMapping[key];
                updateParams[snakeCaseKey] = attributesToUpdate[key];
            }
            
            let data = {group: updateParams}
            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup update Success');

                // update the group object with the response data from the API
                this.assignAttributes(response.data);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `group with name ${this.getName()} has been updated successfully` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async destroy(callback = undefined) {
        try {
            GameFuse.Log(`Destroying group with name ${this.getName()}`);
            let currentUser = GameFuseUser.CurrentUser;
            if(!(await this.userIsAdmin(currentUser))){
                throw('You must be an admin to destroy a group!');
            }

            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup destroy group success');
                // remove the object from the state.
                currentUser.groups = currentUser.groups.filter(group => group.getID() !== this.getID());
                currentUser.downloadedAvailableGroups = currentUser.downloadedAvailableGroups.filter(group => group.getID() !== this.getID());
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `group with name ${this.getName()} has been destroyed successfully` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async downloadFullData(callback = undefined) {
        try {
            GameFuse.Log(`Getting full data for group with name ${this.getName()}`);

            let currentUser = GameFuseUser.CurrentUser;
            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup downloadFullData success');
                // instead of creating a new object, update this object, so that the game developer can continue using the reference they already have from the GroupCache.
                let data = response.data;

                this.assignAttributes(data);

                // Handle join requests and invites after assigning the above attributes so that we can pass in the updated object instance to create these objects.
                // Note that this data will not be returned from the API if the current user isn't an admin of the group.
                if(data.join_requests) { this.joinRequests = data.join_requests.map(joinRequestData => GameFuseJsonHelper.convertJsonToGroupJoinRequest(joinRequestData, this, null)); }
                if(data.invites) { this.invites = data.invites.map(inviteData => GameFuseJsonHelper.convertJsonToGroupInvite(inviteData, this, null, null)); }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Full data retrieved successfully for the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async join(callback = undefined) {
        try {
            // don't do the validations here (ex. auto-joinable, etc.), let the backend do it in case something has changed since the group data was pulled.
            GameFuse.Log(`Current user is attempting to join the group with name ${this.getName()}`);
            let currentUser = GameFuseUser.CurrentUser;

            const url = `${GameFuse.getBaseURL()}/group_connections`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(
                    {
                        group_connection: {
                            group_id: this.getID(),
                            user_id: currentUser.getID(),
                            status: 'accepted',
                            action_type: 'join'
                        },
                    }
                )
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup join success');
                this.members.unshift(currentUser); // add current user to the members list
                currentUser.groups.unshift(this); // add this group to the current user's group list
                this.memberCount += 1; // bump the memberCount by 1
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully joined the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async requestToJoin(callback = undefined) {
        try {
            // don't do the validations here (ex. auto-joinable, etc.), let the backend do it in case something has changed since the group data was pulled.
            GameFuse.Log(`Current user is requesting to join the group with name ${this.getName()}`);
            let currentUser = GameFuseUser.CurrentUser;

            const url = `${GameFuse.getBaseURL()}/group_connections`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_connection: {
                        group_id: this.getID(),
                        user_id: currentUser.getID(),
                        status: 'pending',
                        action_type: 'join_request'
                    },
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                if(response.data.status === 'accepted'){
                    GameFuse.Log('GameFuseGroup requestToJoin ==> led to an actual join due to the group being auto joinable.');
                    // this means that the group was auto-joinable, so the person was automatically made a member.
                    this.members.unshift(currentUser); // add current user to the members list
                    currentUser.groups.unshift(this); // add this group to the current user's group list
                    this.memberCount += 1; // bump the memberCount by 1
                } else {
                    GameFuse.Log('GameFuseGroup requestToJoin Success.');
                    // This is the expected behavior. Make a join request object and add it to their join requests.
                    currentUser.groupJoinRequests.unshift(GameFuseJsonHelper.convertJsonToGroupJoinRequest(response.data, this, currentUser));
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully joined the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async invite(userOrUsername, callback = undefined) {
        try {
            let username = (userOrUsername instanceof GameFuseUser) ? userOrUsername.getUsername() : userOrUsername;

            let currentUser = GameFuseUser.CurrentUser;
            GameFuse.Log(`The current user with username ${currentUser.getUsername()} is inviting user with username ${username} to the group with name ${this.getName()}`);

            const url = `${GameFuse.getBaseURL()}/group_connections`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_connection: {
                        group_id: this.getID(),
                        inviter_id: currentUser.getID(),
                        status: 'pending',
                        action_type: 'invite'
                    },
                    username: username
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup invite sent with success');
                let personInvitedObj;
                if(userOrUsername instanceof GameFuseUser){
                    personInvitedObj = userOrUsername;
                } else {
                    // create the data from the api response
                    personInvitedObj = GameFuseJsonHelper.convertJsonToUser(response.data.user);
                }

                let groupInvite = GameFuseJsonHelper.convertJsonToGroupInvite(response.data, this, personInvitedObj, currentUser);

                // add the invite to the group.
                this.invites.unshift(groupInvite);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully invited user ${username} to the group ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async leave(callback = undefined) {
        try {
            let currentUser = GameFuseUser.CurrentUser;
            GameFuse.Log(`The current user with username ${currentUser.getUsername()} is leaving group ${this.getName()}`);

            const url = `${GameFuse.getBaseURL()}/group_connections/leave/${this.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup leave success');
                currentUser.groups = currentUser.groups.filter(group => group.getID() !== this.getID());  // remove the group from myGroups
                this.members = this.members.filter(member => member.getID() !== currentUser.getID())
                this.admins = this.admins.filter(admin => admin.getID() !== currentUser.getID())
                this.memberCount -= 1;
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully left the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async removeMember(userToRemove, callback = undefined) {
        try {
            GameFuse.Log(`Removing user with username ${userToRemove?.getUsername()} from group with name ${this.getName()}`);

            const url = `${GameFuse.getBaseURL()}/group_connections/remove_member/${userToRemove?.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_id: this.getID()
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup removeMember success');
                this.members = this.members.filter(member => member.getID() !== userToRemove.getID());
                this.memberCount -= 1;
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully removed user ${userToRemove?.getUsername()} from the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async makeMemberAdmin(userObj, callback = undefined) {
        try {
            GameFuse.Log(`Making user with username ${userObj?.getUsername()} an admin for the group with name ${this.getName()}`);

            const url = `${GameFuse.getBaseURL()}/group_connections/make_admin/${userObj?.getID()}`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_id: this.getID()
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup makeMemberAdmin success');

                // add this user to the admins list
                this.admins.unshift(userObj);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully made user with username ${userObj?.getUsername()} an admin for the group with name ${this.getName()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    async sendMessage(message, callback = undefined) {
        return GameFuseChat.sendMessage(this, message, callback)
    }

    assignAttributes(updatedAttributes) {
        Object.assign(this, {
            id: updatedAttributes.id,
            name: updatedAttributes.name,
            canAutoJoin: updatedAttributes.can_auto_join,
            isInviteOnly: updatedAttributes.is_invite_only,
            maxGroupSize: updatedAttributes.max_group_size,
            memberCount: updatedAttributes.member_count,
            members: updatedAttributes.members ? updatedAttributes.members.map(memberData => GameFuseJsonHelper.convertJsonToUser(memberData)) : this.members,
            admins: updatedAttributes.admins ? updatedAttributes.admins.map(adminData => GameFuseJsonHelper.convertJsonToUser(adminData)) : this.admins
        });
    }

    // The group's data as last loaded by getAttributes: [{ id, key, value, creatorId, canEdit }]
    getLoadedAttributes() {
        return this.attributes;
    }

    static attributesFromApi(data) {
        const list = Array.isArray(data) ? data : (data?.attributes || []);
        return list.map(attr => ({
            id: attr.id,
            key: attr.key,
            value: attr.value,
            creatorId: attr.creator_id,
            canEdit: attr.can_edit,
        }));
    }

    /**
     * Get all attributes of the group
     */
    async getAttributes(callback = undefined) {
        try {
            GameFuse.Log(`Fetching attributes for group with name ${this.getName()}`);
            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}/attributes`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken(),
                },
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup getAttributes success');
                this.attributes = GameFuseGroup.attributesFromApi(response.data);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully fetched attributes for group ${this.getName()}` : response.data,
                callback,
                !!responseOk
            );
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false);
        }
    }

    /**
     * Create a new attribute for the group
     */
    async createAttribute(attribute, callback = undefined) {
        try {
            GameFuse.Log(`Creating a new attribute for group ${this.getName()}`);
            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}/add_attribute`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken(),
                },
                body: JSON.stringify({
                    attributes: [attribute],
                }),
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup createAttribute success');
                // the server answers with every attribute the group now has
                this.attributes = GameFuseGroup.attributesFromApi(response.data);
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully created attribute '${attribute.key}' for group ${this.getName()}` : response.data,
                callback,
                !!responseOk
            );
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false);
        }
    }

    /**
     * Modify an existing attribute of the group
     */
    async modifyAttribute(key, newValue, callback = undefined) {
        try {
            GameFuse.Log(`Modifying attribute '${key}' for group ${this.getName()}`);
            const url = `${GameFuse.getBaseURL()}/groups/${this.getID()}/modify_attribute`;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken(),
                },
                body: JSON.stringify({
                    key: key,
                    value: newValue,
                }),
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroup modifyAttribute success');
                const attribute = this.attributes.find(attr => attr.key === key);
                if (attribute) {
                    attribute.value = newValue;
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully modified attribute '${key}' for group ${this.getName()}` : response.data,
                callback,
                !!responseOk
            );
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false);
        }
    }
}

/* ---- V3/gameFuseGroupInvite.js ---- */
class GameFuseGroupInvite {

    constructor(id, group, user, inviter){
        this.id = id;
        this.group = group;
        this.user = user;
        this.inviter = inviter;
    }
    getID() {
        return this.id;
    }

    getUser() {
        return this.user;
    }

    getGroup() {
        return this.group;
    }

    getInviter() {
        return this.inviter;
    }

    async update(status, callback = undefined) {
        if(!this.inviteIsForCurrentUser()){
            throw('Only the user who was invited can accept or reject this group invite')
        }
        if(!['accepted', 'declined'].includes(status)){
            throw("Status must be either 'accepted' or 'declined'")
        }

        try {
            GameFuse.Log(`updating group invite to ${status}`);
            let currentUser = GameFuseUser.CurrentUser;
            const url = `${GameFuse.getBaseURL()}/group_connections/${this.getID()}`
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_connection: {
                        status: status,
                        action_type: 'update'
                    },
                    connection_type: 'invite'
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseGroup update group invite successful");

                // regardless of whether status is 'accepted' or 'rejected', remove invite from the user and the group.
                let group = this.getGroup();
                currentUser.groupInvites = currentUser.groupInvites.filter(invite => invite.getID() !== this.getID());
                group.invites = group.invites.filter(invite => invite.getID() !== this.getID());
                if(status === 'accepted'){
                    currentUser.groups.unshift(group); // add this group to the current user's group array
                    group.members.unshift(currentUser); // add this current user to the group's members array
                    group.memberCount += 1; // bump the member count by 1
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully updated group join request status to ${status} for the user with username ${this.getUser().getUsername()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    accept(callback = undefined) {
        return this.update('accepted', callback)
    }

    decline(callback = undefined) {
        return this.update('declined', callback)
    }

    async cancel(callback = undefined) {
        let currentUser = GameFuseUser.CurrentUser;
        if (this.getInviter().getID() !== currentUser.getID()) {
            throw ('Only the user who invited this person can cancel the invite!')
        }

        try {
            GameFuse.Log(`canceling group invite`);

            const url = `${GameFuse.getBaseURL()}/group_connections/cancel/${this.getID()}`
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroupInvite cancelled successfully');

                // remove the invite from the group
                let group = this.getGroup();
                group.invites = group.invites.filter(invite => invite.getID() !== this.getID());
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully updated group join request status to ${status} for the user with username ${this.getUser().getUsername()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    inviteIsForCurrentUser() {
        let inviteUserID = this.getUser().getID()
        let currentUserID = GameFuseUser.CurrentUser.getID();

        return inviteUserID === currentUserID;
    }
}

/* ---- V3/gameFuseGroupJoinRequest.js ---- */
class GameFuseGroupJoinRequest {

    constructor(id, group, user) {
        this.id = id;
        this.group = group;
        this.user = user;
    }

    getID() {
        return this.id;
    }

    getUser() {
        return this.user;
    }

    getGroup() {
        return this.group;
    }

    async update(status, callback = undefined) {
        if(!this.currentUserIsAdmin()){
            throw('Only group admins can accept or reject group join requests')
        }

        try {
            GameFuse.Log(`updating group join request to ${status}`);


            const url = `${GameFuse.getBaseURL()}/group_connections/${this.getID()}`
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                },
                body: JSON.stringify({
                    group_connection: {
                        status: status,
                        action_type: 'update'
                    },
                    connection_type: 'join_request'
                })
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log("GameFuseGroup update group connection successful");

                // regardless of whether status is 'accepted' or 'declined', remove join request from group.
                let group = this.getGroup();
                group.joinRequests = group.joinRequests.filter(joinRequest => joinRequest.getID() !== this.getID());
                if(status === 'accepted'){
                    // add the user to the group members state array, bump up the member count.
                    let user = this.getUser();
                    group.members.unshift(user);
                    group.memberCount += 1;
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully updated group join request status to ${status} for the user with username ${this.getUser().getUsername()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    accept(callback = undefined) {
        return this.update('accepted', callback)
    }

    decline(callback = undefined) {
        return this.update('declined', callback)
    }

    // cancel(callback). The old form cancel(status, callback) still works; status was never used.
    async cancel(status = undefined, callback = undefined) {
        if (typeof status === 'function') { callback = status; }
        let currentUser = GameFuseUser.CurrentUser;
        if(currentUser.getID() !== this.getUser().getID()) {
            throw('Only the person who sent this join request can cancel it!')
        }

        try {
            GameFuse.Log(`canceling group join request`);

            const url = `${GameFuse.getBaseURL()}/group_connections/cancel/${this.getID()}`
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGroupJoinRequest deleted successfully');

                // remove join request from user's array
                currentUser.groupJoinRequests = currentUser.groupJoinRequests.filter(joinRequest => joinRequest.getID() !== this.getID());
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? `Successfully updated group join request status to ${status} for the user with username ${this.getUser().getUsername()}` : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    currentUserIsAdmin() {
        let adminIDs = this.getGroup().getAdmins().map(admin => admin.getID());
        let currentUserID = GameFuseUser.CurrentUser.getID();

        return adminIDs.includes(currentUserID)
    }
}

/* ---- V3/gameFuseGameRound.js ---- */
class GameFuseGameRound {
    constructor(id, gameID, gameType, startTime, endTime, score, place, metadata, multiplayerGameRoundID, rankings = null) {
        this.id = id;
        this.gameID = gameID;
        this.gameType = gameType;
        this.startTime = startTime;
        this.endTime = endTime;
        this.score = score;
        this.place = place;
        this.metadata = metadata;
        this.multiplayerGameRoundID = multiplayerGameRoundID;
        this.rankings = rankings;
    }

    getID() {
        return this.id;
    }

    getGameID() {
        return this.gameID;
    }

    getGameType() {
        return this.gameType;
    }

    getStartTime() {
        return this.startTime;
    }

    getEndTime() {
        return this.endTime;
    }

    getDuration() {
        if(this.getEndTime() == null || this.getStartTime() == null){
            return undefined;
        } else {
            // getTime() returns time in milliseconds, so divide by 1000 to get actual seconds
            return (this.getEndTime().getTime() - this.getStartTime().getTime()) / 1000
        }
    }

    getScore() {
        return this.score;
    }

    getPlace() {
        return this.place;
    }

    getMetadata() {
        return this.metadata;
    }

    getMultiplayerGameRoundID() {
        return this.multiplayerGameRoundID;
    }

    isMultiplayer() {
        return this.multiplayerGameRoundID != null; // if there is an ID, this will return true. If it is null or undefined, it will return false.

    }

    getRankings() {
        return this.rankings;
    }

    getNumberOfPlayers() {
        if(this.isMultiplayer()){
            return this.getRankings().length; // multiplayer games have 1 entry for each player in the `rankings` array.
        } else {
            return 1; // single player games have only 1 player
        }
    }

    // originalMultiplayerRound => the game round to which we are adding more players (optional)
    // otherUserObj => the player that we are adding (optional)
    // createOptions => hash of attributes that the game round will be created with.
    static async create(createOptions, callback = null, otherUserObj = null, originalMultiplayerRound = null) { // otherUserObj is 3rd parameter because it will not be used by game developers
        try {
            GameFuse.Log('Creating a game round')

            let allowedKeys = ['gameType', 'gameUserID', 'metadata', 'startTime', 'endTime', 'multiplayer', 'multiplayerGameRoundID', 'place', 'score'];
            let requiredKeys = ['gameType', 'gameUserID']
            // a round is for the signed-in player unless told otherwise
            if (createOptions.gameUserID == null) {
                createOptions = { ...createOptions, gameUserID: (otherUserObj || GameFuseUser.CurrentUser).getID() };
            }
            let actualKeys = Object.keys(createOptions);

            let notAllowedKeys = actualKeys.filter(key => !allowedKeys.includes(key));
            let missingKeys = requiredKeys.filter(requiredKey => !actualKeys.includes(requiredKey));

            if(notAllowedKeys.length > 0) {
                throw(`the following keys are not allowed in the options hash for creating a game round: ${notAllowedKeys.join(', ')}`)
            } else if (missingKeys.length > 0) {
                throw(`The options hash is missing the following required keys: ${missingKeys.join(', ')}`);
            }

            let isForMultiplayer = !!(createOptions.multiplayer || createOptions.multiplayerGameRoundID);

            // we can use all the keys in the createOptions hash at this point, since we verified that there were no disallowed keys above.
            // however, we will skip over 'multiplayer', since it is handled above and is not an explicit attribute of the game round that belongs in createParams.

            let createParams = {};
            for (let camelCaseKey in createOptions) {
                if(camelCaseKey === 'multiplayer') { continue }
                let snakeCaseKey = this.gameRoundOptionsKeyMapping()[camelCaseKey];
                createParams[snakeCaseKey] = createOptions[camelCaseKey];
            }

            let data = { game_round: createParams, multiplayer: isForMultiplayer }
            const url = `${GameFuse.getBaseURL()}/game_rounds`;

            let currentUser = GameFuseUser.CurrentUser;
            const response = await GameFuseUtilities.processRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseGameRound create Success");

                // add this to the user's game rounds array
                let userToModify = otherUserObj || currentUser;
                let createdGameRound = GameFuseJsonHelper.convertJsonToGameRound(response.data);

                userToModify.gameRounds.unshift(createdGameRound);

                if(createOptions.multiplayerGameRoundID && originalMultiplayerRound){
                    // this means that we are adding a player to an existing multiplayer round object,
                    // so we must update the rankings attribute on the original multiplayer round to include this new player.
                    originalMultiplayerRound.rankings = createdGameRound.rankings;
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Game round created!' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    addPlayer(userObjToAdd, extraMetadata = null, callback = null) {
        if(!this.isMultiplayer()){
            throw('Cannot add another player to a single player round!');
        }

        let createOptions = {
            multiplayer: true,
            multiplayerGameRoundID: this.getMultiplayerGameRoundID(),
            gameUserID: userObjToAdd.getID(),
            metadata: extraMetadata,
            gameType: this.getGameType()
        }

        return this.constructor.create(createOptions, callback, userObjToAdd, this);
    }

    async update(attributesToUpdate, callback = undefined) {
        try {
            GameFuse.Log('Creating a game round')

            // a more limited set of keys than the create endpoint
            let allowedKeys = ['metadata', 'startTime', 'endTime', 'place', 'score'];
            let actualKeys = Object.keys(attributesToUpdate);

            let notAllowedKeys = actualKeys.filter(key => !allowedKeys.includes(key));

            if (notAllowedKeys.length > 0) {
                throw (`the following keys are not allowed in the options hash for creating a game round: ${notAllowedKeys.join(', ')}`)
            }

            // we can use all the keys in the attributesToUpdate hash at this point, since we verified that there were no disallowed keys above.
            let updateParams = {};
            for (let camelCaseKey in attributesToUpdate) {
                let snakeCaseKey = this.constructor.gameRoundOptionsKeyMapping()[camelCaseKey];
                updateParams[snakeCaseKey] = attributesToUpdate[camelCaseKey];
            }

            let data = {game_round: updateParams}

            const url = `${GameFuse.getBaseURL()}/game_rounds/${this.getID()}`;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': GameFuseUser.CurrentUser.getAuthenticationToken()
                },
                body: JSON.stringify(data)
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);

            if (responseOk) {
                GameFuse.Log("GameFuseGameRound update Success");

                // update the game round object with the response data returned from the API
                let updatedRoundData = response.data;
                Object.assign(this, {
                    id: updatedRoundData.id,
                    gameID: updatedRoundData.game_id,
                    gameType: updatedRoundData.game_type,
                    startTime: updatedRoundData.start_time && new Date(updatedRoundData.start_time),
                    endTime: updatedRoundData.end_time && new Date(updatedRoundData.end_time),
                    score: updatedRoundData.score,
                    place: updatedRoundData.place,
                    metadata: updatedRoundData.metadata,
                    multiplayerGameRoundID: updatedRoundData.multiplayer_game_round_id,
                    rankings: updatedRoundData.multiplayer_game_round_id == null ? [] : this.constructor.buildRankings(updatedRoundData.rankings)
                })
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'game round has been created successfully' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }


    async destroy(callback = undefined) {
        try {
            GameFuse.Log('Destroying game round');

            const url = `${GameFuse.getBaseURL()}/game_rounds/${this.getID()}`;
            let currentUser = GameFuseUser.CurrentUser;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGameRound destroy game round success');

                // remove the object from the state.
                currentUser.gameRounds = currentUser.gameRounds.filter(gameRound => gameRound.getID() !== this.getID());
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Game Round destroyed successfully' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    // Loads the signed-in player's game rounds (newest first, 100 a page) into GameFuseUser.CurrentUser.getGameRounds().
    // options: { gameType, page }. Both are optional.
    static async downloadGameRounds(callback = undefined, options = {}) {
        try {
            let currentUser = GameFuseUser.CurrentUser;
            const query = new URLSearchParams();
            if (options.gameType) query.set('game_type', options.gameType);
            if (options.page) query.set('page', String(options.page));
            const url = `${GameFuse.getBaseURL()}/game_rounds${query.toString() ? `?${query}` : ''}`;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication-token': currentUser.getAuthenticationToken()
                }
            });

            const responseOk = await GameFuseUtilities.requestIsOk(response);
            if (responseOk) {
                GameFuse.Log('GameFuseGameRound downloadGameRounds success');
                const rounds = response.data.game_rounds.map(roundData => GameFuseJsonHelper.convertJsonToGameRound(roundData));
                if (options.page && options.page > 1) {
                    currentUser.gameRounds.push(...rounds);
                } else {
                    currentUser.gameRounds = rounds;
                }
            }

            GameFuseUtilities.HandleCallback(
                response,
                responseOk ? 'Game rounds received!' : response.data, // message from the api
                callback,
                !!responseOk
            )
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(undefined, (error?.message ?? String(error)), callback, false)
        }
    }

    static buildRankings(apiData) {
        if (apiData == null) return [];
        return apiData.map(rankingData => {
            return {
                score: rankingData.score,
                place: rankingData.place,
                startTime: rankingData.start_time && new Date(rankingData.start_time),
                endTime: rankingData.end_time && new Date(rankingData.end_time),
                user: GameFuseJsonHelper.convertJsonToUser(rankingData.user)
            }
        })
    }

    static gameRoundOptionsKeyMapping() {
        return {
            gameId: 'game_id',
            gameUserID: 'game_user_id',
            multiplayerGameRoundID: 'multiplayer_game_round_id',
            gameType: 'game_type',
            place: 'place',
            score: 'score',
            startTime: 'start_time',
            endTime: 'end_time',
            metadata: 'metadata'
        }
    }
}

/* ---- V3/gameFuseFiles.js ---- */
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

/* ---- GameFuse Errors (V3/gameFuseErrors.js, added by `npm run build`) ---- */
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
/* ---- end of GameFuse Errors ---- */

/* ---- GameFuse Multiplayer (V3/gameFuseMultiplayer.js, added by `npm run build`) ---- */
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
/* ---- end of GameFuse Multiplayer ---- */

/* ---- GameFuse P2P Multiplayer (V3/gameFuseP2PMultiplayer.js, added by `npm run build`) ---- */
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
/* ---- end of GameFuse P2P Multiplayer ---- */

if (typeof module !== "undefined" && module.exports) { module.exports = { GameFuse, GameFuseUser, GameFuseStoreItem, GameFuseLeaderboardEntry, GameFuseUtilities, GameFuseException, GameFuseJsonHelper, GameFuseFriendRequest, GameFuseChat, GameFuseMessage, GameFuseGroup, GameFuseGroupInvite, GameFuseGroupJoinRequest, GameFuseGameRound, GameFuseFiles, GameFuseFile, GameFuseErrors, GameFuseMultiplayer, GameFuseRoom, GameFuseMsgpack, GameFuseP2PMultiplayer, GameFuseP2PSession }; }
