// gun/lib/webrtc.js: peer-to-peer connections between browsers over WebRTC data channels.
//
// Load it after gun.js with a <script> tag; exports nothing. Peers find each other through a
// normal gun relay: each announces its pid under the soul '/RTC/' + room, and offers, answers and
// ICE candidates travel as acks ({ok: {rtc: {id, offer | answer | candidate}}}). Once a data
// channel is open, the connection is an ordinary mesh peer.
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
		// Joins the room: publishes our pid and connects to everyone who replies or announces
		// themselves later. '<?99' lets announcements expire after 99 seconds.
		opt.announce = function (to) {
			opt.rtc.start = Date.now();
			root.$.get('/RTC/' + opt.rtc.room + '<?99')
				.get('+')
				.put(
					opt.pid,
					(ack) => {
						if (!ack.ok || !ack.ok.rtc) {
							return;
						}
						handleSignal(ack);
					},
					{ acks: opt.rtc.max }
				)
				.on((last, key, msg) => {
					if (last === opt.pid || opt.rtc.start > msg.put['>']) {
						return;
					}
					handleSignal({ '#': '' + msg['#'], ok: { rtc: { id: last } } });
				});
		};

		mesh = opt.mesh = opt.mesh || GUN.Mesh(root);
		const previousWire = mesh.wire;
		pending = Object.create(null);
		mesh.hear.rtc = handleSignal;
		// mesh.wire(mediaStream) adds the stream to all current peers, and to later ones through
		// openPeer.media. Anything else goes to the original mesh.wire.
		mesh.wire = function (media) {
			let peer;
			try {
				if (previousWire) {
					previousWire(media);
				}
				if (!(media instanceof MediaStream)) {
					return;
				}
				(openPeer.media = openPeer.media || Object.create(null))[media.id] = media;
				for (peer in opt.peers) {
					peer = opt.peers[peer] || '';
					if (peer.addTrack) {
						media.getTracks().forEach((track) => {
							peer.addTrack(track, media);
						});
					}
					if (peer.createOffer) {
						peer.createOffer(
							(offer) => {
								peer.setLocalDescription(offer);
								mesh.say(
									{ '#': root.ask(handleSignal), dam: 'rtc', ok: { rtc: { offer, id: opt.pid } } },
									peer
								);
							},
							() => {},
							opt.rtc.sdp
						);
					}
				}
			} catch (error) {
				console.log(error);
			}
		};
		root.on('create', function (instance) {
			this.to.next(instance);
			setTimeout(opt.announce, 1);
		});

		// Handles one signalling message: an announcement (only an id), candidate, answer or offer.
		function handleSignal(msg) {
			const reply = own(msg, 'ok');
			const rtc = own(reply, 'rtc');
			const rtcId = own(rtc, 'id');
			if (typeof rtcId !== 'string' || !rtcId || rtcId === opt.pid) {
				return;
			}
			const peer = openPeer(msg, rtc, rtcId);
			let signal = own(rtc, 'candidate');
			if (signal) {
				return peer.addIceCandidate(new opt.RTCIceCandidate(signal));
			}
			signal = own(rtc, 'answer');
			if (signal && typeof signal.sdp === 'string') {
				signal.sdp = signal.sdp.replace(/\\r\\n/g, '\r\n');
				return peer.setRemoteDescription((peer.remoteSet = new opt.RTCSessionDescription(signal)));
			}
			signal = own(rtc, 'offer');
			if (signal && typeof signal.sdp === 'string') {
				signal.sdp = signal.sdp.replace(/\\r\\n/g, '\r\n');
				peer.setRemoteDescription(new opt.RTCSessionDescription(signal));
				return peer.createAnswer(
					(answer) => {
						peer.setLocalDescription(answer);
						root.on('out', { '@': msg['#'], ok: { rtc: { answer, id: opt.pid } } });
					},
					() => {},
					opt.rtc.sdp
				);
			}
		}
		// Returns the connection to `rtcId`, creating it if needed. Unless the message is an offer,
		// a new connection sends its own offer. `peer` is only a local variable.
		function openPeer(msg, rtc, rtcId, peer) {
			let stream;
			peer = own(opt.peers, rtcId) || pending[rtcId];
			if (peer) {
				return peer;
			}
			peer = new opt.RTCPeerConnection(opt.rtc);
			peer.id = rtcId;
			const wire = (peer.wire = peer.createDataChannel('dc', opt.rtc.dataChannel));
			// Lets the app see connection events through gun.on('rtc').
			function emitRtc(event) {
				event.peer = peer;
				root.$.on('rtc', event);
			}
			peer.$ = root.$;
			pending[rtcId] = peer;
			peer.ontrack = emitRtc;
			peer.onremovetrack = emitRtc;
			peer.onconnectionstatechange = emitRtc;
			wire.to = setTimeout(() => {
				delete pending[rtcId];
			}, 1000 * 60);
			wire.onclose = function () {
				mesh.bye(peer);
			};
			wire.onerror = function (err) {};
			wire.onopen = function (event) {
				delete pending[rtcId];
				mesh.hi(peer);
			};
			wire.onmessage = function (msg) {
				if (!msg) {
					return;
				}
				mesh.hear(msg.data || msg, peer);
			};
			peer.onicecandidate = function (event) {
				emitRtc(event);
				if (!event.candidate) {
					return;
				}
				root.on('out', {
					'@': (msg || '')['#'],
					'#': root.ask(handleSignal),
					ok: { rtc: { candidate: event.candidate, id: opt.pid } }
				});
			};
			peer.ondatachannel = function (event) {
				emitRtc(event);
				const channel = event.channel;
				channel.onmessage = wire.onmessage;
				channel.onopen = wire.onopen;
				channel.onclose = wire.onclose;
			};
			if (own(rtc, 'offer')) {
				return peer;
			}
			for (stream in openPeer.media) {
				stream = openPeer.media[stream];
				stream.getTracks().forEach((track) => {
					peer.addTrack(track, stream);
				});
			}
			peer.createOffer(
				(offer) => {
					peer.setLocalDescription(offer);
					root.on('out', {
						'@': (msg || '')['#'],
						'#': root.ask(handleSignal),
						ok: { rtc: { offer, id: opt.pid } }
					});
				},
				() => {},
				opt.rtc.sdp
			);
			return peer;
		}
	});
})();
