// gun/lib/ws.js: older WebSocket transport (server and client) for Node, without the DAM mesh.
//
// lib/server.js does not load it; the default transport is lib/wire.js. Requiring this file adds
// an 'opt' handler that accepts sockets on opt.web, and dials the peers in opt.peers when there is
// something to send. Exports nothing.
// Options: opt.ws (false disables it, an object is passed to the ws server), opt.gap / opt.wait
// (milliseconds to collect outgoing messages into one batch), opt.fence (see lib/fence.js).
const Gun = require('../gun');
const WebSocket = require('ws');

Gun.on('opt', function mount(root) {
	this.to.next(root);
	const opt = root.opt;
	opt.peers = opt.peers || {};

	if (root.once) {
		return;
	}
	if (opt.ws === false) {
		return;
	}
	const wsOpt = opt.ws || (opt.ws = {});

	if (opt.web) {
		wsOpt.server = wsOpt.server || opt.web;
		wsOpt.path = wsOpt.path || '/gun';

		if (!wsOpt.web) {
			wsOpt.web = new WebSocket.Server(wsOpt);
		}

		wsOpt.web.on('connection', (wire, request) => {
			wire.upgradeReq = request || {};
			wire.id = wire.id || String.random(6);
			const peer = (opt.peers[wire.id] = { wire });
			wire.peer = function () {
				return peer;
			};
			root.on('hi', peer);
			wire.on('message', (msg) => {
				receive(msg, wire);
			});
			wire.on('close', () => {
				root.on('bye', peer);
				if (opt.peers) {
					delete opt.peers[wire.id];
				}
			});
			// Without a listener a socket error would stop the process; 'close' follows it.
			wire.on('error', () => {});
		});
	}

	// Send the first message at once, and collect those that follow within the gap into one batch.
	// While `wsOpt.drain` is an array, a batch is being collected.
	root.on('out', function (msg) {
		this.to.next(msg);
		const text = JSON.stringify(msg);
		if (wsOpt.drain) {
			wsOpt.drain.push(text);
			return;
		}
		wsOpt.drain = [];
		setTimeout(
			() => {
				const pending = wsOpt.drain;
				wsOpt.drain = null;
				if (pending && pending.length) {
					sendToAll(JSON.stringify(pending));
				}
			},
			opt.gap || opt.wait || 1
		);
		sendToAll(text);
	});

	function sendToAll(text) {
		Object.keys(opt.peers || '').forEach((peerId) => {
			send(opt.peers[peerId], text);
		});
	}

	// Send to one peer. Dials it when it has no socket yet, and queues while the socket is not open.
	function send(peer, text) {
		const wire = peer.wire || open(peer);
		if (!wire) {
			return;
		}
		if (typeof wire.send === 'function' && wire.readyState === wire.OPEN) {
			wire.send(text);
			return;
		}
		(peer.queue = peer.queue || []).push(text);
	}

	// Parse one raw frame (a message, or an array of messages) and pass each message to root 'in'. The
	// messages in an array can be JSON text themselves. Arrays inside of it are ignored: a peer could nest
	// them so deep that the stack overflows.
	function receive(raw, wire) {
		const frame = parse(raw.data || raw);
		(Array.isArray(frame) ? frame : [frame]).forEach((item) => {
			const msg = typeof item === 'string' ? parse(item) : item;
			if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
				return;
			}
			msg.peer = wire.peer;
			root.on('in', msg);
		});
	}
	// JSON text -> value, or undefined when it is not valid.
	function parse(text) {
		try {
			return JSON.parse(text);
		} catch (error) {
			return undefined;
		}
	}
	// Dial a peer by URL. Returns its socket, or undefined when it has no URL or the fence refuses it.
	function open(peer) {
		if (!peer || !peer.url || (opt.fence && opt.fence(peer))) {
			return;
		}
		const peerUrl = peer.url.replace(/^http/i, 'ws');
		const wire = (peer.wire = new WebSocket(peerUrl));
		wire.on('close', () => {
			reconnect(peer);
		});
		wire.on('error', (error) => {
			if (error.code === 'ECONNREFUSED') {
				reconnect(peer);
			}
		});
		wire.on('open', () => {
			const queue = peer.queue;
			peer.queue = [];
			(queue || []).forEach((text) => {
				send(peer, text);
			});
		});
		wire.on('message', (msg) => {
			receive(msg, wire);
		});
		return wire;
	}

	// Dial again after two seconds.
	function reconnect(peer) {
		clearTimeout(peer.defer);
		peer.defer = setTimeout(() => {
			open(peer);
		}, 2 * 1000);
	}
});
