// gun/lib/ws.js: older WebSocket transport (server and client) for Node, without the DAM mesh.
//
// lib/server.js does not load it; the default transport is lib/wire.js. Requiring this file adds
// an 'opt' handler that accepts sockets on opt.web, and dials the peers in opt.peers when there is
// something to send. Exports nothing.
// Options: opt.ws (false disables it, an object is passed to the ws server), opt.gap / opt.wait
// (milliseconds to collect outgoing messages into one batch), opt.fence (see lib/fence.js).
const Gun = require('../gun');

const WebSocket = require('ws');

const url = require('url');

Gun.on('opt', function mount(root) {
	let payload;
	let opt;
	this.to.next(root);
	opt = root.opt;
	if (!opt.peers) {
		if (typeof (opt == 'string')) {
			opt.peers = [opt];
		}
	}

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

		wsOpt.web.on('connection', (wire) => {
			wire.upgradeReq = wire.upgradeReq || {};
			wire.url = url.parse(wire.upgradeReq.url || '', true);
			wire.id = wire.id || String.random(6);
			const peer = (opt.peers[wire.id] = { wire });
			wire.peer = function () {
				return peer;
			};
			root.on('hi', peer);
			wire.on('message', (msg) => {
				receive(msg, wire, root);
			});
			wire.on('close', () => {
				root.on('bye', peer);
				if (opt.peers) {
					delete opt.peers[wire.id];
				}
			});
			wire.on('error', (error) => {});
		});
	}

	// Send the first message at once, and collect those that follow within the gap into one batch.
	// While `wsOpt.drain` is an array, a batch is being collected.
	root.on('out', function (msg) {
		this.to.next(msg);
		payload = JSON.stringify(msg);
		if (wsOpt.drain) {
			wsOpt.drain.push(payload);
			return;
		}
		wsOpt.drain = [];
		setTimeout(
			() => {
				if (!wsOpt.drain) {
					return;
				}
				const pending = wsOpt.drain;
				wsOpt.drain = null;
				if (!pending.length) {
					return;
				}
				payload = JSON.stringify(pending);
				Object.keys(opt.peers || '').forEach((peerId) => {
					send.call(root, opt.peers[peerId]);
				});
			},
			opt.gap || opt.wait || 1
		);
		Object.keys(opt.peers || '').forEach((peerId) => {
			send.call(root, opt.peers[peerId]);
		});
	});

	// Send the current `payload` to one peer, dialing it when it has no socket yet and queueing while
	// the socket is not open. Called with `this` set to the GUN root.
	function send(peer) {
		const root = this;
		const msg = payload;
		const wire = peer.wire || open(peer, root);
		if (!wire) {
			return;
		}
		if (typeof wire.send === 'function' && wire.readyState === wire.OPEN) {
			wire.send(msg);
			return;
		}
		(peer.queue = peer.queue || []).push(msg);
	}
	// Parse one raw frame (a message, or an array of messages) and pass each message to root 'in'.
	function receive(msg, wire, root) {
		if (!root) {
			return;
		}
		try {
			msg = JSON.parse(msg.data || msg);
		} catch (error) {}
		if (msg instanceof Array) {
			let index = 0;
			let item;
			while ((item = msg[index++])) {
				receive(item, wire, root);
			}
			return;
		}
		if (!msg || typeof msg !== 'object') {
			return;
		}
		msg.peer = wire.peer;
		root.on('in', msg);
	}
	// Dial a peer by URL. Returns its socket, or undefined when it has no URL or the fence refuses it.
	function open(peer, root) {
		if (!peer || !peer.url || (opt.fence && opt.fence(peer))) {
			return;
		}
		const peerUrl = peer.url.replace(/^http/i, 'ws');
		const wire = (peer.wire = new WebSocket(peerUrl));
		wire.on('close', () => {
			reconnect(peer, root);
		});
		wire.on('error', (error) => {
			if (!error) {
				return;
			}
			if (error.code === 'ECONNREFUSED') {
				reconnect(peer, root);
			}
		});
		wire.on('open', () => {
			const queue = peer.queue;
			peer.queue = [];
			(queue || []).forEach((msg) => {
				payload = msg;
				send.call(root, peer);
			});
		});
		wire.on('message', (msg) => {
			receive(msg, wire, root);
		});
		return wire;
	}

	// Dial again after two seconds.
	function reconnect(peer, root) {
		clearTimeout(peer.defer);
		peer.defer = setTimeout(() => {
			open(peer, root);
		}, 2 * 1000);
	}
});
