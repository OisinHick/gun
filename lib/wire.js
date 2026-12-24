// gun/lib/wire.js — Node WebSocket server transport for the DAM mesh.
//
// Attaches a `ws` WebSocket server to the HTTP server in opt.web and hands
// every accepted socket to the transport-agnostic mesh in gun.js
// (GUN.Mesh: mesh.hi / mesh.hear / mesh.bye). This file does NO protocol
// work itself: message parsing, dedup (`#`), ack routing (`@`), DAM control
// messages (`dam`), the "already sent to" peer list (`><`) and batching all
// live in the mesh SECTION of gun.js. wire.js only moves raw strings.
//
// Loaded by: lib/server.js (`require('./wire')`), i.e. by default for every
// Node `require('gun')`. Nothing else requires it. Exports nothing; its
// whole effect is the GUN.on('opt') hook registered below (a global side
// effect on the GUN constructor, so it applies to every instance).
//
// Wire framing as seen from here (implemented by mesh.hear/say in gun.js):
//   - a frame is a JSON string: either one message object `{...}` or a
//     batch, a JSON array `[{...},{...}]` that mesh.hear splits and handles
//     opt.puff (default 9) messages per turn;
//   - each message carries `#` (id), and optionally `@` (id it acks),
//     `put` (a graph: {soul: node}), `get` (a lex query), `dam` (mesh control,
//     e.g. '!' errors, 'mob'), `><` (comma list of peer ids already sent to);
//   - "[]" is an empty batch; it is used below purely as a heartbeat.
//
// Options read here: opt.ws (false disables; object is passed to
// `new WebSocket.Server`), opt.ws.path (default '/gun'), opt.ws.maxPayload
// (defaults to floor(opt.max) when opt.max is finite), opt.WebSocket
// (defaults to require('ws')), opt.web (the HTTP server; without it no
// socket server is created), opt.max (frames >= opt.max are dropped;
// gun.js Mesh() sets a default if unset), opt.once.
//
// Gotchas: `is` is lib/env.js's safe deep property getter (walks the
// prototype chain, returns undefined on missing). Yoda conditions
// (`false === x`) are the codebase style.
var GUN = require('../gun'), is = require('./env').is;

/*
	An Ad-Hoc Mesh-Network Daisy-Chain
	should work even if humans are
	communicating with each other blind.

	To prevent infinite broadcast loops,
	we use a deduplication process
	based on the message's identifier.
	This is currently implemented in core.

	However, because this still creates a
	N*2 (where N is the number of connections)
	flood, it is not scalable for traditional
	services that have a hub network topology.

	Does this mean we have to abandon mesh
	algorithms? No, we can simply layer more
	efficient optimizations in based on constraints.
	If these constraints exist, it automatically
	upgrades, but if not, it falls back to the
	brute-force mesh based robust algorithm.
	A simple example is to limit peer connections
	and rely upon daisy chaining to relay messages.

	Another example, is if peers are willing to
	identify themselves, then we can improve the
	efficiency of the network by having each peer
	include the names of peers it is connected in
	each message. Then each subsequent peer will
	not relay it to them, since it is unnecessary.
	This should create N (where N is the number of
	peers) messages (or possibly N+ if there is a
	common peer of uncommon peers that receives it
	and relays at exact latency timings), which is
	optimal.

	Since computer networks aren't actually blind,
	we will implement the above method to improve
	the performance of the ad-hoc mesh network.

	But why not have every message contain the
	whole history of peers that it relayed through?
	Because in sufficiently large enough networks,
	with extensive daisy chaining, this will cause
	the message to become prohibitively slow and
	increase indefinitely in size.

*/

