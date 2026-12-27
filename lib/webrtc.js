// gun/lib/webrtc.js: peer-to-peer connections between browsers over WebRTC data channels.
//
// Load it after gun.js with a <script> tag; exports nothing. Peers find each other through a
// normal gun relay: each announces its pid under the soul '/RTC/' + room, and offers, answers and
// ICE candidates travel as acks ({ok: {rtc: {id, offer | answer | candidate}}}). Once a data
// channel is open, the connection is an ordinary mesh peer. With gun/axe.js loaded, such a peer only
// gets the writes that it asked for.
//
// Options: RTCPeerConnection (false disables this plugin), RTCSessionDescription, RTCIceCandidate,
// and rtc: {iceServers, dataChannel, sdp, max: peers per room, room: defaults to the page's path}.
// gun.on('rtc', event => ...) receives the raw connection events, with event.peer.
(function () {
	const GUN = typeof window !== 'undefined' ? window.Gun : require('../gun');
	const hasOwn = Object.prototype.hasOwnProperty;
	// Own property or undefined, so that data from peers cannot reach inherited properties.
	function own(object, key) {
		let value;
		return object && (value = object[key]) !== undefined && hasOwn.call(object, key) ? value : undefined;
	}
	GUN.on('opt', function (root) {
		let pending;
		let mesh;
		let opt;
		this.to.next(root);
		opt = root.opt;
		if (root.once) {
			return;
		}
		if (!GUN.Mesh) {
			return;
		}
		if (opt.RTCPeerConnection === false) {
			return;
		}

		let env;
		if (typeof window !== 'undefined') {
			env = window;
		}
		if (typeof global !== 'undefined') {
			env = global;
		}
		env = env || {};

		const PeerConnection =
			opt.RTCPeerConnection ||
			env.RTCPeerConnection ||
			env.webkitRTCPeerConnection ||
			env.mozRTCPeerConnection;
		const SessionDescription =
			opt.RTCSessionDescription ||
			env.RTCSessionDescription ||
			env.webkitRTCSessionDescription ||
			env.mozRTCSessionDescription;
		const IceCandidate =
			opt.RTCIceCandidate || env.RTCIceCandidate || env.webkitRTCIceCandidate || env.mozRTCIceCandidate;
		if (!PeerConnection || !SessionDescription || !IceCandidate) {
			return;
		}
		opt.RTCPeerConnection = PeerConnection;
		opt.RTCSessionDescription = SessionDescription;
		opt.RTCIceCandidate = IceCandidate;
		opt.rtc = opt.rtc || {
			iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }]
		};
		// TODO: select the most appropriate STUN servers. Keep the list short: Firefox throws with
		// more than 6 ICE servers.
		// FIXME: find the wire throwing 'ICE Failed'.
		opt.rtc.dataChannel = opt.rtc.dataChannel || { ordered: false, maxRetransmits: 2 };
		opt.rtc.sdp = opt.rtc.sdp || { mandatory: { OfferToReceiveAudio: false, OfferToReceiveVideo: false } };
		// Same limit as WebTorrent uses per torrent. Chrome allows at most 500 connections, in
		// practice probably 256; Firefox has no limit.
		opt.rtc.max = opt.rtc.max || 55;
		opt.rtc.room = opt.rtc.room || (GUN.window && location.pathname.slice(1));
		// Joins the room: publishes our pid, and connects to everyone who announces themselves after us.
		// Each page writes its pid to one of SLOTS keys, so that the node stays small however many pages
		// come and go. ('<?99' is part of the name of the soul: nothing expires.)
		const SLOTS = 99;
		const room = () => root.$.get('/RTC/' + opt.rtc.room + '<?99');
		let slot;
		let listening;
		let announces = 0;
		let announceTimer;
		const heardOf = Object.create(null); // pid -> the state of its announcement that we acted on
		const taken = Object.create(null); // slot -> pid of someone else who announced there after we came
		opt.announce = function () {
			opt.rtc.start = opt.rtc.start || Date.now();
			const previous = slot;
			const free = [];
			for (let i = 0; i < SLOTS; i++) {
				if (!taken['+' + i]) {
					free.push('+' + i);
				}
			}
			slot = free[(Math.random() * free.length) >> 0] || '+' + ((Math.random() * SLOTS) >> 0);
			if (previous && previous !== slot && !taken[previous]) {
				room().get(previous).put(null);
			}
			// Everyone who hears this put answers it with an offer, or asks us for one, see handleSignal.
			room()
				.get(slot)
				.put(
					opt.pid,
					(ack) => {
						if (ack.ok && ack.ok.rtc) {
							handleSignal(ack);
						}
					},
					{ acks: opt.rtc.max }
				);
			if (listening) {
				return;
			}
			listening = true;
			room()
				.map()
				.on((pid, key, msg) => {
					const state = (msg.put || '')['>'];
					if (typeof pid !== 'string' || !pid || pid === opt.pid) {
						if (pid !== opt.pid) {
							delete taken[key];
						}
						return;
					}
					if (opt.rtc.start > state) {
						return; // from before we came: they hear us instead, if they are still there
					}
					taken[key] = pid;
					if (heardOf[pid] === state) {
						return;
					}
					heardOf[pid] = state;
					if (key === slot) {
						announceAgain(); // they took our slot, and with it our announcement
					}
					if (msg['@']) {
						// Read from the relay, not heard from the page itself: there is no way back to it for our
						// answer. It has subscribed by now, so it hears us when we announce again.
						announceAgain();
						return;
					}
					handleSignal({ '#': '' + msg['#'], ok: { rtc: { id: pid } } });
				});
		};
		function announceAgain() {
			if (announceTimer || announces >= 9) {
				return;
			}
			announces++;
			announceTimer = setTimeout(
				() => {
					announceTimer = undefined;
					opt.announce();
				},
				250 + Math.random() * 250
			);
		}

		mesh = opt.mesh = opt.mesh || GUN.Mesh(root);
		const previousWire = mesh.wire;
		pending = Object.create(null);
		mesh.hear.rtc = handleSignal;
		// mesh.wire(mediaStream) adds the stream to all current peers, and to later ones through
		// openPeer.media. Anything else goes to the original mesh.wire.
		mesh.wire = function (media) {
			try {
				if (previousWire) {
					previousWire(media);
				}
				// In Node there may be WebRTC without MediaStream.
				if (typeof MediaStream === 'undefined' || !(media instanceof MediaStream)) {
					return;
				}
				(openPeer.media = openPeer.media || Object.create(null))[media.id] = media;
				Object.keys(opt.peers).forEach((id) => {
					const peer = opt.peers[id] || '';
					if (peer.addTrack) {
						media.getTracks().forEach((track) => {
							peer.addTrack(track, media);
						});
					}
					if (peer.createOffer) {
						sendOffer(peer, (signal) => mesh.say(Object.assign(signal, { dam: 'rtc' }), peer));
					}
				});
			} catch (error) {
				console.log(error);
			}
		};
		root.on('create', function (instance) {
			this.to.next(instance);
			setTimeout(opt.announce, 1);
		});

		// A signal for the page at the other end of `peer`, as an answer to the last message we got from it.
		// Relays pass an answer on to where the message came from; that is the only route between two pages.
		function signal(peer, rtc) {
			rtc.id = opt.pid;
			rtc.to = peer.id; // a relay can pass one answer on to several pages
			return { '@': peer.heard, '#': root.ask(handleSignal), ok: { rtc } };
		}
		function sendOffer(peer, send) {
			peer.offered = true;
			peer
				.createOffer(opt.rtc.sdp)
				.then((offer) => peer.setLocalDescription(offer).then(() => send(signal(peer, { offer }))))
				.catch(() => {});
		}
		// The other side's description is in: candidates that came before it can be added now.
		function setRemote(peer, description) {
			if (typeof description.sdp !== 'string') {
				return Promise.reject();
			}
			description.sdp = description.sdp.replace(/\\r\\n/g, '\r\n');
			return peer.setRemoteDescription(new opt.RTCSessionDescription(description)).then(() => {
				peer.remoteSet = true;
				const early = peer.early || [];
				peer.early = undefined;
				early.forEach((candidate) => addCandidate(peer, candidate));
			});
		}
		function addCandidate(peer, candidate) {
			if (!peer.remoteSet) {
				if ((peer.early || (peer.early = [])).length < 99) {
					peer.early.push(candidate);
				}
				return;
			}
			try {
				peer.addIceCandidate(new opt.RTCIceCandidate(candidate)).catch(() => {});
			} catch (error) {}
		}
		function connectionCount() {
			let count = Object.keys(pending).length;
			Object.keys(opt.peers).forEach((id) => {
				if (opt.peers[id] && opt.peers[id].createOffer) {
					count++;
				}
			});
			return count;
		}

		// Handles one signalling message: an announcement (only an id), candidate, answer or offer.
		// Of two pages, the one with the smaller pid makes the offer. Without that rule both would offer when
		// they hear of each other at the same time, and neither offer could be answered.
		function handleSignal(msg) {
			const rtc = own(own(msg, 'ok'), 'rtc');
			const rtcId = own(rtc, 'id');
			if (typeof rtcId !== 'string' || !rtcId || rtcId.length > 99 || rtcId === opt.pid) {
				return;
			}
			const to = own(rtc, 'to');
			if (to !== undefined && to !== opt.pid) {
				return; // for another page
			}
			let peer = own(opt.peers, rtcId) || pending[rtcId];
			if (peer && !peer.createOffer) {
				return; // not a WebRTC peer
			}
			const heard = typeof msg['#'] === 'string' ? msg['#'] : undefined;
			const candidate = own(rtc, 'candidate');
			if (candidate) {
				if (peer) {
					peer.heard = heard || peer.heard;
					addCandidate(peer, candidate);
				}
				return;
			}
			const answer = own(rtc, 'answer');
			if (answer) {
				if (peer && peer.offered && !peer.remoteSet) {
					peer.heard = heard || peer.heard;
					setRemote(peer, answer).catch(() => {});
				}
				return;
			}
			const offer = own(rtc, 'offer');
			if (offer) {
				if (peer && pending[rtcId] === peer) {
					if (!peer.offered || opt.pid < rtcId) {
						return; // we answered it already, or the offer is ours to make
					}
					close(peer); // both offered: the page with the larger pid gives way
					peer = undefined;
				}
				if (!peer) {
					if (connectionCount() >= opt.rtc.max) {
						return;
					}
					peer = openPeer(rtcId);
				}
				peer.heard = heard || peer.heard;
				peer.offered = false;
				peer.remoteSet = false;
				setRemote(peer, offer)
					.then(() => peer.createAnswer())
					.then((description) =>
						peer.setLocalDescription(description).then(() => {
							root.on('out', signal(peer, { answer: description }));
						})
					)
					.catch(() => {});
				return;
			}
			if (peer || connectionCount() >= opt.rtc.max) {
				return;
			}
			if (opt.pid < rtcId) {
				peer = openPeer(rtcId);
				peer.heard = heard;
				listen(peer, peer.createDataChannel('dc', opt.rtc.dataChannel));
				sendOffer(peer, (offerSignal) => root.on('out', offerSignal));
				// No answer: the offer may have been lost on the way. They hear us when we announce again.
				setTimeout(() => {
					if (pending[rtcId] === peer && !peer.remoteSet) {
						close(peer);
						announceAgain();
					}
				}, 1000 * 6);
				return;
			}
			// The offer is theirs to make: tell them that we are here.
			root.on('out', signal({ heard, id: rtcId }, {}));
		}
		// Gives up a connection that was not made, or was lost.
		function close(peer) {
			clearTimeout(peer.to);
			if (pending[peer.id] === peer) {
				delete pending[peer.id];
			}
			peer.bye = undefined;
			try {
				if (peer.wire) {
					peer.wire.onclose = null;
					peer.wire.close();
				}
			} catch (error) {}
			try {
				peer.close();
			} catch (error) {}
		}
		// Use a data channel of `peer`. The first one is the channel that we send on.
		function listen(peer, channel) {
			channel.onmessage = function (event) {
				if (event) {
					mesh.hear(event.data || event, peer);
				}
			};
			if (peer.wire) {
				return;
			}
			peer.wire = channel;
			channel.onerror = function () {};
			channel.onclose = function () {
				if (pending[peer.id] === peer) {
					return close(peer);
				}
				mesh.bye(peer);
			};
			channel.onopen = function () {
				if (pending[peer.id] !== peer) {
					return;
				}
				clearTimeout(peer.to);
				delete pending[peer.id];
				mesh.hi(peer);
			};
			if (channel.readyState === 'open') {
				channel.onopen();
			}
		}
		// Creates the connection to the page with pid `rtcId`. The caller starts the offer or the answer.
		function openPeer(rtcId) {
			const peer = new opt.RTCPeerConnection(opt.rtc);
			peer.id = rtcId;
			// Lets the app see connection events through gun.on('rtc').
			function emitRtc(event) {
				event.peer = peer;
				root.$.on('rtc', event);
			}
			peer.$ = root.$;
			pending[rtcId] = peer;
			peer.ontrack = emitRtc;
			peer.onremovetrack = emitRtc;
			peer.onconnectionstatechange = function (event) {
				emitRtc(event);
				if (peer.connectionState !== 'failed') {
					return;
				}
				if (pending[rtcId] === peer) {
					return close(peer);
				}
				if (own(opt.peers, rtcId) === peer) {
					mesh.bye(peer);
				}
			};
			// Called by the mesh when the peer has gone, so that the browser can free the connection.
			peer.bye = function () {
				close(peer);
			};
			peer.to = setTimeout(() => {
				if (pending[rtcId] === peer) {
					close(peer);
					announceAgain(); // a signal may have been lost on the way
				}
			}, 1000 * 15);
			peer.onicecandidate = function (event) {
				emitRtc(event);
				if (!event.candidate) {
					return;
				}
				const candidateSignal = signal(peer, { candidate: event.candidate });
				// Once connected, the peer itself is the shortest way.
				if (own(opt.peers, rtcId) === peer) {
					mesh.say(Object.assign(candidateSignal, { dam: 'rtc' }), peer);
					return;
				}
				root.on('out', candidateSignal);
			};
			peer.ondatachannel = function (event) {
				emitRtc(event);
				listen(peer, event.channel);
			};
			Object.keys(openPeer.media || {}).forEach((id) => {
				const stream = openPeer.media[id];
				stream.getTracks().forEach((track) => {
					peer.addTrack(track, stream);
				});
			});
			return peer;
		}
	});
})();
