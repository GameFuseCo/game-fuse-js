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
