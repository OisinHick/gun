// gun/lib/multicast.js — UDP multicast mesh transport (Node only).
//
// Loaded by default from lib/server.js; opt out with {multicast: false} or
// MULTICAST=false. Joins a local-network multicast group (default
// 233.255.255.255; override via {multicast: {address, port, pack}}), sends
// a peer-discovery beacon every second (beacons are prefixed '2' so they
// never look like JSON DAM data), and bridges DAM messages between LAN
// peers through a Gun.Mesh: outgoing 'out' messages are rebroadcast on the
// socket, incoming ones are fed to mesh.hear().

let env;
const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
try {
	env = require('./env');
} catch (error) {}
const get = env
	? function (name) {
			return env[name];
		}
	: function () {};

Gun.on('create', function (root) {
	let mesh;
	let beaconId;
	let started;
	let timer;
	let socket;
	let dgram;
	let noop;
	let udp;
	let opt;
	this.to.next(root);
	opt = root.opt;
	if (opt.multicast === false) {
		return;
	}
	if ('' + get('MULTICAST') === 'false') {
		return;
	}

	udp = opt.multicast = typeof opt.multicast === 'object' && opt.multicast ? opt.multicast : {};
	udp.address = udp.address || '233.255.255.255';
	udp.pack = udp.pack || 50000; // UDP messages limited to 65KB.

	noop = function () {};
	let webPort;
	beaconId = '2' + Math.random().toString().slice(-8);
	mesh = opt.mesh = opt.mesh || Gun.Mesh(root);

	// `started` means "do not bind again": it is set once bound, and also once closed.
	try {
		dgram = require('dgram');
	} catch (error) {
		return;
	}
	udp.close = function () {
		started = 1;
		if (timer) {
			clearInterval(timer);
			timer = 0;
		}
		udp.peer = null; // or the mesh would keep messages for it
		try {
			if (socket) {
				socket.close();
			}
		} catch (error) {} // it was closed already
	};
	if (opt.web && typeof opt.web.once === 'function') {
		opt.web.once('close', udp.close);
	}

	// Use the web server's port when it is known; wait for it when the server is not listening yet.
	let webAddress;
	if (udp.port) {
		bind();
	} else if (opt.web && opt.web.address && (webAddress = opt.web.address()) && (webPort = webAddress.port)) {
		udp.port = webPort;
		bind();
	} else if (opt.web && typeof opt.web.once === 'function' && !opt.web.listening) {
		opt.web.once('listening', bind);
	} else {
		bind();
	}

	// Open the socket, join the group and start the beacon.
	function bind() {
		if (started) {
			return;
		}
		started = 1;
		const address = opt.web && opt.web.address && opt.web.address();
		udp.port = +(udp.port || (address && address.port) || opt.port || get('PORT') || 0) || 8765;
		socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
		socket.on('error', noop);
		socket.bind({ port: udp.port, exclusive: true }, () => {
			try {
				socket.setBroadcast(true);
				socket.setMulticastTTL(128);
			} catch (error) {}
		});

		socket.on('listening', () => {
			try {
				socket.addMembership(udp.address);
			} catch (error) {
				console.error(error);
				return;
			}
			udp.peer = { id: udp.address + ':' + udp.port, wire: socket };
			udp.peer.say = function (raw) {
				const bytes = Buffer.from(raw, 'utf8');
				// Message too big for one datagram: drop it.
				if (udp.pack <= bytes.length) {
					return;
				}
				socket.send(bytes, 0, bytes.length, udp.port, udp.address, noop);
			};
			Gun.log.once('multi', 'Multicast on ' + udp.peer.id);
		});

		socket.on('message', (raw, info) => {
			try {
				if (!raw) {
					return;
				}
				raw = raw.toString('utf8');
				// The '2' prefix marks a peer discovery beacon, not JSON DAM data ('{' or '[').
				if (raw[0] === '2') {
					return check(raw, info);
				}
				opt.mesh.hear(raw, udp.peer);
			} catch (error) {}
		});

		timer = setInterval(check, 1000);
		if (timer && timer.unref) {
			timer.unref();
		}
	}

	// Forwards every outgoing GUN message to the group; hooked to 'out' once another peer was heard.
	function say(msg) {
		this.to.next(msg);
		if (!udp.peer) {
			return;
		}
		mesh.say(msg, udp.peer);
	}

	// Without `beacon` (the interval timer): send our own beacon.
	// With `beacon` (one was received): record the sender, and start forwarding if it is not ours.
	function check(beacon, info) {
		if (!udp.peer) {
			return;
		}
		if (!beacon) {
			beacon = check.id = check.id || Buffer.from(beaconId, 'utf8');
			socket.send(beacon, 0, beacon.length, udp.port, udp.address, noop);
			return;
		}
		// Record the neighbour in the stats.
		let stats = root.stats;
		if (stats && (stats = stats.gap) && info) {
			(stats.near || (stats.near = Object.create(null)))[info.address] = info.port || 1;
		}
		if (check.on || beacon === beaconId) {
			return;
		}
		root.on('out', (check.on = say));
	}
});
