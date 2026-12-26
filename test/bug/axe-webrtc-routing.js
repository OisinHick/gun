// gun/axe.js in a browser: a relay gets every write, a WebRTC peer only what it asked for.
// axe.js runs in a vm context with a stubbed window and mesh, as in axe-offline-retry.js.
// Run with `npx mocha --exit test/bug/axe-webrtc-routing.js`.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const RealGun = require('../..');

function loadAxe() {
	const events = {};
	const said = [];
	const mesh = {
		hi() {},
		// Records [message, names of the peers it goes to].
		say(msg, peers) {
			said.push([msg, peers.id ? [peers.id] : Object.keys(peers)]);
		}
	};
	function Gun() {}
	Gun.window = {
		GUN: Gun,
		localStorage: { peers: 'https://relay.example/gun' },
		location: { origin: 'https://app.example', search: '' },
		navigator: {}
	};
	Gun.on = (name, handler) => (events[name] = handler);
	Gun.log = { once() {} };
	Gun.Mesh = () => mesh;
	Gun.state = RealGun.state;
	const context = {
		window: Gun.window,
		setTimeout,
		clearTimeout,
		console,
		Object,
		Map,
		module: { exports: {} }
	};
	vm.runInNewContext(fs.readFileSync(__dirname + '/../../axe.js', 'utf8'), context);

	const root = { opt: { axe: true, peers: {}, localStorage: false }, events: {} };
	root.on = (name, handler) => (root.events[name] = handler);
	events.opt.call({ to: { next() {} } }, root);
	const peers = root.opt.peers;
	Object.keys(peers).forEach((url) => delete peers[url]);
	peers.relay = { id: 'relay', url: 'https://relay.example/gun' };
	peers.bob = { id: 'bob' };
	peers.john = { id: 'john' };
	// A request that arrives from a peer.
	const hear = (peer, get) => root.events.in.call({ to: { next() {} } }, { get, _: { via: peer } });
	return { mesh, peers, hear, said };
}
const node = (soul, values) =>
	Object.keys(values).reduce((made, key) => RealGun.state.ify(made, key, 1, values[key], soul), undefined);
// Who got which keys of which souls.
function sent(said) {
	const got = {};
	said.forEach(([msg, names]) =>
		names.forEach((name) => {
			got[name] = Object.keys(msg.put)
				.map((soul) => soul + ':' + Object.keys(msg.put[soul]).filter((key) => key !== '_'))
				.join(' ');
		})
	);
	return got;
}

describe('AXE in a browser, with WebRTC peers', () => {
	it('sends a write to the relay, and to the peers that asked for it', () => {
		const { mesh, peers, hear, said } = loadAxe();
		hear(peers.bob, { '#': 'chat' });
		mesh.way({ '#': 'w1', put: { chat: node('chat', { a: 1, b: 2 }) } });
		assert.deepStrictEqual(sent(said), { relay: 'chat:a,b', bob: 'chat:a,b' });
	});

	it('sends only the keys and the nodes that a peer asked for', () => {
		const { mesh, peers, hear, said } = loadAxe();
		hear(peers.bob, { '#': 'chat', '.': 'a' });
		hear(peers.john, { '#': { '*': 'pri' } });
		mesh.way({
			'#': 'w1',
			put: { chat: node('chat', { a: 1, b: 2 }), private: node('private', { c: 3 }) }
		});
		assert.deepStrictEqual(sent(said), { relay: 'chat:a,b private:c', bob: 'chat:a', john: 'private:c' });
		// The part for a peer keeps the id of the write, so that its answer still belongs to it.
		assert.ok(said.every(([msg]) => msg['#'] === 'w1'));
	});

	it('counts a request that the mesh dropped as a duplicate', () => {
		const { mesh, peers, said } = loadAxe();
		// The relay passed the same request on first, so the mesh only reports the one of the peer itself.
		mesh.again({ '#': 'g1', get: { '#': 'chat' } }, peers.bob);
		mesh.way({ '#': 'w1', put: { chat: node('chat', { a: 1 }) } });
		assert.deepStrictEqual(sent(said), { relay: 'chat:a', bob: 'chat:a' });
	});

	it('sends everything else to all peers', () => {
		const { mesh, said } = loadAxe();
		mesh.way({ '#': 'g1', get: { '#': 'chat' } });
		assert.deepStrictEqual(said[0][1], ['relay', 'bob', 'john']);
	});
});
