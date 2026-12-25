// gun/lib/wsp.js: DEPRECATED HTTP + JSONP + WebSocket server transport for an old GUN API.
//
// Not loaded by lib/server.js. It relies on helpers that current GUN no longer has (gun.__,
// Gun.text, Gun.obj, Gun.fns, Gun.request, Gun.on(..).event), so it does not run with it.
// Kept for reference. It installed gun.wsp(server, auth), with gun.wsp.wire as the request handler.
console.log('lib/wsp.js is deprecated!');
(function (unusedArg) {
	const Gun = require('../gun');
	const WebSocketServer = require('ws').Server;
	const http = require('./http');
	const url = require('url');
	Gun.on('opt').event((gun, opt) => {
		let WebSocket;
		gun.__.opt.ws = opt.ws = gun.__.opt.ws || opt.ws || {};
		// Attach to an HTTP server and accept sockets on it.
		function start(server, port, app) {
			if (app && app.use) {
				app.use(gun.wsp.server);
			}
			server = gun.__.opt.ws.server = gun.__.opt.ws.server || opt.ws.server || server;
			require('./ws')((gun.wsp.ws = gun.wsp.ws || new WebSocketServer(gun.__.opt.ws)), function (req, res) {
				const socket = this;
				req.headers['gun-sid'] = socket.sid = socket.sid ? socket.sid : req.headers['gun-sid'];
				socket.sub =
					socket.sub ||
					gun.wsp.on('network').event(function (msg) {
						if (!socket || !socket.send || !socket._socket || !socket._socket.writable) {
							return this.off();
						}
						if (!msg || (socket.sid && msg.headers && msg.headers['gun-sid'] === socket.sid)) {
							return;
						}
						if (msg && msg.headers) {
							delete msg.headers['ws-rid'];
						}
						// TODO: BUG? ^ What if other peers want to ack? Do they use the ws-rid or a gun declared id?
						try {
							socket.send(Gun.text.ify(msg));
						} catch (error) {}
					});
				gun.wsp.wire(req, res);
			});
			gun.__.opt.ws.port = gun.__.opt.ws.port || opt.ws.port || port || 80;
		}
		// gun.wsp(server, auth): accepts a listening server, an app with get('port'), or wraps
		// server.listen() so that the transport starts when the server does.
		const wsp = (gun.wsp =
			gun.wsp ||
			function (server, auth) {
				gun.wsp.auth = auth;
				if (!server) {
					return gun;
				}
				if (Gun.fns.is(server.address)) {
					if (server.address()) {
						start(server, server.address().port);
						return gun;
					}
				}
				if (Gun.fns.is(server.get) && server.get('port')) {
					start(server, server.get('port'));
					return gun;
				}
				const listen = server.listen;
				server.listen = function (port) {
					const serve = listen.apply(server, arguments);
					start(serve, port, server);
					return serve;
				};
				return gun;
			});
		gun.wsp.on = gun.wsp.on || Gun.on.create();
		gun.wsp.regex = gun.wsp.regex || opt.route || opt.path || /^\/gun/i;
		gun.wsp.poll = gun.wsp.poll || opt.poll || 1;
		gun.wsp.pull = gun.wsp.pull || opt.pull || gun.wsp.poll * 1000;
		// HTTP middleware: serves gun.js, and answers GUN requests that match the route.
		gun.wsp.server =
			gun.wsp.server ||
			function (req, res, next) {
				next = next || function () {};
				if (!req || !res) {
					next();
					return false;
				}
				if (!req.url) {
					next();
					return false;
				}
				if (!req.method) {
					next();
					return false;
				}
				const msg = {};
				msg.url = url.parse(req.url, true);
				// TODO: BUG! If the option isn't a regex then this will fail!
				if (!gun.wsp.regex.test(msg.url.pathname)) {
					next();
					return false;
				}
				if (msg.url.pathname.replace(gun.wsp.regex, '').slice(0, 3).toLowerCase() === '.js') {
					res.writeHead(200, { 'Content-Type': 'text/javascript' });
					// The client library is read once and cached.
					res.end((gun.wsp.js = gun.wsp.js || require('fs').readFileSync(__dirname + '/../gun.js')));
					return true;
				}
				http(req, res, (req, res) => {
					let stream;
					if (!req) {
						return next();
					}
					res = require('./jsonp')(req, res);
					let respond = res;
					if (req.headers && (stream = req.headers['gun-sid'])) {
						stream = (gun.wsp.peers = gun.wsp.peers || {})[stream] = gun.wsp.peers[stream] || { sid: stream };
						stream.sub =
							stream.sub ||
							gun.wsp.on('network').event(function (req) {
								// Unsubscribes itself once the stream has timed out.
								if (!stream) {
									return this.off();
								}
								if (!req || (req.headers && req.headers['gun-sid'] === stream.sid)) {
									return;
								}
								(stream.queue = stream.queue || []).push(req);
								stream.drain(stream.reply);
							});
						respond = function (reply) {
							(reply.headers || {}).poll = gun.wsp.poll;
							res(reply);
						};
						// Reply to a long poll with everything queued. Returns true when a reply was sent; the stream is
						// dropped if the client does not poll again in time.
						stream.drain =
							stream.drain ||
							function (respond) {
								if (!respond || !stream || !stream.queue || !stream.queue.length) {
									return;
								}
								respond({ headers: { 'gun-sid': stream.sid }, body: stream.queue });
								stream.off = setTimeout(() => {
									stream = null;
								}, gun.wsp.pull);
								stream.reply = stream.queue = null;
								return true;
							};
						clearTimeout(stream.off);
						if (req.headers.pull) {
							if (stream.drain(respond)) {
								return;
							}
							return (stream.reply = respond);
						}
					}
					gun.wsp.wire(req, respond);
				});
				return true;
			};
		if ((gun.__.opt.maxSockets = opt.maxSockets || gun.__.opt.maxSockets) !== false) {
			require('https').globalAgent.maxSockets = require('http').globalAgent.maxSockets =
				gun.__.opt.maxSockets || Infinity;
		}
		// Without an id: create a message id. With one: is it already known? Ids expire after 5 minutes.
		gun.wsp.msg =
			gun.wsp.msg ||
			function (id) {
				if (!id) {
					gun.wsp.msg.debounce[(id = Gun.text.random(9))] = Gun.time.is();
					return id;
				}
				clearTimeout(gun.wsp.msg.clear);
				gun.wsp.msg.clear = setTimeout(() => {
					const now = Gun.time.is();
					Gun.obj.map(gun.wsp.msg.debounce, (seenAt, seenId) => {
						if (now - seenAt < 1000 * 60 * 5) {
							return;
						}
						Gun.obj.del(gun.wsp.msg.debounce, seenId);
					});
				}, 500);
				id = gun.wsp.msg.debounce[id];
				if (id) {
					gun.wsp.msg.debounce[id] = Gun.time.is();
					return id;
				}
			};
		gun.wsp.msg.debounce = gun.wsp.msg.debounce || {};
		gun.wsp.wire =
			gun.wsp.wire ||
			(function () {
				// Streams (technically PATCH, implemented as PUT or POST) are forwarded to other trusted peers,
				// except those the message lists as already sent to.
				// Reads (GET) are answered to the source that asked.
				function flow(req, res) {
					if (!req.auth || req.headers.broadcast) {
						gun.wsp.on('network').emit(Gun.obj.copy(req));
					}
					// Has a `rid`: this is a reply, there is nothing to process.
					if (req.headers.rid) {
						return;
					}
					if (Gun.is.lex(req.body)) {
						return transport.get(req, res);
					} else {
						return transport.put(req, res);
					}
				}
				// Entry point for one request: drop duplicates, authenticate when configured, then flow().
				function transport(req, res) {
					if (!req || !res || !req.body || !req.headers || !req.headers.id) {
						return;
					}
					if (gun.wsp.msg(req.headers.id)) {
						return;
					}
					req.method = req.body && !Gun.is.lex(req.body) ? 'put' : 'get';
					if (gun.wsp.auth) {
						return gun.wsp.auth(
							req,
							(reply) => {
								if (!reply.headers) {
									reply.headers = {};
								}
								if (!reply.headers['Content-Type']) {
									reply.headers['Content-Type'] = transport.json;
								}
								if (!reply.rid) {
									reply.headers.rid = req.headers.id;
								}
								if (!reply.id) {
									reply.headers.id = gun.wsp.msg();
								}
								res(reply);
							},
							flow
						);
					} else {
						return flow(req, res);
					}
				}
				transport.get = function (req, callback) {
					let key = req.url.key;
					const reply = {
						headers: { 'Content-Type': transport.json, rid: req.headers.id, id: gun.wsp.msg() }
					};
					// Clock endpoint. This should have been its own module.
					if (req && req.url && req.url.pathname && req.url.pathname.indexOf('gun.nts') >= 0) {
						return callback({ headers: reply.headers, body: { time: Gun.time.is() } });
					}
					// List endpoint. This should be its own module or part of core.
					if (req && req.url && Gun.obj.has(req.url.query, '*')) {
						return gun.all(req.url.key + req.url.search, (err, list) => {
							callback({
								headers: reply.headers,
								body: err ? (err.err ? err : { err: err || 'Unknown error.' }) : list || null
							});
						});
					}
					key = req.body;
					const opt = { key: false, local: true };
					(
						gun.__.opt.wire.get ||
						function (lex, callback) {
							callback(null, null);
						}
					)(
						key,
						(err, node) => {
							reply.headers.id = gun.wsp.msg();
							if (err || !node) {
								if (opt.on && opt.on.off) {
									opt.on.off();
								}
								return callback({
									headers: reply.headers,
									body: err ? (err.err ? err : { err: err || 'Unknown error.' }) : null
								});
							}
							if (Gun.obj.empty(node)) {
								if (opt.on && opt.on.off) {
									opt.on.off();
								}
								return callback({ headers: reply.headers, body: node });
							}
							callback({ headers: reply.headers, chunk: node });
						},
						opt
					);
				};
				// Merge a graph into this server and persist it.
				transport.put = function (req, callback) {
					// NOTE: it is highly recommended to do your own PUT/POSTs through your own API that then saves to
					// gun manually. That gives much finer control over security and transactions.
					const reply = {
						headers: { 'Content-Type': transport.json, rid: req.headers.id, id: gun.wsp.msg() }
					};
					if (!req.body) {
						return callback({ headers: reply.headers, body: { err: 'No body' } });
					}
					if (Gun.is.graph(req.body)) {
						if (
							(req.err = Gun.union(gun, req.body, (err, ctx) => {
								// TODO: BUG? Probably should give me ctx.graph
								if (err) {
									return callback({ headers: reply.headers, body: { err: err || 'Union failed.' } });
								}
								ctx = ctx || {};
								ctx.graph = {};
								Gun.is.graph(req.body, (node, soul) => {
									ctx.graph[soul] = gun.__.graph[soul];
								});
								(
									gun.__.opt.wire.put ||
									function (graph, callback) {
										callback('No save.');
									}
								)(
									ctx.graph,
									(err, result) => {
										// TODO: err should already be an error object?
										if (err) {
											return callback({ headers: reply.headers, body: { err: err || 'Failed.' } });
										}
										callback({ headers: reply.headers, body: { ok: result || 'Persisted.' } });
									},
									{ local: true }
								);
							}).err)
						) {
							callback({ headers: reply.headers, body: { err: req.err || 'Union failed.' } });
						}
					} else {
						callback({ headers: reply.headers, body: { err: 'Not a valid graph!' } });
					}
				};
				gun.wsp.on('network').event((req) => {
					// TODO: MARK! You should move the networking events to here, not in WSS only.
				});
				transport.json = 'application/json';
				return transport;
			})();
		if (opt.server) {
			wsp(opt.server);
		}

		if (gun.wsp.driver) {
			return;
		}
		let driver = (gun.wsp.driver = {});
		const noop = function () {};
		const get = gun.__.opt.wire.get || noop;
		const put = gun.__.opt.wire.put || noop;
		// Storage driver: use the local driver, then also ask / tell the other peers.
		driver = {
			put: function (graph, callback, opt) {
				put(graph, callback, opt);
				opt = opt || {};
				if (opt.local) {
					return;
				}
				const msgId = gun.wsp.msg();
				gun.wsp.on('network').emit({
					// Sent to the dynamic peers.
					headers: { 'Content-Type': 'application/json', id: msgId },
					body: graph
				});
				const requestOpt = { headers: {}, WebSocket };
				requestOpt.headers.id = msgId;
				Gun.obj.map(opt.peers || gun.__.opt.peers, (peer, url) => {
					Gun.request(
						url,
						graph,
						(err, reply) => {
							reply.body = reply.body || reply.chunk || reply.end || reply.write;
							if (err || !reply || (err = reply.body && reply.body.err)) {
								return callback({ err: Gun.log(err || 'Put failed.') });
							}
							callback(null, reply.body);
						},
						requestOpt
					);
				});
			},
			get: function (lex, callback, opt) {
				get(lex, callback, opt);
				opt = opt || {};
				if (opt.local) {
					return;
				}
				if (!Gun.request) {
					return console.log('Server could not find default network abstraction.');
				}
				const requestOpt = { headers: {} };
				requestOpt.headers.id = gun.wsp.msg();
				Gun.obj.map(opt.peers || gun.__.opt.peers, (peer, url) => {
					Gun.request(
						url,
						lex,
						(err, reply) => {
							reply.body = reply.body || reply.chunk || reply.end || reply.write;
							if (err || !reply || (err = reply.body && reply.body.err)) {
								return callback({ err: Gun.log(err || 'Get failed.') });
							}
							callback(null, reply.body);
						},
						requestOpt
					);
				});
			}
		};
		WebSocket = require('ws');
		Gun.request.WebSocket = WebSocket;
		Gun.request.createServer(gun.wsp.wire);
		gun.__.opt.wire = driver;
		gun.opt({ wire: driver }, true);
	});
})({});