// Runs on every instance's 'opt' event (construction and each gun.opt()).
// Every exit path calls this.to.next(root) so later 'opt' hooks still run.
GUN.on('opt', function(root){
	// B = Buffer when available (Node), so binary frames can be stringified.
	var opt = root.opt, B; try{B = Buffer}catch(e){}
	// opt.ws === false (or a one-shot opt.once instance) opts out entirely.
	if(false === is(opt, 'ws') || opt.once){
		this.to.next(root);
		return;
	}
	// Reuse the instance's mesh if gun.js already built one, else create it.
	opt.mesh = opt.mesh || GUN.Mesh(root);
	// Resolve the WebSocket implementation lazily so `ws` stays optional.
	if(!opt.WebSocket){
		try{ opt.WebSocket = require('ws') }
		catch(e){
			console.log(e, typeof process !== 'undefined' && process.version);
			console.log("incompatible `require('ws')` version: upgrade nodejs to >=10 or at least >=8.3 for ws@7.5.11 or pass compatible opt.WebSocket or none opt.ws = false");
			this.to.next(root);
			return;
		}
	}
	var ws = opt.ws = opt.ws || {};
	ws.path = ws.path || '/gun';
	// if we DO need an HTTP server, then choose ws specific one or GUN default one.
	if(!opt.web || ws.noServer){
		this.to.next(root);
		return;// no server no sockets
	}
	if(undefined === is(ws, 'maxPayload') && opt.max > 0 && isFinite(opt.max)){
		ws.maxPayload = Math.floor(opt.max);
	}
	// The ws server runs in noServer mode: we route HTTP 'upgrade' events
	// ourselves (below) so the path check works and other upgrade listeners
	// on the same HTTP server can coexist.
	ws.noServer = true;//workaround for ws.path
	ws.web = ws.web || new opt.WebSocket.Server(ws);
	// Upgrade routing: strip the query string, remember the first seen
	// Origin/Host as opt.web.host, accept only requests whose path equals
	// ws.path. A non-matching upgrade is destroyed only if we are the sole
	// 'upgrade' listener (otherwise another listener may own that path).
	opt.web.on('upgrade', function(req, socket, head){
		var u = is(req, 'url') || '', q = u.indexOf('?'), p = -1 < q ? u.slice(0, q) : u, wh;
		if(!is(opt.web, 'host') && (wh = is(req, 'headers', 'origin') || is(req, 'headers', 'host'))){
			opt.web.host = wh;
		}
		if(p === ws.path){
			ws.web.handleUpgrade(req, socket, head, function done(ws){
				open(ws, req);
			});
		} else if(opt.web.listenerCount && 1 === opt.web.listenerCount('upgrade')){
			socket && socket.destroy && socket.destroy();
		}
	});
	// Per-socket lifecycle. `peer` is the mesh's peer record ({wire: socket};
	// mesh.hi assigns peer.id etc.). Inbound frames are size-checked against
	// opt.max (Buffers converted to string) and passed raw to mesh.hear, which
	// does the JSON parsing. 'close' tells the mesh via mesh.bye. Socket
	// errors are deliberately swallowed (close follows).
	// Function declaration: hoisted, so the upgrade handler above can call it.
	function open(wire, req){
		var peer, dead, beat;
		wire.headers = is(wire, 'headers') || is(req, 'headers') || '';
		var orig = is(wire.headers, 'origin');
		console.STAT && orig && ((console.STAT.sites || (console.STAT.sites = Object.create(null)))[orig] = 1);
		opt.mesh.hi(peer = { wire: wire });
		wire.on('message', function(msg){
			msg = (msg && msg.data) || msg;
			var max = opt.max || Infinity;
			if('string' === typeof msg){
				if(msg.length >= max){ return }
			} else if(B && B.isBuffer(msg)){
				if(msg.length >= max){ return }
				msg = msg.toString();
			}
			opt.mesh.hear(msg, peer);
		});
		wire.on('close', function(){
			dead = 1;
			clearTimeout(beat);
			opt.mesh.bye(peer);
		});
		wire.on('error', function(e){});
		// Heartbeat: every 20s send "[]" (an empty batch, a no-op for the
		// remote mesh.hear) to keep idle proxies from closing the socket. It
		// stops once the socket is dead or the peer is no longer registered
		// in opt.peers under peer.id. Timers are unref'd so they never keep
		// the Node process alive.
		beat = setTimeout(function heart(){ if(dead || !opt.peers || !is(opt.peers, peer.id)){ return } try{ wire.send("[]") }catch(e){} beat = setTimeout(heart, 1000 * 20); beat && beat.unref && beat.unref() }, 1000 * 20);
		beat && beat.unref && beat.unref(); // Some systems, like Heroku, require heartbeats to not time out. // TODO: Make this configurable? // TODO: PERF: Find better approach than try/timeouts?
	}
	this.to.next(root);
});
