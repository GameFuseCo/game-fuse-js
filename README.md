# Game Fuse Javascript
Use Game Fuse Javascript in your JS Game project to easily add authenticaion, user data, leaderboards, in game stores and more all without writing and hosting any servers, or writing any API code. Its never been easier to store your data online! Game Fuse is always free for hobby and small indie projects. With larger usage there are metered usage fees.

## What's new

- **Sign in with Steam:** `GameFuse.signInWithSteam(ticket, callback)` signs a player in with their Steam account, with no email or password. Players carry their Steam name and avatar, and `downloadSteamFriends` lists their Steam friends who play your game, and `linkSteam` links a Steam account to a player who already has an account. See [Sign in with Steam](#sign-in-with-steam).
- **Realtime multiplayer:** `GameFuseMultiplayer` is built into `gameFuseFull.min.js`. It covers matchmaking queues, private rooms with a 6-character code, messages both ways and reconnecting after a drop. Your game logic runs on GameFuse's servers. See [Multiplayer](#multiplayer) below and the [docs](https://docs.gamefuse.co/Multiplayer/overview/).
- **P2P Multiplayer:** `GameFuseP2PMultiplayer` is built into `gameFuseFull.min.js`. GameFuse matches the players and makes the game round, the players send game data straight to each other, and one player's game is the host. No room code and no multiplayer server to pay for. See [P2P Multiplayer](#p2p-multiplayer) below.
- **Game files:** `GameFuse.downloadFile('maps/forest.webp')` downloads a file you uploaded on the Files tab of your game, in memory or kept on the device with `{ store: true }`. See [Game files](#game-files).
- **Catch errors:** one line, `GameFuse.catchErrors()`, sends your game's errors to the Errors tab of your game on the GameFuse dashboard. See [Catch errors](#catch-errors).
- **AI coding tools (MCP):** connect Claude Code, Cursor and others to your GameFuse games. See [AI coding tools (MCP)](#ai-coding-tools-mcp).
- **Friends, chat, groups and game rounds** are now in `gameFuseFull.min.js` too. See [Friends, chat, groups and game rounds](#friends-chat-groups-and-game-rounds).
- **Docs:** everything is at https://docs.gamefuse.co.

## Getting Started
The first step of integrating GameFuse with your project, is to make an account at https://www.gamefuse.co.
After creating your account, add your first game and note the ID and API Token.
With this setup, you can now connect via your game client. Check the most recently updated docs at: https://docs.gamefuse.co.

### PixiJs, BabylonJs, etc
If your game engine has an editable HTML file, you can paste the following in the <head> tag of the HTML document:
```
<script src="https://cdn.jsdelivr.net/gh/GameFuseCo/game-fuse-js@102a0e40880c153a4b11d3e713a43dc55bf37546/gameFuseFull.min.js"></script>
```

That one file is the whole SDK: sign in, user data, store, leaderboards, friends, chat, groups, game rounds, the error catcher and realtime multiplayer. It talks to GameFuse's v3 API. The link is pinned to one commit so your game does not change under you; to update, swap in the newest commit from this repo. You do not need the files in `V2/` or the separate files in `V3/` (they are the source the one file is built from).

In Node 22 or later, or with a bundler, copy `gameFuseFull.js` into your project:

```
const { GameFuse, GameFuseUser } = require('./gameFuseFull.js');
```

### Playcanvas
Playcanvas has a different method, in your scene, go to the settings wheel on the top bar, then click on "external scripts" on the left panel that is opened, then paste the following in a new enty: "https://cdn.jsdelivr.net/gh/GameFuseCo/game-fuse-js@102a0e40880c153a4b11d3e713a43dc55bf37546/gameFuseFull.min.js". This effectivly does the same thing as the prior method on build. If you would like to see an example in action, check out https://playcanvas.com/editor/scene/1799045


## Connecting to Game Fuse

The first step in using GameFuse after it is installed and your account is regestered is to run the SetUpGame function. After this step you can run other functions to register users, sign in users, read and write game data.

In any script on your first scene you can run:

```

start () {
    var gameID = 'Your Game ID Here';
    var gameToken 'your Game Token Here';

    # 3rd param is the function below, GameFuse will call this function when it is done connecting your game
    let self = this;
    GameFuse.setUpGame(gameID, gameToken, function(message,hasError){self.gameSetUp(message,hasError)}, true);
}



gameSetUp(message, hasError) {
    if (hasError)
    {
        console.log("Error connecting game: "+message);
    }
    else
    {
        console.log("Game Connected Successfully")
        foreach (GameFuseStoreItem storeItem in GameFuse.GetStoreItems())
        {
            console.log(storeItem.GetName() + ": " + storeItem.GetCost());
        }
    }
}

```

After completion of this GameFuse function, for this code example, we print out names and costs of all the store items in your virtual store. This prooves the initial sync worked. Note this will only print out store items if you added some on your GameFuse dashboard.

## Signing game users up

Enable users to sign up in your JS game with the following code. They will be saved on your GameFuse Game and can then login from other devices since the data is saved online.
Add a method on a script on your sign up scene after you have collected your inputted username and password. Maybe this is on a a button function for a 'submit' or 'register' button.
Username is mandatory but it is just for display. Later sign in attempts will use email not username

```
#Feed in your users email, username and password here
signUp (email, password, password_confirmation, username) {
	#5th parameter is the callback when execution is complete
    let self = this;
  	GameFuse.signUp(this.userEmail, "password", "password", this.username, function(message,hasError){self.signedUp(message,hasError)});
}

signedUp(message, hasError) {
  	if (hasError)
  	{
    	console.log("Error signign up: "+message);
  	}
  	else
  	{
    	console.log("Signed Up: " + GameFuseUser.CurrentUser.GetName());
  	}
}
```

## Signing game users in


Signing In Follows the same protocal as signing up, just with different parateters. As always, there is a callback function to let you know your sign in has been successful or not.
Email and password (not username), will be used to sign in

```
#Feed in your users email and password here
signIn (email, password, SignedIn) {
	#3rd parameter is the callback when execution is complete
    let self = this;
  	GameFuse.signIn(this.userEmail, "password", function(message,hasError){self.signedIn(message,hasError)});
}

signedIn(message, hasError) {
  	if (hasError)
  	{
      	console.log("Error signign in: "+message);
  	}
  	else
  	{
      	console.log("Logged In: " + GameFuseUser.CurrentUser.GetName());
      	console.log("Current Credits: " + GameFuseUser.CurrentUser.GetCredits());
  	}
}
```

## Sign in with Steam

For a game on Steam (Electron, NW.js or any wrapper with a Steamworks library), players can sign in with their Steam account. There is no email or password, and the player is made the first time they sign in.

A game that runs in a browser tab (a Web Creator game included) cannot get a Steam ticket: use guests or email sign-in there.

### Set up

1. In Steamworks make a **publisher Web API key**: Users & Permissions, Manage Groups, your group, Create WebAPI Key. The key from steamcommunity.com/dev/apikey does not work. A publisher key can do more than check tickets, so make a group that holds only this game, with general permissions only, and make the key for that group.
2. On gamefuse.co open your game, then **Steam Integration**. Turn on **Enable Steam sign-in** and save your Steam App ID and the key. GameFuse checks the key with Steam when you save it.
3. Test with your own App ID (in `steam_appid.txt`) and a Steam account that owns the game or is in your Steamworks group. Valve's test App ID 480 does not work, because nobody can make a publisher key for it.

### Sign in

Steam must be running and the player signed in to it. Ask Steam for a session ticket for the identity `"gamefuse"`, hand it to GameFuse, and cancel the ticket when GameFuse has answered:

```js
// with steamworks.js
const client = require('steamworks.js').init(YOUR_STEAM_APP_ID);
const ticket = await client.auth.getAuthTicketForWebApi('gamefuse');

GameFuse.signInWithSteam(ticket.getBytes(), function (message, hasError) {
    ticket.cancel(); // Steam asks for this once the ticket has been used
    if (hasError) {
        console.log("Error signing in with Steam: " + message);
        console.log(GameFuse.getLastSteamError()); // { message, code, status, retryAfter }
    } else {
        const me = GameFuseUser.CurrentUser;
        console.log("Steam ID: " + me.getSteamID());          // "76561198000000001"
        console.log("Steam name: " + me.getSteamName());
        console.log("Steam avatar: " + me.getSteamAvatarUrl());
    }
});
```

steamworks.js runs in Node. In Electron, get the ticket in the main process and send `ticket.getBytes()` to the page over IPC, or turn on `nodeIntegration` so the sample above runs in the page.

- `signInWithSteam` takes the ticket as bytes (`Uint8Array`, `Buffer`, `ArrayBuffer` or an array of numbers) or as a hex string, in upper or lower case. GameFuse checks the ticket with Steam on its own servers, so your Steam Web API key never ships in the game.
- Ask Steam for a new ticket for each sign-in and send it straight away. A ticket that is cancelled, expired, for another app or made with another identity is refused, and GameFuse refuses a ticket it has already had.
- The promise `signInWithSteam` returns resolves when the call is done, **also when sign-in failed**. Read `hasError` in the callback: `await GameFuse.signInWithSteam(ticket, (message, hasError) => { if (hasError) throw new Error(message); })`.
- The answer is the same as for `GameFuse.signIn`: the player's credits, score, custom data, bought store items and friends are filled in. After sign in everything else works as for any player: the store, leaderboards, friends, chat, groups and multiplayer (`mp.useToken()`).
- A Steam sign-in does not replace the player's token, so the same Steam account on a second PC or a Steam Deck does not sign the first one out.
- The username is the Steam name in lower case with only letters, digits, space, dot, dash and underscore kept (`robin`), with the last 4 digits of the Steam ID added when that name is taken (`robin0001`), or `steam-000001` when the name cannot be used. `getSteamName()` is the name as Steam shows it.
- A player made by Steam sign-in has no email: `email` in the API's answer is an empty string.
- If your game passes a different identity to `getAuthTicketForWebApi`, send the same one as the third argument: `GameFuse.signInWithSteam(ticket, callback, "my-identity")`.

### Which players carry Steam fields

- `getSteamName()` and `getSteamAvatarUrl()` are set on every player with a Steam account that your game sees: friends, group members, chat participants. They are `undefined` for a player with no Steam account, and can be an empty string when Steam did not give them.
- `getSteamID()` is only set for the signed-in player and for Steam friends. Other players do not get each other's Steam ID.
- `getIsSteamUser()` is `true` when the player has a Steam account on them, `false` otherwise.

### Link Steam to a player who already has an account

A Steam sign-in is its own player. If your game had email or Google players before it went on Steam, link their Steam account once, and Steam sign-in finds that same player from then on:

```js
// the player is signed in by email (GameFuse.signIn) in the Steam build
GameFuseUser.CurrentUser.linkSteam(ticket.getBytes(), function (message, hasError) {
    ticket.cancel();
    if (hasError && GameFuse.getLastSteamError().code === "steam_already_linked") {
        // this Steam account already has its own player in your game
    }
});
```

`linkSteam(ticket, callback, identity)` fails with code `steam_already_linked` when that Steam account already has another player in this game, and `player_already_linked` when this player is linked to another Steam account. A guest cannot be linked.

### Steam friends who also play your game

```js
GameFuseUser.CurrentUser.downloadSteamFriends(function (message, hasError) {
    if (hasError) { console.log(message); return; }
    for (const friend of GameFuseUser.CurrentUser.getSteamFriends()) {
        console.log(friend.getUsername() + " is " + friend.getSteamName() + " on Steam");
    }
    if (GameFuseUser.CurrentUser.getSteamFriendsPrivate()) {
        console.log("This player's Steam friends list is private");
    }
});
```

- The list holds at most 200 players, by username. Each has signed in to your game with Steam at least once.
- Each one is a `GameFuseUser`, so you can send a GameFuse friend request (`friend.sendFriendRequest(callback)`), message them or invite them to a group.
- The list is empty with `getSteamFriendsPrivate()` true when the player's Steam friends list is private.
- `getSteamFriendsUnavailable()` says why the list is empty when it is not about privacy: `"not_steam_player"` (the signed-in player has no Steam account on them) or `"steam_not_set_up"` (the game has no Steam settings).
- The library keeps the list for 60 seconds and shares one request between calls made at the same moment. `downloadSteamFriends(callback, true)` asks the server again. The server asks Steam at most once in 5 minutes for one player, and answers 429 after 12 calls a minute.

### When a Steam call fails

`GameFuse.getLastSteamError()` is `null` after a call that worked, and `{ message, code, status, retryAfter }` after one that failed:

| `code` | Status | What it means |
| --- | --- | --- |
| `steam_not_set_up` | 422 | The game has no Steam App ID or Web API key saved on the dashboard. |
| `steam_key_refused` | 422 | Steam refused the game's Web API key or App ID. Fix it on the dashboard. |
| `steam_bad_ticket_format` | 422 | The ticket is not a hex string. |
| `steam_bad_identity` | 422 | The identity holds a character Steam does not take. |
| `steam_ticket_refused` | 401 | Steam refused the ticket. Ask Steam for a new one. |
| `steam_ticket_reused` | 401 | GameFuse has had this ticket already. Ask Steam for a new one. |
| `steam_already_linked`, `player_already_linked` | 409 | `linkSteam` only, see above. |
| `steam_busy`, `steam_unavailable` | 503 | Steam is slow or down. Try again after `retryAfter` seconds. |
| `game_not_found` | 404 | The game ID or token is wrong. |
| `game_disabled` | 402 | The game is turned off (see the developer's billing page). |
| `timeout` | none | GameFuse did not answer in 15 seconds (`GameFuse.steamRequestTimeoutMs`). |

A 429 (too many calls) is plain text and has no code; `retryAfter` is set.

### What is not included

GameFuse does not set Steam achievements, write to Steam leaderboards, use Steam lobbies or Steam Networking, or take Steam Wallet payments. Use Steamworks for those next to GameFuse.

Steam and Steamworks are trademarks of Valve Corporation. GameFuse is not affiliated with or endorsed by Valve.

## Creating store items on the web

To create store items on the web, navigate to your GameFuse.co home page, and sign in if you are not already
You can click on your Game on the homepage you want to add items for. On this page if you scroll down to the Store Items section, you will see + STORE ITEM button, here you can add in Name, Cost, Description, and Category. All are mandatory but do not need to used in your game. The store feature does not integrate real payment systems, this is for items you want your users to be able to "unlock" with in-game-currency or with achievements in the game. How you configure that is up to you.

## Using the store in your game

Store Items Library are downloaded upon SignIn() and SignUp(), The Items will be refreshed every time the user signs in or signs up again.
To access store items and attributes by calling  the following code. This doesnt sync them with the available items on the server, it is simply showing you the results downloaded on sign in or sign up.

```
for (const storeItem of GameFuse.getStoreItems()) {
    console.log(storeItem.GetName());  //FireBow
    console.log(storeItem.GetCategory()); //BowAndArrows
    console.log(storeItem.GetId()); //12
    console.log(storeItem.GetDescription());  //A bow and arrow item that shoots fire arrows
    console.log(storeItem.GetCost()); // 500 (credits)
}
```

To access purchased store items by your current logged in user call the following. Because these are downloaded on login, there is no callback for this! It is already available!
This will throw an error if you are not signed in already

```
const items = GameFuseUser.CurrentUser.getPurchasedStoreItems();
```

To Purchase a store item simply call the code below.
Because this function talks to the server, it will require a callback. If the user doesnt have enough credits on their account (see next section), the purchase will fail
This function will refresh the GameFuseUser.CurrentUser.purchasedStoreItems List with the new item

```
PurchaseItem(store_item){
  let self = this;
  console.log(GameFuseUser.CurrentUser.getPurchasedStoreItems().length); // Prints 0
  GameFuseUser.PurchaseStoreItem(GameFuse.GetStoreItems().First, function(message,hasError){self.PurchasedItemCallback(message,hasError)})
}

PurchasedItemCallback(message, hasError) {
  if (hasError)
  {
      console.log("Error purchasing item: "+message);
  }
  else
  {
      console.log("Purchased Item");
      console.log(GameFuseUser.CurrentUser.getPurchasedStoreItems().length); // Prints 1
  }
}
```


## Using Credits


Credits are a numeric attribute of each game user. It is a simple integer value.
You can add them manually and they are detracted automatically upon store item purchases
Below is a script to demonstrate the full lifecycle of credits on a signed in user. First it prints the credits your signed in user has, then prints the cost of the first store item, then it adds credits to your user. Because this syncs with the server, it requires a callback. Upon success, you will see the user now has more credits when logged. At this point in time you can then run the purchase store item function successfully.

```
Start(){
    let self = this;
    console.log(GameFuseUser.CurrentUser.getCredits());  // Prints 0
    console.log(GameFuse.getStoreItems()[0].cost) // Prints 25 (or whatever you set your first item to on the web dashboard)
    GameFuseUser.CurrentUser.AddCredits(50, function(message,hasError){self.AddCreditsCallback(message,hasError)});
}

AddCreditsCallback(message, hasError)
{
    if (hasError)
    {
        console.log("Error adding credits: " + message);
    }
    else
    {
      let self = this;
      console.log(GameFuseUser.CurrentUser.getCredits();  // Prints 50
      GameFuseUser.PurchaseStoreItem(GameFuse.GetStoreItems()[0], function(message,hasError){self.PurchasedItemCallback(message,hasError)})

    }

}

PurchasedItemCallback(message, hasError) {
  if (hasError)
  {
      console.log("Error purchasing item: "+message);
  }
  else
  {
      console.log("Purchased Item");
      console.log("Current Credits: " + GameFuseUser.CurrentUser.GetCredits());
  }
}

```
## Custom user data


Custom user data or Key Value pairs are a simple way to save any kind of data for a particular user.
Some examples might be {"world_2_unlocked":"true"}, {"player_color","red"}, {"favorite_food","Onion"}
These are downloaded to your system upon login, and synced when one is updated. You can access with GameFuseUser.CurrentUser.attributes

All values and keys must be strings. If you want to use other data structures like arrays, you could stringify the array on save, and convert the saved string to an array on load.

```
Start(){
    let self = this;
    console.log(GameFuseUser.CurrentUser.getAttributesKeys().length);  // Prints 0
    console.log(GameFuseUser.CurrentUser.getAttributeValue("CURRENT_LEVEL") == ""); // Prints true
    GameFuseUser.CurrentUser.setAttribute("CURRENT_LEVEL", "5", function(message,hasError){self.SetAttributeCallback(message,hasError)});
}

SetAttributeCallback(message, hasError) {
  if (hasError)
  {
      console.log("Error setting attribute: "+message);
  }
  else
  {
      console.log(GameFuseUser.CurrentUser.getAttributeValue("CURRENT_LEVEL")); // Prints "5"
  }
}
```

## In game leaderboard

Leaderboards can be easily created within GameFuse
From the JS game client, a Leaderboard Entry can be added with a leaderboard_name, score, and extra_attributes (metadata) for the current signed in user
Leaderboards can be downloaded for a specific leaderboard_name, which would gather all the high scores in order for all users in the game or
Leaderboards can be downloaded for a specific user, so that you can download the current users leaderboard data for all leaderboard_names
The below example shows submitting 2 leaderboard entries, then retrieving them for the game, and for the current user


```
Start(){
  let self = this
  var extraAttributes = {};
  extraAttributes["deaths"] =  "15";
  extraAttributes["Jewels"] =  "12";
  GameFuseUser.CurrentUser.AddLeaderboardEntry("Game1Leaderboard",10, extraAttributes, function(message,hasError){self.LeaderboardEntryAdded(message,hasError)});
}

LeaderboardEntryAdded(message, hasError)
{
    let self = this;
    if (hasError)
    {
        print("Error adding leaderboard entry: " + message);
    }
    else
    {

        print("Set Leaderboard Entry 2");
        var extraAttributes = {};
        extraAttributes.["deaths"] = "25";
        extraAttributes.["Jewels"] = "15";

        GameFuseUser.CurrentUser.AddLeaderboardEntry("Game1Leaderboard", 7, extraAttributes, function(message,hasError){self.LeaderboardEntryAdded2(message,hasError)});

    }
}

LeaderboardEntryAdded2(message, hasError)
{
    let self = this;
    if (hasError)
    {
        print("Error adding leaderboard entry 2: " + message);
    }
    else
    {
        print("Set Leaderboard Entry 2");
        GameFuseUser.CurrentUser.GetLeaderboard(5, true, function(message,hasError){self.LeaderboardEntriesRetrieved(message,hasError)});
    }
}

LeaderboardEntriesRetrieved(message, hasError)
{
    if (hasError)
    {
        print("Error loading leaderboard entries: " + message);
    }
    else
    {
        let self = this;
        print("Got leaderboard entries for specific user!");
        for (const entry of GameFuse.Instance.leaderboardEntries) {
            console.log(entry.getUsername() + ": " + entry.getScore().toString() + ": " + entry.getLeaderboardName());
            const extraAttributes = entry.getExtraAttributes();
            for (const key in extraAttributes) { 
                console.log(key + ": " + extraAttributes[key]); 
            }

        }
        GameFuse.Instance.GetLeaderboard(5, true, "Game1Leaderboard", function(message,hasError){self.LeaderboardEntriesRetrievedAll(message,hasError)});

    }
}

LeaderboardEntriesRetrievedAll(message, hasError)
{
    if (hasError)
    {
        print("Error loading leaderboard entries: " + message);
    }
    else
    {
        let self = this;
        print("Got leaderboard entries for whole game!");
        for (const entry of GameFuse.Instance.leaderboardEntries) {
            console.log(entry.getUsername() + ": " + entry.getScore().toString() + ": " + entry.getLeaderboardName());
            const extraAttributes = entry.getExtraAttributes();
            for (const key in extraAttributes) { 
                console.log(key + ": " + extraAttributes[key]); 
            }

        }

    }
}
```

You can also clear all leaderboard entries for a particular leaderboard_name for the current user like this:

```
Start(){
  let self = this;
  var extraAttributes = {};
  extraAttributes["deaths"] = "15";
  extraAttributes["Jewels"] = "12";
  GameFuseUser.CurrentUser.AddLeaderboardEntry("Game2Leaderboard",10, extraAttributes, function(message,hasError){self.LeaderboardEntryAdded(message,hasError)});
}

LeaderboardEntryAdded(message, hasError)
{
    let self = this;
    if (hasError)
    {
        print("Error adding leaderboard entry: " + message);
    }
    else
    {
        print("Clear Leaderboard Entry 2");
        GameFuseUser.CurrentUser.ClearLeaderboardEntries("Game2Leaderboard", function(message,hasError){self.LeaderboardEntryCleared(message,hasError)});
    }
}

LeaderboardEntryCleared(message, hasError)
{
    if (hasError)
    {
        print("Error adding leaderboard entry: " + message);
    }
    else
    {
        print("User will no longer have leaderboard entries for 'Game2Leaderboard'");

    }
}
```


## Friends, chat, groups and game rounds

All of these need a signed-in player. Every call takes a last `callback(message, hasError)` and also returns a promise you can `await`.

```
// friends
GameFuseFriendRequest.send("kim", callback);                    // by username
GameFuseUser.CurrentUser.getIncomingFriendRequests()[0].accept(callback);   // or .decline(callback)
GameFuseUser.CurrentUser.getFriends();                          // GameFuseUser objects

// chat
GameFuseChat.sendMessage("kim", "rematch?", callback);          // a username, a list of usernames, or a group
GameFuseChat.downloadChats(callback);                           // load chats and new messages
GameFuseUser.CurrentUser.getDirectChats()[0].sendMessage("ok", callback);

// groups
GameFuseGroup.create({ name: "Red Team", maxGroupSize: 4, canAutoJoin: false, isInviteOnly: true }, callback);
const team = GameFuseUser.CurrentUser.getGroups()[0];
team.invite("ava", callback);
team.sendMessage("gg", callback);

// game rounds
GameFuseGameRound.create({ gameType: "Time Trial", score: 25, startTime: started, endTime: new Date() }, callback);
GameFuseGameRound.downloadGameRounds(callback);
```

Full pages: [friends](https://docs.gamefuse.co/JS%20Playcanvas%2C%20PixiJS%2C%20BabylonJS/friends/), [chat](https://docs.gamefuse.co/JS%20Playcanvas%2C%20PixiJS%2C%20BabylonJS/chat/), [groups](https://docs.gamefuse.co/JS%20Playcanvas%2C%20PixiJS%2C%20BabylonJS/groups/), [game rounds](https://docs.gamefuse.co/JS%20Playcanvas%2C%20PixiJS%2C%20BabylonJS/game%20rounds/).

## Multiplayer

GameFuse runs realtime multiplayer rooms for your game: matchmaking queues, private rooms with a 6-character code, and reconnecting after a dropped connection. Your game's own server-side logic (the "room code") runs on GameFuse's servers; this SDK is the client side.

The multiplayer client is `V3/gameFuseMultiplayer.js`. It is also included in `gameFuseFull.js` / `gameFuseFull.min.js`, so the script tag from Getting Started already has it. It has no dependencies: it uses the browser's (or Node 22+'s) `WebSocket` and `fetch`.

```
<!-- already included in gameFuseFull.min.js; on its own: -->
<script src="https://cdn.jsdelivr.net/gh/GameFuseCo/game-fuse-js@102a0e40880c153a4b11d3e713a43dc55bf37546/V3/gameFuseMultiplayer.js"></script>
```

In Node 22 or later (or with a bundler):

```
const { GameFuseMultiplayer } = require('./V3/gameFuseMultiplayer.js');
// or: import { GameFuseMultiplayer } from './V3/gameFuseMultiplayer.js';
```

### Joining a room

```
const mp = new GameFuseMultiplayer({ gameId: 'Your Game ID Here', gameToken: 'your Game Token Here' });
// After GameFuse.setUpGame(...) has finished you can leave them out: new GameFuseMultiplayer()

// Who is playing: a guest (made once, then remembered in this browser) ...
await mp.signInAsGuest();
// ... or the player who signed in with GameFuse.signIn / GameFuse.signUp:
// mp.useToken();                     // uses GameFuseUser.CurrentUser's authentication token
// mp.useToken(authenticationToken);  // or any GameFuse authentication token

// After a page reload, get back into the room this tab was in; otherwise join one.
const room = (await mp.resume()) ?? (await mp.joinQueue('1v1', { clientVersion: '1' }));

console.log(room.code, room.me);    // the room's code, and { id, name, seat }

room.on('players', (players) => drawPlayerList(players));   // [{ id, name, seat, connected }]
room.on('message', (type, data) => handleMessage(type, data));
room.on('reconnecting', () => showSpinner());
room.on('reconnected', () => hideSpinner());
room.on('closed', (reason, detail) => showMenu(reason));

room.send('move', { x: 1, y: 2 });
room.leave();
```

Other ways in:

```
const room = await mp.createRoom({ clientVersion: '1' });          // a private room: share room.code
const room = await mp.createRoom('superpong', { clientVersion: '1' }); // ... running a game mode's room code
const room = await mp.joinRoom('K7Q2XZ', { clientVersion: '1' });  // join a friend's room by code
mp.leaveQueue();                                                    // stop waiting in joinQueue
```

The options object you pass when joining reaches your room code as `player.options`.

A join that fails rejects with an `Error`; `error.code` says why when the server gave a reason: `'no_match'` (nobody else was found in time), `'rejected'` (your room code's `findRoom` turned the player away), `'cancelled'` (after `mp.leaveQueue()`), `'busy'` (the game is at its usage limit). Joining before `signInAsGuest()` / `useToken()` throws an error that says so.

### Events

| Event | Arguments | When |
|---|---|---|
| `message` | `(type, data)` | Your room code sent this player a message. Messages that arrive before you add a listener are kept and given to the first one. |
| `players` | `(players)` | Someone joined, left, dropped or came back. A listener added later gets the latest list at once. |
| `reconnecting` | `()` | The connection dropped; the client is getting back in by itself (`room.send` does nothing meanwhile). |
| `reconnected` | `()` | Back in the room. |
| `closed` | `(reason, detail)` | The player is out of the room for good. `reason` is `'left'` (room.leave()), `'ended'` (room code called `room.end`), `'kicked'` (`detail` is the reason room code gave), `'lost'` (could not reconnect in time), `'error'` (the server closed the room) or `'no_match'`. |

`room.on(event, listener)` returns a function that removes the listener. Messages are at most 4 KB and at most 60 a second per player. Pass `{ autoReconnect: false }` to the constructor to get `closed` (`'lost'`) at once instead of reconnecting.

### Uploading your room code

Room code is a JavaScript file that runs on GameFuse's servers. Upload it with the `gamefuse` command line tool:

```
npm i -g gamefuse
gamefuse multiplayer init --game-name pong   # makes a folder with starter room code for your game
gamefuse multiplayer deploy                  # run inside that folder: uploads the room code and makes it live
```

### Multiplayer docs

- Overview: https://docs.gamefuse.co/Multiplayer/overview/
- Quick start: https://docs.gamefuse.co/Multiplayer/quick%20start/
- Client reference: https://docs.gamefuse.co/Multiplayer/browser%20client/
- Room code reference: https://docs.gamefuse.co/Multiplayer/room%20code%20reference/
- Connection drops and rejoining: https://docs.gamefuse.co/Multiplayer/connection%20drops%20and%20rejoining/

## P2P Multiplayer

With P2P Multiplayer, GameFuse matches the players and makes the game round, and the players then send game data straight to each other. One player's game is the host: it holds the shared state, and every other player talks only to the host. There is no room code to upload and no multiplayer server runs the match, so there is no multiplayer server to pay for. If the host leaves or drops, another player becomes the host and the match goes on.

Choose P2P on your game's Multiplayer tab in the GameFuse dashboard. The client is `V3/gameFuseP2PMultiplayer.js`, class `GameFuseP2PMultiplayer`. It is in the same `gameFuseFull.min.js` as the rest of the SDK, so the script tag from Getting Started already has it. On its own it needs `V3/gameFuseMultiplayer.js` loaded first.

```
const p2p = new GameFuseP2PMultiplayer({ gameId: 'Your Game ID Here', gameToken: 'your Game Token Here' });
// After GameFuse.setUpGame(...) has finished you can leave them out: new GameFuseP2PMultiplayer()

await p2p.signInAsGuest();          // or p2p.useToken() for the player signed in with GameFuse.signIn

// Join the queue: you get a session as soon as you are in a room. The 'players' event says when others arrive.
const session = await p2p.joinQueue('1v1', { maxPlayers: 2, clientVersion: '1', options: { skin: 'red' } });

session.on('players', (players) => drawPlayerList(players));    // [{ id, name, seat, connected, options }]
session.on('host', (host, isMe) => console.log('the host is', host.name, isMe ? '(me)' : ''));
session.on('state', (state, patch) => draw(state));              // the shared state changed
session.on('message', (type, data, from) => {
  // On the host: apply what the players send, then change the shared state for everyone.
  if (session.isHost && type === 'move') {
    session.updateState({ positions: { [from.id]: data } });
  }
});
session.on('closed', (reason, detail) => showMenu(reason));

session.send('move', { x: 1, y: 2 });   // to the host (the host's own send comes back to itself)
```

Other ways in:

```
const session = await p2p.createRoom({ maxPlayers: 4, options: { skin: 'red' } });   // a private room: share session.code
const session = await p2p.joinRoom('K7M2QX', { options: { skin: 'blue' } });         // join a friend's room by code
p2p.leaveQueue();                                                                   // stop waiting in joinQueue
```

When the match is over, the host saves the results to the game round and closes the room for everyone:

```
if (session.isHost) {
  await session.end({ results: [{ userId: 12, score: 7, place: 1 }, { userId: 15, score: 3, place: 2 }] });
}
```

### The session

| | |
|---|---|
| `session.code` | The room's 6-character code. |
| `session.transport` | `'direct'` or `'relay'` (see below). |
| `session.me` | `{ id, name, seat }` |
| `session.players` | `[{ id, name, seat, connected, options }]`. `options` is what that player joined with. |
| `session.host`, `session.isHost` | The host player, and whether that is this player. |
| `session.state` | The shared state, an object. Read it anywhere; only the host changes it. |
| `session.round` | `null`, or `{ multiplayerGameRoundId, gameRoundIds }` once a second player is in. `gameRoundIds` has one game round id per player id. |
| `session.send(type, data)` | A message to the host. |
| `session.sendTo(playerId, type, data)` | A message to one player. |
| `session.broadcast(type, data)` | A message to everyone else. |
| `session.leave()` | Leave the match. |

Only the host can call these (as another player they throw `Only the host can ...`, with `error.code` `'not_host'`):

| | |
|---|---|
| `session.setState(state)` | Replace the whole shared state. |
| `session.updateState(patch)` | Change part of it. Objects are merged key by key, `null` removes a key, and anything else (lists too) replaces what was there. |
| `session.lock()` | Nobody else may join. |
| `session.kick(playerId, reason)` | Remove a player. They get `closed` with `'kicked'` and your reason. |
| `session.end({ results: [{ userId, score, place, metadata }], metadata })` | End the match for everyone and save the results. |

`lock`, `kick` and `end` return a promise.

| Event | Arguments | When |
|---|---|---|
| `players` | `(players)` | Someone joined, left, dropped or came back. |
| `host` | `(host, isMe)` | The host is first known, and whenever it changes. `session.isHost` is already up to date. |
| `message` | `(type, data, from)` | A message arrived. `from` is the player who sent it. |
| `state` | `(state, patch)` | The shared state changed (on the host too). `patch` is `null` when the whole state was replaced. |
| `round` | `(round)` | The game round was made, or a later player was added to it. |
| `reconnecting` | `()` | This player lost the host and is getting back, or the host is changing. `session.send` does nothing meanwhile. |
| `reconnected` | `()` | Connected again. |
| `connect_failed` | `(player)` | On the host only, on direct only: this player is in the room but their game could not connect to the host's in 20 seconds (some networks block direct connections). It only tells: kicking them or waiting is up to your game. |
| `closed` | `(reason, detail)` | Out of the match for good: `'left'`, `'ended'` (the host called `end`), `'kicked'` (`detail` is the host's reason), `'lost'` (could not connect or get back in time) or `'no_match'` (nobody else joined the queue within 180 seconds). |

`session.on(event, listener)` returns a function that removes the listener. Messages, and the latest `players`, `host`, `state` and `round`, that arrive before you add a listener are kept and given to the first one.

One message, or the whole state, is at most 48 KB as JSON; a bigger one throws an error. `maxPlayers` is 2 to 16, or 2 to 32 on relay (default 2).

On direct, players stop calling GameFuse once they are connected to each other: when everyone in the room is connected and the room is locked (the host called `lock`, or the room filled up), no player calls GameFuse again until the host calls `end`. A player who loses the connection calls GameFuse again only until they are back.

When the host changes, the new host keeps its copy of the state and sends it to everyone, so keep everything the match needs in `session.state`.

A join that fails rejects with an `Error`; `error.code` says why when GameFuse gave a reason: `'not_enabled'` (multiplayer is off for the game), `'wrong_setup'` (the game is not set to P2P or relay), `'country_not_allowed'`, `'plan_limit'` (the game has used its plan's P2P matchmaking for the month), `'not_found'` (no room with that code), `'full'`, `'no_match'`, `'no_direct'` (the game is set to P2P and there is no `RTCPeerConnection` here), `'cancelled'` (after `p2p.leaveQueue()`), `'busy'` (too many calls; try again in a moment).

### Relay

Some networks block direct connections between players. For those, set the game to relay on its Multiplayer tab: every message then goes through the GameFuse multiplayer server, which only passes it on. One player's game is still the host, and your game code stays the same: the client asks GameFuse which way the game is set up, and `session.transport` says `'direct'` or `'relay'`. Relay uses multiplayer server time, like room code on GameFuse's servers does.

For direct connections you can pass your own list of servers that help players find each other, for example with a TURN server: `new GameFuseP2PMultiplayer({ gameId, gameToken, iceServers: [{ urls: 'turn:turn.example.com', username: '...', credential: '...' }] })`.

### In Node

Browsers can make direct connections by themselves. Node cannot, so for a game set to P2P install `node-datachannel` in your project (relay needs nothing extra). The SDK is not on npm: copy the `V3` folder (or `gameFuseFull.js`) into your project.

```
npm install node-datachannel
```

```
const { GameFuseP2PMultiplayer } = require('./V3/gameFuseP2PMultiplayer.js');   // or from './gameFuseFull.js'
const p2p = new GameFuseP2PMultiplayer({ gameId: 'Your Game ID Here', gameToken: 'your Game Token Here' });
```

The client finds `node-datachannel` by itself, beside the SDK or in the folder your app is started in. To use another WebRTC package, pass its class: `new GameFuseP2PMultiplayer({ gameId, gameToken, RTCPeerConnection })`.

## Catch errors

GameFuse collects your game's errors so you can see them in the **Errors** tab of your game on the GameFuse dashboard, grouped, graphed and searchable, with an email when a new error shows up. Turn it on with one line at the start of your game:

```
GameFuse.catchErrors();
GameFuse.setUpGame(gameId, gameToken, callback);
```

It can be called before `setUpGame` has finished; errors wait until the game id and token are known. Options (all optional):

```
GameFuse.catchErrors({
    release: "1.0.3",             // your game's version, shown with each error
    captureConsoleErrors: true,   // also send console.error(...) calls (default false)
});
```

Send one yourself (an `Error` or a message, plus any details you want to see with it). This works without `catchErrors()`, but needs `setUpGame`:

```
try {
    loadLevel(2);
} catch (error) {
    GameFuse.sendError(error, { scene: "Level2" });
}
GameFuse.sendError("Save file was empty");
```

What gets caught:

- uncaught errors (`window` `'error'`) and unhandled promise rejections (`'unhandledrejection'`), as level `exception`;
- `GameFuse.sendError(...)`, as level `error`;
- `console.error(...)`, as level `error`, only with `captureConsoleErrors: true`.

Each error comes with the page URL, browser and OS (from the user agent), your `release`, and the signed-in GameFuse player, if there is one.

How it is sent: each error is first saved in `localStorage` (key `gamefuse_errors_<gameId>`), then sent in a batch about 2 seconds later. If it could not be sent (the player was offline, or the page was closed first), it is sent the next time the game calls `catchErrors()`, marked as from the last session. At most 50 errors are kept waiting, at most 30 are sent a minute, and the same error at most 5 times a minute. The error catcher never throws into your game and never reports its own failures.

It is in `gameFuseFull.js` / `gameFuseFull.min.js`. With the separate files, add `V3/gameFuseErrors.js` after `V3/gameFuseUser.js` and `V3/gameFuse.js`.

Docs: https://docs.gamefuse.co/Errors/overview/ (all docs: https://docs.gamefuse.co/).

## Game files

Game files are big files your game downloads while it runs (map backgrounds, music, models, level data), kept outside the build. You upload them in the **Files** tab of your game on the GameFuse dashboard or with `gamefuse files upload`; a game can only download them. They are not public: each download sends your game's **file key**. `GameFuse.setUpGame` fetches that key, so your code never holds it.

After `GameFuse.setUpGame`, download a file by the path shown on the Files tab:

```
// In memory only: nothing is kept on the device
const file = await GameFuse.downloadFile('maps/forest.webp');

// Also kept on this device (the browser's Cache Storage)
const file = await GameFuse.downloadFile('maps/forest.webp', { store: true });

picture.src = file.toObjectURL();   // for <img>, <audio>, <video> or a loader
const level = (await GameFuse.downloadFile('levels/level-12.json')).toJson();
```

With `{ store: true }` the next call asks GameFuse whether the file changed. If it did not, nothing is downloaded and the copy on the device is used. The copy is also used when there is no connection, when GameFuse is busy, or when a download limit is reached. Replace a file on the Files tab and players get the new one on their next call.

What you get back (`GameFuseFile`):

| | |
| --- | --- |
| `bytes` | the file as an `ArrayBuffer` |
| `path`, `type`, `size` | its path, content type and size in bytes |
| `fromDevice` | `true` when the copy on this device was used and nothing was downloaded |
| `onDevice` | `true` when a copy is kept on this device |
| `toBlob()`, `toText()`, `toJson()`, `toObjectURL()` | the file in the form you need |

The other calls:

```
await GameFuse.downloadFile(path, { store: true, refresh: true }); // download again even if the device has a copy
await GameFuse.isFileOnDevice(path);       // true or false
await GameFuse.deleteFileFromDevice(path); // remove one copy from this device (the file stays on GameFuse)
await GameFuse.clearFilesOnDevice();       // remove every copy of this game's files from this device
await GameFuse.getFileUrl(path);           // the full address with the key in it, for a tag or loader that must fetch it itself
```

Each call returns a promise that fails with a plain message (`There is no game file at maps/nope.webp...`). Like the rest of the library, each also takes a callback as its last argument, `function (message, hasError, result) {}`; with a callback the promise never fails.

```
GameFuse.downloadFile('maps/forest.webp', { store: true }, function (message, hasError, file) {
    if (hasError) { console.log(message); return; }
    picture.src = file.toObjectURL();
});
```

To keep files somewhere other than Cache Storage (on disk in Electron or Node, for example), give your own storage: `GameFuseFiles.setStorage({ get(key), put(key, { bytes, etag, type }), delete(key), clear(prefix) })`.

A game on GameFuse Hosting or in Web Creator can also load a file with no call and no key from the short address: `picture.src = '/_gamefuse/files/maps/forest.webp'`. Docs: https://docs.gamefuse.co/Game%20Files/loading%20files%20in%20your%20game/

## AI coding tools (MCP)

GameFuse has an MCP server, so AI coding tools (Claude Code, Cursor, Windsurf, VS Code and others) can read the GameFuse docs, change game settings, and upload and run multiplayer room code for you. See https://docs.gamefuse.co/Multiplayer/mcp%20server/ and https://docs.gamefuse.co/Multiplayer/for%20ai%20coding%20agents/.

Make an MCP key in the GameFuse dashboard (Account settings), then, with Claude Code, put it in place of `gfmcp_...`:

```
claude mcp add --transport http gamefuse https://gamefuse.co/mcp --header "Authorization: Bearer gfmcp_..."
```

## Running the tests

`npm test` runs everything below.

The SDK test (`test/sdk.test.mjs`) runs the built `gameFuseFull.min.js` against a real, local `game-fuse-rails` server: sign up, sign in, user data, store, leaderboards, friends, chat, groups and game rounds. It needs a system-admin service key on that server and is skipped without one:

```
GAMEFUSE_TEST_API_URL=http://localhost:3000/api/v3 GAMEFUSE_TEST_KEY_NAME=... GAMEFUSE_TEST_KEY_TOKEN=... npm test
```

The multiplayer tests use Node's built-in test runner (Node 22 or later) and the GameFuse multiplayer test stack from the `game-fuse-rails` repo (a fake GameFuse API plus the real multiplayer host). With `game-fuse-rails` checked out next to this repo and its `multiplayer/node_modules` installed:

```
npm test
```

If `game-fuse-rails/multiplayer` is somewhere else, point the tests at it: `GAMEFUSE_MULTIPLAYER_DIR=/path/to/game-fuse-rails/multiplayer npm test`. The tests start the stack on ports 3191 (API) and 2691 (multiplayer host) and stop it when they finish. If something else is using those ports, set `GF_TEST_RAILS_PORT` and `GF_TEST_HOST_PORT`.

The P2P Multiplayer tests (`test/p2p.test.mjs`) use the same stack, for both the direct and the relay setup. The direct ones make real connections between players with `node-datachannel`, which `npm install` puts in place.

The Steam tests (`test/steam.test.mjs`) need nothing else: they use a small stand-in GameFuse server on localhost. Run only them with `node --test test/steam.test.mjs`.

The game files tests (`test/files.test.mjs`) need nothing else either: they use a small stand-in GameFuse server on localhost. Run only them with `node --test test/files.test.mjs`.

The error catcher's tests (`test/errors.test.mjs`) need nothing else: they use a small fake errors endpoint on localhost. Run only them with `node --test test/errors.test.mjs`.

After changing any file in `V3/`, rebuild the one-file builds with `npm install && npm run build` (the tests check that `gameFuseFull.js` is up to date).

The older browser test pages for the rest of the SDK are in `V3/test_scripts`.


## Class Methods

Check each model below for a list of methods and attributes.

```
###GameFuse.js (game files)
GameFuse.downloadFile(string path, object options = { store: false, refresh: false }, Action < string, bool, GameFuseFile > callback = null);
GameFuse.getFileUrl(string path, Action < string, bool, string > callback = null);
GameFuse.isFileOnDevice(string path, Action < string, bool, bool > callback = null);
GameFuse.deleteFileFromDevice(string path, Action < string, bool, bool > callback = null);
GameFuse.clearFilesOnDevice(Action < string, bool > callback = null);

###GameFuseFile.js (what downloadFile gives)
path; bytes; type; size; fromDevice; onDevice;
toBlob(); toText(); toJson(); toObjectURL();

###GameFuseUser.js
your current signed in user can be retrieved with:
const user = GameFuseUser.CurrentUser;

IsSignedIn();
getID();
getAuthenticationToken();
getNumberOfLogins();
getLastLogin();
getUsername();
getScore();
getCredits();

addCredits(int credits, Action < string, bool > callback = null);
setCredits(int credits, Action < string, bool > callback = null);
addScore(int credits, Action < string, bool > callback = null);
setScore(int score, Action < string, bool > callback = null);
getAttributes();
getAttributesKeys();
getAttributeValue(string key);
setAttribute(string key, string value, Action < string, bool > callback = null);
setAttributes(object keysAndValues, Action < string, bool > callback = null);
setAttributeLocal(string key, string value);   // change it here only...
syncLocalAttributes(Action < string, bool > callback = null);   // ...then send every local change at once
removeAttribute(string key, Action < string, bool > callback = null);
getPurchasedStoreItems();
purchaseStoreItem(GameFuseStoreItem storeItem, Action < string, bool > callback = null);
purchaseStoreItem(int storeItemId, Action < string, bool > callback = null);
removeStoreItem(int storeItemID, bool reimburseUser, Action < string, bool > callback = null);
removeStoreItem(GameFuseStoreItem storeItem, bool reimburseUser, Action < string, bool > callback = null);
addLeaderboardEntry(string leaderboardName, int score, Dictionary extraAttributes = null, Action < string, bool > callback = null);
addLeaderboardEntry(string leaderboardName, int score, Action < string, bool > callback = null);
getLeaderboard(int limit, bool onePerUser, Action < string, bool > callback = null); //Get all leaderboard entries for current signed in user
clearLeaderboardEntries(string leaderboardName, Action < string, bool > callback = null);
refreshUserData(Action < string, bool > callback = null);   // load this player's data again
deleteUser(Action < string, bool > callback = null);        // delete the signed-in player's account (the GameFuse server does not allow this yet)
getFriends(); getIncomingFriendRequests(); getOutgoingFriendRequests();
getSteamID(); getSteamName(); getSteamAvatarUrl(); getIsSteamUser();   // set for a player with a Steam account (the ID only for yourself and Steam friends)
linkSteam(string or bytes ticket, Action < string, bool > callback = null, string identity = "gamefuse");   // link a Steam account to the signed-in player
downloadSteamFriends(Action < string, bool > callback = null, bool force = false);   // Steam friends who play this game (kept 60 seconds)
getSteamFriends(); getSteamFriendsPrivate(); getSteamFriendsUnavailable();
getDirectChats(); getGroupChats();
getGroups(); getGroupInvites(); getGroupJoinRequests(); getDownloadedAvailableGroups();
getGameRounds();
// on another player's GameFuseUser object:
sendFriendRequest(callback); unfriend(callback); sendMessage(string message, callback); inviteToGroup(GameFuseGroup group, callback);


###GameFuse.js
setUpGame(string gameId, string token, Action < string, bool > callback = null);
getGameId();
getGameName();
getGameDescription();
getStoreItems() //Gets all store items (your library)
signIn(string email, string password, Action < string, bool > callback = null);
signUp(string email, string password, string password_confirmation, string username, Action < string, bool > callback = null);
signInWithSteam(string or bytes ticket, Action < string, bool > callback = null, string identity = "gamefuse");
steamTicketToHex(bytes ticket, int length = undefined);   // lower-case hex
getLastSteamError();   // { message, code, status, retryAfter } of the last failed Steam call, or null
getLeaderboard(int limit, bool onePerUser, string LeaderboardName, Action < string, bool > callback = null); //Retrieves leaderboard for one specific Leaderboard Name
catchErrors({ release, captureConsoleErrors });  // send uncaught errors to the dashboard's Errors tab
sendError(Error or string errorOrMessage, object context = undefined);


###GameFuseStoreItem.js
getName();
getCategory();
getDescription();
getCost();
getId();

###GameFuseLeaderboardEntry.js
getUsername();
getScore();
getLeaderboardName();
getExtraAttributes();

###GameFuseFriendRequest.js
GameFuseFriendRequest.send(string username, callback);
getOtherUser(); getRequestedAt(); getID();
accept(callback); decline(callback);   // one you received
cancel(callback);                       // one you sent

###GameFuseChat.js / GameFuseMessage.js
GameFuseChat.sendMessage(recipients, string message, callback);  // a username, a list of usernames, GameFuseUser objects or a GameFuseGroup
GameFuseChat.downloadChats(callback);
GameFuseChat.getOlderChats(int page = 2, callback);
chat.getParticipants(); chat.getMessages(); chat.sendMessage(string message, callback); chat.getOlderMessages(int page = 2, callback);
message.getText(); message.getUser(); message.getCreatedAt(); message.getIsFromMe(); message.getIsRead(); message.getReadBy(); message.markAsRead(callback);

###GameFuseGroup.js
GameFuseGroup.create({ name, maxGroupSize, canAutoJoin, isInviteOnly, groupType }, callback);
GameFuseGroup.downloadAvailableGroups(callback);
getID(); getName(); getGroupType(); getCanAutoJoin(); getIsInviteOnly(); getMaxGroupSize(); getMemberCount();
getMembers(); getAdmins(); getInvites(); getJoinRequests();
downloadFullData(callback); join(callback); requestToJoin(callback); leave(callback);
invite(userOrUsername, callback); sendMessage(string message, callback);
update({ name, maxGroupSize, canAutoJoin, isInviteOnly }, callback); destroy(callback);           // admins
makeMemberAdmin(GameFuseUser user, callback); removeMember(GameFuseUser user, callback);             // admins
getAttributes(callback); getLoadedAttributes(); createAttribute({ key, value, others_can_edit }, callback); modifyAttribute(key, value, callback);
// GameFuseGroupInvite: getGroup(); getUser(); getInviter(); accept(callback); decline(callback); cancel(callback);
// GameFuseGroupJoinRequest: getGroup(); getUser(); accept(callback); decline(callback); cancel(callback);

###GameFuseGameRound.js
GameFuseGameRound.create({ gameType, score, place, startTime, endTime, metadata, multiplayer, multiplayerGameRoundID }, callback);
GameFuseGameRound.downloadGameRounds(callback, { gameType, page });
getID(); getGameType(); getStartTime(); getEndTime(); getDuration(); getScore(); getPlace(); getMetadata();
isMultiplayer(); getMultiplayerGameRoundID(); getRankings(); getNumberOfPlayers();
update({ score, place, startTime, endTime, metadata }, callback); destroy(callback);

###GameFuseMultiplayer.js
new GameFuseMultiplayer({ gameId, gameToken, apiUrl, autoReconnect });  // all optional after GameFuse.setUpGame
signInAsGuest();                    // async
useToken(string authenticationToken = GameFuseUser.CurrentUser's token);
joinQueue(string queue, object options = {});            // async, resolves with a GameFuseRoom
createRoom(string gameMode = "default", object options = {}); // async, resolves with a GameFuseRoom
joinRoom(string code, object options = {});              // async, resolves with a GameFuseRoom
leaveQueue();
resume();                           // async, resolves with a GameFuseRoom or null

###GameFuseRoom (from GameFuseMultiplayer)
code;                               // the room's 6-character code
me;                                 // { id, name, seat }
on(string event, function listener);   // 'message' | 'players' | 'reconnecting' | 'reconnected' | 'closed'; returns a remover
send(string type, any data);
leave();

###GameFuseP2PMultiplayer.js
new GameFuseP2PMultiplayer({ gameId, gameToken, apiUrl, iceServers, RTCPeerConnection, waitSeconds = 180, autoReconnect });  // all optional after GameFuse.setUpGame
signInAsGuest();                    // async
useToken(string authenticationToken = GameFuseUser.CurrentUser's token);
joinQueue(string queue, { maxPlayers = 2, clientVersion, options = {} });   // async, resolves with a session
createRoom({ maxPlayers = 2, options = {} });                               // async, resolves with a session
joinRoom(string code, { options = {} });                                    // async, resolves with a session
leaveQueue();

###The session (from GameFuseP2PMultiplayer)
code; transport;                    // the room's 6-character code; 'direct' | 'relay'
me;                                 // { id, name, seat }
players;                            // [{ id, name, seat, connected, options }]
host; isHost;                       // the host player; whether that is me
state;                              // the shared state
round;                              // null | { multiplayerGameRoundId, gameRoundIds }
closed; reconnecting;               // booleans
on(string event, function listener);   // 'players' | 'host' | 'message' | 'state' | 'round' | 'reconnecting' | 'reconnected' | 'closed'; returns a remover
send(string type, any data);
sendTo(number playerId, string type, any data);
broadcast(string type, any data);
setState(object state);             // host only
updateState(object patch);          // host only
lock();                             // host only, async
kick(number playerId, string reason);   // host only, async
end({ results: [{ userId, score, place, metadata }], metadata });   // host only, async
leave();
```