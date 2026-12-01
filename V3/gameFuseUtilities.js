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