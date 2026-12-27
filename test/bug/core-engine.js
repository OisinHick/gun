// Damaged messages, options, and small rules of gun.js itself. All of these fail on the code before.
// Run with `npx mocha --exit test/bug/core-engine.js`.
const expect = require('../expect');
const Gun = require('../../gun');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Core engine', function () {
	this.timeout(20000);
	const dialed = [];
	function FakeSocket(url) {
		dialed.push(url);
		this.readyState = 0;
	}
	const create = (options) => Gun({ localStorage: false, WebSocket: FakeSocket, ...options });
	const fakePeer = (id, url) => {
		const sent = [];
		return { id, url, sent, wire: { send: (text) => sent.push(text) } };
	};

	describe('a message from a peer', () => {
		it('with thousands of damaged nodes does not stop once()', async () => {
			const gun = create();
			gun.get('a').put({ b: 1 });
			await wait(50);
			const put = {};
			for (let i = 0; i < 30000; i++) {
				put['soul' + i] = {};
			}
			gun._.opt.mesh.hear(JSON.stringify({ '#': 'damaged', put }), fakePeer('x'));
			await wait(500);
			expect(!!gun._.hatch).to.be(false);
			let found;
			gun.get('a').once((data) => (found = data.b));
			await wait(300);
			expect(found).to.be(1);
		});
		it('with an update of a single field, which peers do not send, does not stop once()', async () => {
			const gun = create();
			gun.get('a').put({ b: 1 });
			await wait(50);
			const put = { '#': 'a', '.': 'b', ':': 2, '>': 1 };
			gun._.opt.mesh.hear(JSON.stringify({ '#': 'single', put }), fakePeer('x'));
			let found;
			gun.get('a').once((data) => (found = data.b));
			await wait(300);
			expect(found).to.be(1);
		});
		it('with an empty soul or key is still checked and saved up to its end', async () => {
			const gun = create();
			const state = Date.now();
			const node = (soul, key, value) => ({ _: { '#': soul, '>': { [key]: state } }, [key]: value });
			let relayed;
			gun._.on('out', function (msg) {
				relayed = msg.put || relayed;
				this.to.next(msg);
			});
			const put = { a: node('a', 'v', 1), '': node('', 'v', 2), b: node('b', 'v', 3), bad: { v: 4 } };
			put.c = { _: { '#': 'c', '>': { '': state, v: state } }, '': 5, v: 6 };
			gun._.opt.mesh.hear(JSON.stringify({ '#': 'empty', put }), fakePeer('x'));
			await wait(100);
			expect(Object.keys(gun._.graph).sort()).to.eql(['a', 'b', 'c']);
			expect(Object.keys(relayed).sort()).to.eql(['a', 'b', 'c']);
			expect(Object.keys(relayed.c).sort()).to.eql(['_', 'v']);
		});
	});

	describe('put()', () => {
		it('refuses an empty key instead of losing the other fields', async () => {
			const gun = create();
			let ack;
			gun.get('n').put({ '': 1, a: 2, z: { k: 1 } }, (answer) => (ack = answer));
			await wait(50);
			expect(ack.err).to.be.ok();
			expect(Object.keys(gun._.graph)).to.eql([]);
			gun.get('n').put({ a: 3 }, (answer) => (ack = answer));
			await wait(150);
			expect(gun._.graph.n.a).to.be(3);
		});
	});

	describe('off()', () => {
		it('leaves the listeners of the node above alone', async () => {
			const gun = create();
			const calls = [];
			gun.get('a').put({ b: 1, c: 1 });
			await wait(20);
			gun.get('a').on((data) => calls.push(data.c));
			gun
				.get('a')
				.get('b')
				.on(() => {});
			await wait(20);
			gun.get('a').get('b').off();
			calls.length = 0;
			gun.get('a').get('c').put(2);
			await wait(100);
			expect(calls).to.eql([2]);
		});
	});

	describe('back()', () => {
		it('goes to the root for any negative number', () => {
			const gun = create();
			expect(gun.get('a').get('b').back(-2)).to.be(gun);
		});
	});

	describe('opt()', () => {
		it('changes the options of an instance that exists', () => {
			const gun = create({ lack: 9 });
			gun.opt({ lack: 5, uuid: () => 'mine' });
			expect(gun._.opt.lack).to.be(5);
			expect(gun._.opt.uuid()).to.be('mine');
			expect(gun._.opt.localStorage).to.be(false);
		});
		it('takes options without a prototype', () => {
			const options = Object.assign(Object.create(null), { localStorage: false, WebSocket: FakeSocket });
			expect(Gun(options)._.opt.localStorage).to.be(false);
		});
		it('connects to peers that are given as {url: {}}', async () => {
			dialed.length = 0;
			const gun = create({ peers: { 'http://127.0.0.1:1/gun': {} } });
			await wait(50);
			gun.opt({ peers: { 'http://127.0.0.1:2/gun': {} } });
			expect(dialed).to.eql(['ws://127.0.0.1:1/gun', 'ws://127.0.0.1:2/gun']);
		});
	});

	describe('state()', () => {
		it('never repeats with a negative drift', () => {
			Gun.state.drift = -50;
			const states = [];
			for (let i = 0; i < 50; i++) {
				states.push(Gun.state());
			}
			Gun.state.drift = 0;
			expect(new Set(states).size).to.be(50);
		});
	});

	describe('the list of peers that have a message', () => {
		const setup = () => {
			const gun = create();
			const mesh = gun._.opt.mesh;
			const peers = ['one', 'two', 'three'].map((name) => fakePeer(name, 'http://' + name));
			peers.forEach((peer) => mesh.hi(peer));
			return { gun, mesh, peers };
		};
		const lists = (peer) =>
			peer.sent
				.join()
				.match(/"><":"[^"]*"/g)
				?.map((text) => text.slice(6, -1));

		it('names all of them in a broadcast, but not one that is offline', async () => {
			const { gun, mesh, peers } = setup();
			gun.get('a').put({ b: 1 });
			await wait(50);
			expect(lists(peers[0])).to.eql(['http://one,http://two,http://three']);
			peers.forEach((peer) => (peer.sent.length = 0));
			mesh.bye(peers[2]);
			gun.get('a').put({ b: 2 });
			await wait(50);
			expect(lists(peers[0])).to.eql(['http://one,http://two']);
		});
		it('names nobody when it is sent to one peer', async () => {
			const { mesh, peers } = setup();
			mesh.say({ get: { '#': 'only-one' } }, peers[0]);
			await wait(50);
			expect(peers[0].sent.join()).to.contain('only-one');
			expect(lists(peers[0])).to.be(undefined);
		});
	});

	describe('a message that cannot be written as JSON', () => {
		it('is logged', async () => {
			const logs = [];
			const gun = create({ log: (...parts) => logs.push(parts.join(' ')) });
			gun._.opt.mesh.hi(fakePeer('p'));
			const circular = {};
			circular.circular = circular;
			gun.get('q').put({ a: 1 }, null, { opt: circular });
			await wait(50);
			expect(logs.join()).to.contain('stringify error');
		});
	});
});
