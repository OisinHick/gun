// Tests how axe.js handles a peer disconnect ("bye") depending on navigator.onLine.
// Run with mocha under Node; axe.js is executed in a vm context with a stubbed window, Gun and mesh.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

// Loads axe.js against stubs, using the given fake `navigator`.
// Returns the root it was attached to, the "bye" handler it registered, and the mesh stub, whose `hiCalls`
// lists the peers it tried to reconnect to.
function loadAxe(navigator, fallbacks) {
	let mesh;
	const events = {};
	mesh = {
		hi: function (peer) {
			mesh.hiCalls.push(peer);
		}
	};
	mesh.hiCalls = [];

	function Gun() {}
	Gun.window = {
		GUN: Gun,
		localStorage: { peers: fallbacks || 'https://relay.example/gun https://fallback.network/gun' },
		location: { origin: 'https://app.example', search: '' },
		navigator
	};
	Gun.on = function (name, handler) {
		events[name] = handler;
	};
	Gun.log = { once: function () {} };
	Gun.Mesh = function () {
		return mesh;
	};

	const context = {
		window: Gun.window,
		setTimeout,
		clearTimeout,
		console,
		require: function () {
			return Gun;
		},
		module: { exports: {} }
	};
	vm.runInNewContext(fs.readFileSync(__dirname + '/../../axe.js', 'utf8'), context);

	const root = {
		opt: { axe: true, peers: {}, localStorage: false },
		on: function (name, handler) {
			this.events[name] = handler;
		},
		events: {}
	};
	root.opt.peers['https://relay.example/gun'] = {
		id: 'https://relay.example/gun',
		url: 'https://relay.example/gun'
	};
	events.opt.call({ to: { next: function () {} } }, root);
	// A peer that was connected, and has just disconnected.
	const bye = function (peer) {
		root.opt.peers[peer.url] = peer;
		root.events.bye.call({ to: { next: function () {} } }, peer);
	};
	return { root, bye, mesh };
}

describe('AXE offline retry guard', () => {
	it('does not treat a missing navigator.onLine as offline', () => {
		const loaded = loadAxe({});
		const peer = { id: 'peer-a', url: 'https://peer-a.example/gun', retry: 0 };
		loaded.bye(peer);
		assert.strictEqual(peer.retry, 0);
		assert.deepStrictEqual(loaded.mesh.hiCalls, ['https://fallback.network/gun']);
	});

	it('keeps trying the same peer while offline, and no other one', () => {
		const loaded = loadAxe({ onLine: false });
		const peer = { id: 'peer-b', url: 'https://peer-b.example/gun', retry: 0 };
		loaded.bye(peer);
		assert.strictEqual(peer.retry, 2); // gun.js takes off two for a failed attempt
		assert.strictEqual(loaded.mesh.hiCalls.length, 0);
	});

	it('keeps trying the relay when there is no other one to go to', () => {
		const loaded = loadAxe({ onLine: true }, 'https://relay.example/gun');
		const peer = { id: 'peer-d', url: 'https://peer-d.example/gun', retry: 60 };
		loaded.bye(peer);
		assert.strictEqual(peer.retry, 60);
		assert.strictEqual(loaded.mesh.hiCalls.length, 0);
	});

	it('does not look for another relay when a full relay sent us on', () => {
		const loaded = loadAxe({ onLine: true });
		const peer = { id: 'peer-e', url: 'https://peer-e.example/gun', moved: 'https://other.example/gun' };
		loaded.bye(peer);
		assert.strictEqual(loaded.mesh.hiCalls.length, 0);
	});

	it('clears a stale offline retry when online again', () => {
		const loaded = loadAxe({ onLine: true });
		const peer = { id: 'peer-c', url: 'https://peer-c.example/gun', retry: 1 };
		loaded.bye(peer);
		assert.strictEqual(peer.retry, 0);
		assert.deepStrictEqual(loaded.mesh.hiCalls, ['https://fallback.network/gun']);
	});
});
