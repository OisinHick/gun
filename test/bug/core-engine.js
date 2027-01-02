// Damaged messages, options, and small rules of gun.js itself. These fail on the code before, except for one that
// is there for completeness: off() with map().on().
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
		it('with many damaged nodes is handled', async () => {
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
		it('with an update of a single field is ignored', async () => {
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
		it('with an empty soul or key keeps its other parts', async () => {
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

	describe('a message from a peer with a value that cannot be text', () => {
		it('is refused without an exception, and its other fields are kept', async () => {
			const gun = create();
			const state = Date.now();
			const put = { a: { _: { '#': 'a', '>': { x: state, y: state } }, x: { toString: null }, y: 'fine' } };
			gun._.opt.mesh.hear(JSON.stringify({ '#': 'notext', put }), fakePeer('x'));
			await wait(100);
			expect(gun._.graph.a.y).to.be('fine');
			expect('x' in gun._.graph.a).to.be(false);
		});
	});

	describe('a socket that looks open when the page comes back', () => {
		const sockets = [];
		function OpenSocket() {
			sockets.push(this);
			this.readyState = 1;
			this.sent = [];
			this.send = (text) => this.sent.push(text);
			this.close = () => {
				this.readyState = 3;
				this.closed = true;
			};
		}
		let listeners;
		const hadDocument = 'document' in global;
		const oldDocument = global.document;
		const oldWindow = Gun.window;
		beforeEach(() => {
			sockets.length = 0;
			listeners = {};
			global.document = { hidden: false, addEventListener: () => {} };
			Gun.window = { addEventListener: (name, listener) => (listeners[name] = listener) };
		});
		afterEach(() => {
			if (hadDocument) {
				global.document = oldDocument;
			} else {
				delete global.document;
			}
			Gun.window = oldWindow;
		});
		const connect = async () => {
			const gun = create({ WebSocket: OpenSocket, peers: ['http://relay.invalid/gun'] });
			await wait(50);
			sockets[0].onopen();
			sockets[0].sent.length = 0;
			return gun;
		};

		it('is asked for an answer, and replaced when none comes', async () => {
			await connect();
			listeners.focus();
			expect(sockets[0].sent.join('')).to.contain('"dam":"?"');
			await wait(2500);
			expect(sockets[0].closed).to.be(true);
			await wait(2500);
			expect(sockets.length).to.be(2);
		});
		it('is kept when it answers', async () => {
			await connect();
			listeners.focus();
			sockets[0].onmessage({ data: JSON.stringify({ dam: '?', pid: 'other', '@': 'x' }) });
			await wait(2500);
			expect(sockets[0].closed).to.be(undefined);
			expect(sockets.length).to.be(1);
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

	describe('a LEX with "-"', () => {
		// https://github.com/amark/gun/issues/1011
		const letters = 'abcdefghijklmnopqrstuvwxyz';
		const read = async (list) => {
			const found = [];
			list.on((data) => found.push(data));
			await wait(150);
			return found.join('');
		};
		const reversed = letters.split('').reverse().join('');
		const fill = (node) => {
			const data = {};
			letters.split('').forEach((letter) => (data[letter] = letter));
			node.put(data);
			return wait(50);
		};
		it('gives the items in memory from the highest key to the lowest', async () => {
			const node = create().get('list');
			await fill(node);
			expect(await read(node.map({ '.': { '*': '', '-': 1 } }))).to.be(reversed);
			expect(await read(node.map({ '.': { '*': '', '-': 0 } }))).to.be(letters);
			expect(await read(node.map())).to.be(letters);
		});
		it('does so for a node that another one links to, also when it was read before', async () => {
			const node = create().get('top').get('list');
			await fill(node);
			node.on(() => {});
			await wait(50);
			expect(await read(node.get({ '.': { '>': '', '<': '\uffff', '-': 1 } }).map())).to.be(reversed);
		});
		it('sends peers nothing else than the query', async () => {
			const gun = create();
			const peer = fakePeer('p', 'http://p');
			gun._.opt.mesh.hi(peer);
			const node = gun.get('top').get('list');
			await fill(node);
			node.map({ '.': { '*': '', '-': 1 } }).on(() => {});
			await wait(100);
			expect(peer.sent.join()).to.contain('"get"');
			expect(peer.sent.join()).not.to.contain('reversed');
		});
		it('adds later items as they come', async () => {
			const node = create().get('list');
			await fill(node);
			const found = [];
			node.map({ '.': { '*': '', '-': 1 } }).on((data) => found.push(data));
			await wait(100);
			node.get('m2').put('new');
			await wait(100);
			expect(found.join('')).to.be(reversed + 'new');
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

	describe('off() and map()', () => {
		const list = async (gun) => {
			const people = () => gun.get('top').get('people');
			['A', 'B', 'C'].forEach((name) => people().get(name).put({ name }));
			await wait(100);
			return people;
		};
		// Collects what a listener added with on() or once() gets.
		const collect = (chain, how, pick) => {
			const found = [];
			chain[how]((data, key) => found.push(pick(data, key)));
			return found;
		};
		const nameOf = (data) => data.name;

		['on', 'once'].forEach((how) => {
			// https://github.com/amark/gun/issues/1314
			it('off() stops map().' + how + '(), and a new one gets all items', async () => {
				const people = await list(create());
				const before = collect(people().map(), how, nameOf);
				await wait(200);
				people().off();
				const after = collect(people().map(), how, nameOf);
				await wait(200);
				people().get('D').put({ name: 'D' });
				await wait(200);
				expect(before.sort()).to.eql(['A', 'B', 'C']);
				expect(after.sort()).to.eql(['A', 'B', 'C', 'D']);
			});
			// https://github.com/amark/gun/issues/1315
			it('map(fn).' + how + '() gets the items that are there already, each time', async () => {
				const people = await list(create());
				const all = people().map((person) => person);
				const names = people().map((person) => person.name);
				const some = people().map((person) => (person.name === 'B' ? person : undefined));
				const first = collect(all, how, nameOf);
				await wait(200);
				const second = collect(all, how, nameOf);
				const texts = collect(names, how, (name) => name);
				const filtered = collect(some, how, nameOf);
				await wait(200);
				expect(first.sort()).to.eql(['A', 'B', 'C']);
				expect(second.sort()).to.eql(['A', 'B', 'C']);
				expect(texts.sort()).to.eql(['A', 'B', 'C']);
				expect(filtered).to.eql(['B']);
			});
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

	describe('reads that wait for a write', () => {
		it('are not kept in memory after it (592)', async function () {
			this.timeout(20000);
			require('v8').setFlagsFromString('--expose_gc');
			const collect = require('vm').runInNewContext('gc');
			const used = () => {
				collect();
				return process.memoryUsage().heapUsed / 1e6;
			};
			const gun = create();
			const before = used();
			const total = 1000;
			for (let i = 0; i < total; i++) {
				gun
					.get('list592')
					.get('item' + i)
					.put({ exists: true }, () => {});
			}
			const saved = () => Object.keys(gun._.graph.list592 || {}).length > total;
			for (let i = 0; i < 80 && !saved(); i++) {
				await wait(50);
			}
			expect(saved()).to.be(true);
			await wait(200);
			// It was 140 MB: each write kept a function for every read that it had held back.
			expect(used() - before).to.be.below(60);
		});
		it('go on when the write fails', async () => {
			const gun = create();
			gun.get('held').put({ a: 1 });
			await wait(100);
			let fail;
			gun.get('held').put((resolve) => (fail = resolve));
			const got = [];
			gun.get('held').on((data) => got.push(data.a));
			await wait(50);
			expect(got).to.eql([]); // it waits for the write
			fail({ bad: [1] });
			await wait(100);
			expect(got).to.eql([1]);
		});
	});

	describe('the clock', () => {
		const now = Date.now;
		afterEach(() => (Date.now = now));
		it('can step back a little without a write being lost', async () => {
			const gun = create();
			const time = now();
			Date.now = () => time;
			gun.get('clock').put({ a: 1 });
			Date.now = () => time - 20;
			gun.get('clock').get('a').put(2);
			Date.now = now;
			await wait(100);
			expect(gun._.graph.clock.a).to.be(2);
		});
		it('is followed when it is set back far', () => {
			const time = now();
			Date.now = () => time;
			Gun.state();
			Date.now = () => time - 3600000;
			expect(Gun.state() - Gun.state.drift).to.be.below(time - 3500000);
		});
		it('gives rising states within a millisecond', () => {
			const time = now() + 10;
			Date.now = () => time;
			let last = Gun.state();
			for (let i = 0; i < 5000; i++) {
				const state = Gun.state();
				expect(state > last).to.be(true);
				last = state;
			}
		});
	});
});
