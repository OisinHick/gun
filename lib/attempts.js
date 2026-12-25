// gun/lib/attempts.js: limits how many wrong passwords one client may try. Used by env.pass().
//
// After LIMIT different wrong passwords a client is refused, even with the right one, until WINDOW
// has passed since its first wrong password. The same wrong password only counts once, so a browser that keeps
// sending an outdated login does not lock itself out.
//
// attempts(req) takes an HTTP request, or a WebSocket from lib/wire.js, and returns
//   blocked()   true when this client has to wait
//   wrong(text) count a wrong password
//   right()     forget the wrong ones
// attempts.address(req) returns the address that a client is counted under.
const crypto = require('crypto');
const net = require('net');

const LIMIT = 10;
// All clients behind one proxy together. Without it, someone on a private network could make up a new
// X-Forwarded-For for each guess.
const PROXY_LIMIT = 100;
const WINDOW = 1000 * 60 * 15;
const MAX_CLIENTS = 10000;
const clients = new Map(); // key -> {since, guesses: Set of digests}

function attempts(req) {
	const socket = socketAddress(req);
	const client = attempts.address(req);
	const limits = [[client, client ? LIMIT : PROXY_LIMIT]];
	if (client !== socket) {
		limits.push(['proxy ' + socket, PROXY_LIMIT]);
	}
	return {
		blocked: () => limits.some(([key, limit]) => (recent(key) || { guesses: '' }).guesses.size >= limit),
		wrong: (text) => {
			const digest = crypto.createHash('sha256').update(text).digest('base64');
			limits.forEach(([key]) => {
				let entry = recent(key);
				if (!entry) {
					if (clients.size >= MAX_CLIENTS) {
						clients.delete(clients.keys().next().value); // the oldest
					}
					clients.set(key, (entry = { since: Date.now(), guesses: new Set() }));
				}
				entry.guesses.add(digest);
			});
		},
		right: () => clients.delete(client)
	};
}
attempts.WINDOW = WINDOW;

function recent(key) {
	const entry = clients.get(key);
	if (entry && Date.now() - entry.since > WINDOW) {
		clients.delete(key);
		return;
	}
	return entry;
}

// The address of the client. X-Forwarded-For only counts when the connection comes from a private
// address, so from a proxy, and then only its last entry: the client can write the others itself.
attempts.address = function (req) {
	const socket = socketAddress(req);
	if (socket && require('./fence').ip(socket, 'public')) {
		return group(socket);
	}
	const header = req && req.headers && req.headers['x-forwarded-for'];
	const last = typeof header === 'string' ? header.slice(-128).split(',').pop().trim() : '';
	return net.isIP(last) ? group(last) : group(socket);
};

function socketAddress(req) {
	const socket = (req && (req.socket || req._socket)) || '';
	return ('' + (socket.remoteAddress || '')).replace(/^::ffff:(?=\d+\.)/i, '');
}
// One IPv6 customer has at least a /64, so count that as one client.
function group(address) {
	if (!net.isIPv6(address) || /\./.test(address)) {
		return address;
	}
	const [left, right] = address.replace(/%.*$/, '').split('::');
	const head = left ? left.split(':') : [];
	const tail = right ? right.split(':') : [];
	const words =
		right === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail];
	return words
		.slice(0, 4)
		.map((word) => parseInt(word, 16).toString(16))
		.join(':');
}

module.exports = attempts;
