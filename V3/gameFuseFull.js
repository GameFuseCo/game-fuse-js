class GameFuse {
    static request;

    constructor() {
        this.id = "";
        this.token = "";
        this.name = "";
        this.description = "";
        this.verboseLogging = false;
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
        // return "http://localhost/api/v3";
        return "https://gamefuse.co/api/v3";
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
        this.Instance.setUpGamePrivate(gameId, token, callback, extraData);
    }

    setUpGamePrivate(gameId, token, callback = undefined, extraData={}) {
        this.setUpGameRoutine(gameId, token, callback, extraData);
    }

    async setUpGameRoutine(gameId, token, callback = undefined, extraData={}) {
        var body = `client_from_library=js&game_id=${gameId}&game_token=${token}`;
        if (extraData.seedStore == "seedStore") {
            body += "&seed_store=true";
        }
        this.Log(`GameFuse Setting Up Game Sending Request: ${GameFuse.getBaseURL()}/games/verify?${body}`);
        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/games/verify?${body}`);

        if (!response.data) {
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
        } else {
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has failed to set up!", callback, false);
            this.Log("GameFuse Downloading Store Items Failed");
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Game has been set up!", callback, true);
    }

    static getStoreItems() {
        return this.Instance.store;
    }

    static signIn(email, password, callback = undefined) {
        this.Instance.signInPrivate(email, password, callback);
    }

    async signInPrivate(email, password, callback = undefined) {
        await this.signInRoutine(email, password, callback);
    }

    async signInRoutine(email, password, callback = undefined) {
        this.Log(`GameFuse Sign In: ${email}`);
        if (GameFuse.getGameId() == null) {
            throw new Error("Please set up your game with GameFuse.SetUpGame before signing in users");
        }
        const formData = new FormData();
        formData.append("email", email);
        formData.append("password", password);
        formData.append("game_id", GameFuse.getGameId());
        const response = await GameFuseUtilities.processRequest(`${GameFuse.getBaseURL()}/sessions`, {
            method: "POST",
            body: formData
        });
        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
            this.Log(`GameFuse Sign In Success: ${email}`);
            GameFuseUser.CurrentUser.setSignedInInternal();
            GameFuseUser.CurrentUser.setScoreInternal(parseInt(response.data.score));
            GameFuseUser.CurrentUser.setCreditsInternal(parseInt(response.data.credits));
            GameFuseUser.CurrentUser.setUsernameInternal(response.data.username);
            GameFuseUser.CurrentUser.setLastLoginInternal(new Date(response.data.last_login));
            GameFuseUser.CurrentUser.setNumberOfLoginsInternal(parseInt(response.data.number_of_logins));
            GameFuseUser.CurrentUser.setAuthenticationTokenInternal(response.data.authentication_token);
            GameFuseUser.CurrentUser.setIDInternal(parseInt(response.data.id));
            GameFuseUser.CurrentUser.downloadAttributes(true, callback); // Chain next request - download users attributes
        } else {
            this.Log(`GameFuse Sign In Failure: ${email}`);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "User has been signed in successfully", callback, true);
        }
    }

    static signUp(email, password, password_confirmation, username, callback = undefined) {
        this.Instance.signUpPrivate(email, password, password_confirmation, username, callback);
    }

    signUpPrivate(email, password, password_confirmation, username, callback = undefined) {
        this.signUpRoutine(email, password, password_confirmation, username, callback);
    }

    async signUpRoutine(email, password, password_confirmation, username, callback = undefined) {
        console.log("GameFuse Sign Up: " + email);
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
                console.log("GameFuse Sign Up Success: " + email);

                GameFuseUser.CurrentUser.setSignedInInternal();
                GameFuseUser.CurrentUser.setScoreInternal(parseInt(response.data.score));
                GameFuseUser.CurrentUser.setCreditsInternal(parseInt(response.data.credits));
                GameFuseUser.CurrentUser.setUsernameInternal(response.data.username);
                GameFuseUser.CurrentUser.setLastLoginInternal(new Date(response.data.last_login));
                GameFuseUser.CurrentUser.setNumberOfLoginsInternal(parseInt(response.data.number_of_logins));
                GameFuseUser.CurrentUser.setAuthenticationTokenInternal(response.data.authentication_token);
                GameFuseUser.CurrentUser.setIDInternal(parseInt(response.data.id));
                await GameFuseUser.CurrentUser.downloadAttributes(true, callback); // Chain next request - download users attributes
            } else {
                console.log("GameFuse Sign Up Failure: " + email);
                await GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "User could not sign up: " + response.error, callback, false);
            }
        } catch (error) {
            console.error("GameFuse Sign Up Error: " + error);
            if (callback !== null)
                callback("An unknown error occurred: " + error, true);
        }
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

            const parameters = "?authentication_token=" + GameFuseUser.CurrentUser.getAuthenticationToken() + "&limit=" + limit.toString() + "&one_per_user=" + onePerUser.toString() + "&leaderboard_name=" + LeaderboardName.toString();
            const url = GameFuse.getBaseURL() + "/games/" + GameFuse.getGameId() + "/leaderboard_entries" + parameters;

            const response = await GameFuseUtilities.processRequest(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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
                        storeItem.extra_attributes,
                        parseInt(storeItem.game_user_id),
                        storeItem.created_at
                    ));
                }
            }

            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Leaderboard recieved", callback, true);
        } catch (error) {
            console.log(error);
            GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false);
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
                'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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

    getExtraAttributes() {
        const dictionary = this.extra_attributes
            .replace("\\", "")
            .replace("{", "")
            .replace("}", "")
            .replace(", ", ",")
            .replace(": ", ":")
            .split(",")
            .map(part => part.split(":"))
            .filter(part => part.length === 2)
            .reduce((acc, [key, value]) => {
                acc[key.replace("\"", "")] = value.replace("\"", "");
                return acc;
            }, {});
        return dictionary;
    }
}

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

class GameFuseUser { 

    constructor(signedIn = false, numberOfLogins = 0, lastLogin = undefined, authenticationToken = "",
        username = "", score = 0, credits = 0, id = 0, attributes = {}, purchasedStoreItems = []) {
        this.signedIn = signedIn;
        this.numberOfLogins = numberOfLogins;
        this.lastLogin = lastLogin;
        this.authenticationToken = authenticationToken;
        this.username = username;
        this.score = score;
        this.credits = credits;
        this.id = id;
        this.attributes = attributes;
        this.dirtyAttributes = {};
        this.purchasedStoreItems = purchasedStoreItems;
    }   

    static get CurrentUser() {
        if (!this._instance) {
            this._instance = new GameFuseUser();
        }
        return this._instance;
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

    getUsername() {
        return this.username;
    }

    getScore() {
        return this.score;
    }

    getCredits() {
        return this.credits;
    }

    getID() {
        return this.id;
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
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken(),
          credits: credits
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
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
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false);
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
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken(),
          credits: credits
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Credits Success: " + credits.toString());

          
          this.setCreditsInternal(parseInt(json.credits));
        } else {
          GameFuse.Log("GameFuseUser Set Credits Failure: " + credits.toString());
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Credits Added!", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false);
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
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken(),
          score: score
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Add Score Succcess: " + score.toString());

          this.SetScoreInternal(parseInt(response.data.score));
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Score has been added to user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false);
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
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken(),
          score: score
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Score Success: " + score.toString());

          this.SetScoreInternal(parseInt(response.data.score));
        }
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Score has been set for user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }


    async downloadAttributes(chainedFromLogin, callback=undefined) {
      try {
        GameFuse.Log("GameFuseUser get Attributes");

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const parameters = "?authentication_token=" + GameFuseUser.CurrentUser.getAuthenticationToken();
        const url = GameFuse.getBaseURL() + "/users/" + this.id + "/game_user_attributes" + parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Get Attributes Success");
          const game_user_attributes = response.data.game_user_attributes;
          this.attributes = {};
          for (const attribute of game_user_attributes) {
            this.attributes[attribute.key] = attribute.value;
          }
          await this.downloadStoreItems(chainedFromLogin, callback);
        } else {
          GameFuseUtilities.HandleCallback(
            response,
            chainedFromLogin ? "Users have been signed in successfully" : "User attributes have been downloaded",
            callback,
            true
          );
        }
      } catch (error) {
        console.log(error) 
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    getAttributes() {
      return this.attributes;
    }

    getAttributesKeys() {
      return this.attributes.keys();
    }

    getAttributeValue(key) {
      if (this.attributes[key]) {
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

    async syncLocalAttributes(callback = undefined)
    {
      this.setAttributes(this.attributes, callback, true);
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

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_game_user_attribute";
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken(),
          key: key,
          value: value
        };

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          },
          body: JSON.stringify(data)
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Set Attributes Success: " + key);
          this.attributes[key] = value;
          for (const [attributeKey, attributeValue] of Object.entries(this.attributes)) {
            console.log(attributeKey + "," + attributeValue);
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Attribute has been added to user", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    async setAttributes(newAttributes, callback = undefined, isFromSync = false) {

      try {

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_game_user_attribute";
        const data = {
          authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken()
        };

        const preparedAttributes = Object.entries(this.attributes).map(([key, value]) => ({ key, value }));
        const body = JSON.stringify({"attributes": preparedAttributes, authentication_token: GameFuseUser.CurrentUser.getAuthenticationToken()});

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken(),
          },
          body: body,
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response);
        if (responseOk) {

          for (const [key, value] of Object.entries(newAttributes)) {
            this.attributes[key] = value;
          }

          for (const [attributeKey, attributeValue] of Object.entries(this.attributes)) {
            console.log(attributeKey + "," + attributeValue);
          }

          if (isFromSync){
              this.dirtyAttributes = {}
          }
        }

        GameFuseUtilities.HandleCallback(response, "Attribute has been added to user", callback, true);
      } catch (error) {
        console.log(error);
        GameFuseUtilities.HandleCallback(undefined, error.message, callback, false);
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

        const parameters = "?authentication_token=" + GameFuseUser.CurrentUser.getAuthenticationToken() + "&game_user_attribute_key=" + key;
        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/remove_game_user_attributes" + parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Remove Attributes Success: " + key);

          const game_user_attributes = response.data.game_user_attributes;

          this.attributes = {}
          for (const attribute of game_user_attributes) {
            attributes.set(attribute.key, attribute.value);
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined,"Attribute has been removed", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    async downloadStoreItems(chainedFromLogin, callback=undefined) {
      try {
        GameFuse.Log("GameFuseUser Download Store Items");

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const parameters = "?authentication_token=" + GameFuseUser.CurrentUser.getAuthenticationToken();
        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/game_user_store_items" + parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
          }
        });

        const responseOk = await GameFuseUtilities.requestIsOk(response)
        if (responseOk) {
          GameFuse.Log("GameFuseUser Download Store Items Success");

          const game_user_store_items = response.data.game_user_store_items;

          this.purchasedStoreItems = []
          for (const item of game_user_store_items) {
            this.purchasedStoreItems.push(new GameFuseStoreItem(
              item.name,
              item.category,
              item.description,
              parseInt(item.cost),
              parseInt(item.id),
              item.icon_url
            ));
          }
        }

        GameFuseUtilities.HandleCallback(
          response,
          chainedFromLogin ? "Users have been signed in successfully" : "User store items have been downloaded",
          callback,
          true
        );
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }


    getPurchasedStoreItems() {
      return this.purchasedStoreItems;
    }

    purchaseStoreItem(storeItem, callback = undefined) {
      if (storeItem instanceof GameFuseStoreItem) {
        this.purchaseStoreItemRoutine(storeItem.getId(), callback);
      } else {
        this.purchaseStoreItemRoutine(storeItem, callback);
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

        const form = new FormData();
        form.append("authentication_token", GameFuseUser.CurrentUser.getAuthenticationToken());
        form.append("store_item_id", storeItemId.toString());

        const url =
          GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/purchase_game_user_store_item";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    removeStoreItem(storeItemID, reimburseUser, callback = undefined) {
      if (storeItemID instanceof GameFuseStoreItem) {
        removeStoreItemRoutine(storeItemID.getId(), reimburseUser, callback);
      } else {
        removeStoreItemRoutine(storeItemID, reimburseUser, callback);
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
          "?authentication_token=" +
          GameFuseUser.CurrentUser.getAuthenticationToken() +
          "&store_item_id=" +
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
            'authentication_token':GameFuseUser.CurrentUser.getAuthenticationToken()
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
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    addLeaderboardEntry(leaderboardName, score, extraAttributes = null, callback = undefined) {
      this.addLeaderboardEntryRoutine(leaderboardName, score, extraAttributes, callback);
    }

    async addLeaderboardEntryRoutine(leaderboardName, score, extraAttributes, callback = undefined) {
      try {
        GameFuse.Log("GameFuseUser Adding Leaderboard Entry: " + leaderboardName + ": " + score.toString());

        if (GameFuse.getGameId() == null) {
          throw new GameFuseException(
            "Please set up your game with GameFuse.SetUpGame before modifying users"
          );
        }

        const extraAttributesList = [];
        for (const [key, value] of Object.entries(extraAttributes)) {
          extraAttributesList.push(`"${key.toString()}": ${value.toString()}`);
        }
        const extraAttributesJson = `{${extraAttributesList.join(", ")}}`;

        const form = new FormData();
        form.append("authentication_token", GameFuseUser.CurrentUser.getAuthenticationToken());
        form.append("leaderboard_name", leaderboardName);
        form.append("extra_attributes", extraAttributesJson);
        form.append("score", score);

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/add_leaderboard_entry";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    clearLeaderboardEntries(leaderboardName, callback = undefined) {
      clearLeaderboardEntriesRoutine(leaderboardName, callback);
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
        form.append("authentication_token", GameFuseUser.CurrentUser.getAuthenticationToken());
        form.append("leaderboard_name", leaderboardName);

        const url = GameFuse.getBaseURL() + "/users/" + GameFuseUser.CurrentUser.id + "/clear_my_leaderboard_entries";

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'POST',
          headers: {
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

    getLeaderboard(limit, onePerUser, callback = undefined) {
      this.getLeaderboardRoutine(limit, onePerUser, callback);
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
          "?authentication_token=" +
          GameFuseUser.CurrentUser.getAuthenticationToken() +
          "&limit=" +
          limit.toString() +
          "&one_per_user=" +
          onePerUser.toString();

        const url =
          GameFuse.getBaseURL() +
          "/users/" +
          GameFuseUser.CurrentUser.id +
          "/leaderboard_entries" +
          parameters;

        const response = await GameFuseUtilities.processRequest(url, {
          method: 'GET',
          headers: {
            'authentication_token': GameFuseUser.CurrentUser.getAuthenticationToken()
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
              storeItem["extra_attributes"],
              parseInt(storeItem["game_user_id"]),
              storeItem["created_at"]
            ));
          }
        }

        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, "Store Item has been removed", callback, true);
      } catch (error) {
        console.log(error)
        GameFuseUtilities.HandleCallback(typeof response !== 'undefined' ? response : undefined, error.message, callback, false)
      }
    }

}

class GameFuseUtilities {
    static async HandleCallback(response, responseMessage, callback = undefined, success=true) {
        try {
            if (!success){
                callback(responseMessage,true)
            }
            else if (response == undefined) {

                callback(responseMessage, true)
            }
            else if (response.status >= 400) {
                console.error(`Request (${response.url}) had error: ` + response.data);
                if (callback !== null)
                    callback("An unknown error occurred: " + response.data, true);
            } else if (response.status === 299) {
                var errorString = response.data
                if (errorString.includes("has already been taken"))
                    errorString = "Username or email already taken";

                if (callback !== null)
                    callback(errorString, true);
            } else {
                if (callback !== null)
                    callback(responseMessage, false);
            }
        } catch (error) {
            console.error("response had error: ");
            console.log(error)
            if (callback !== null)
                callback("An unknown error occurred: " + error, true);
        }
    }

    static RequestIsSuccessful(response) {
        return response.status.toString()[0] ===  "2"
    }

    static async processRequest(url, options) {
      const response = await fetch(url, options);
      var data = "";
      if (GameFuseUtilities.RequestIsSuccessful(response)){
        data = await response.json();
      } else {
        data = await response.text();
      }
      response.data = data;
      return response;
    }

    static async requestIsOk(response){
        if (response.status.toString()[0] !==  "2") {
            return false
        }
        return response.ok
    }
}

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
        inner.onMessage("bye", (bye) => { this.closeDetail = bye.detail; });
        inner.onLeave((code) => this.socketClosed(inner, code));
        inner.onError(() => {}); // a socket error is always followed by a close, which is handled above
    }

    socketClosed(inner, code) {
        if (this.closed || inner !== this.inner) return;
        if (code === GameFuseRoom.CLOSE_LEFT) return this.close("left");
        if (GameFuseRoom.CLOSE_REASONS[code]) return this.close(GameFuseRoom.CLOSE_REASONS[code]);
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
