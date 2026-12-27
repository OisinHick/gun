// gun/lib/verify.js: optional plugin that checks WebSocket clients before they connect
// (secure connection, origin, token, custom check). Not loaded by lib/server.js.
//
// Set opt.verify, see the option list below. It installs opt.ws.verifyClient, and also
// sets it on the ws server when lib/wire.js created that already. Exports GUN.
const url = require('url');
const Gun = require('../gun');

const isPromise = (value) => Boolean(value) && typeof value.then === 'function';

/**
 * Verify the origin
 *
 * A function has to answer at once: a promise is refused, whatever it resolves to.
 *
 * @param  {RegExp|Array|String|Function} allowed   The allowed origins
 * @param  {String}              origin    String representation of the request URL
 * @return {Boolean}             Whether or not the origin is valid
 */
const verifyOrigin = function (allowed, origin) {
	let isValid = false;
	if (allowed instanceof RegExp) {
		allowed.lastIndex = 0; // with the flag `g` or `y`, test() starts where the last match ended
		isValid = allowed.test(origin);
	} else if (allowed instanceof Array) {
		isValid = allowed.indexOf(origin) !== -1;
	} else if (allowed instanceof Function) {
		isValid = allowed(origin);
	} else {
		isValid = allowed === origin;
	}
	return Boolean(isValid) && !isPromise(isValid);
};

/**
 * Verify the authentication header
 *
 * A function has to return `true` at once. For a check that takes time, use `verify.check`.
 *
 * @param  {Function|String} check       Check option passed in
 * @param  {String}          authToken   The auth token passed in query string
 * @param  {Object}          query       Full query string as an object
 * @return {Boolean}         Whether or not the auth header is valid
 */
const verifyAuth = function (check, authToken, query) {
	let isValid = false;
	if (check instanceof Function) {
		isValid = check(authToken, query);
	} else {
		isValid = check === authToken;
	}
	return isValid === true;
};

Gun.on('opt', function (context) {
	const opt = context.opt || {};
	const wsOpt = opt.ws || {};

	if (!opt.verify || opt.ws === false) {
		this.to.next(context);
		return;
	}

	/**
	 * Keys of opt.verify:
	 *   requireSecure: Boolean               refuse connections without TLS
	 *   allowOrigins:  Array|RegExp|String|Function
	 *   auth:          String|Function       expected token, or a function that checks it
	 *   authKey:       String                query string key of the token (default `authorization`)
	 *   check:         Function              extra check, called last
	 *   override:      Boolean               allow replacing an existing ws.verifyClient
	 */
	const verify = opt.verify;
	// Our own check from an earlier 'opt' event may be replaced: gun.opt() can be called many times.
	if (wsOpt.verifyClient && !wsOpt.verifyClient.isGunVerify && !verify.override) {
		throw Error('Cannot override existing verifyClient option in `ws` configuration.');
	}

	/**
	 * Attach a verifyClient to the WS configuration.
	 *
	 * @param  {Object}   info      Request information
	 * @param  {Function} callback  Called when verification is complete
	 */
	wsOpt.verifyClient = function (info, callback) {
		const errorCallback = (errorCode, message) => {
			callback(false, errorCode, message);
		};
		const successCallback = () => {
			callback(true);
		};

		// 0. Verify that the connection is secure
		if (verify.requireSecure && !info.secure) {
			errorCallback(400, 'Insecure connection');
			return;
		}

		// 1. Verify request origin
		if (verify.allowOrigins && !verifyOrigin(verify.allowOrigins, info.origin)) {
			errorCallback(403, 'Origin forbidden');
			return;
		}

		// 2. Check authentication
		if (verify.auth) {
			// Retrieve parameters from the query string
			// and convert into an object
			const queryUrl = url.parse(info.req.url, true);
			queryUrl.query = queryUrl.query || {};

			// Read the token from the query string key the user chose, or from `authorization`
			const token = verify.authKey ? queryUrl.query[verify.authKey] : queryUrl.query.authorization;

			// Check the token against the verification function
			if (!token || !verifyAuth(verify.auth, token, queryUrl.query)) {
				errorCallback(403, 'Forbidden');
				return;
			}
		}

		// Without a custom check, the client passes: every configured check succeeded.
		if (!verify.check) {
			successCallback();
			return;
		}

		// 3. Custom check. It can return a boolean or a promise of one, or return nothing and use a callback.
		const answer = (isValid) => {
			if (isValid === true) {
				successCallback();
			} else if (isValid === false) {
				errorCallback(400);
			}
		};
		const result = verify.check(info, successCallback, errorCallback);
		if (isPromise(result)) {
			result.then(answer, (error) => {
				console.error('The check of opt.verify failed:', error);
				errorCallback(500);
			});
		} else {
			answer(result);
		}
	};
	wsOpt.verifyClient.isGunVerify = true;
	context.opt.ws = wsOpt;
	// With `require('gun')`, lib/wire.js runs first and has created the ws server already.
	if (wsOpt.web && wsOpt.web.options) {
		wsOpt.web.options.verifyClient = wsOpt.verifyClient;
	}

	// Pass to next plugins
	this.to.next(context);
});

module.exports = Gun;
