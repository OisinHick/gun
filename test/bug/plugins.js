// The chain plugins in lib/: afore, open, load, time and unset. All of these fail on the code before.
// Run with `npx mocha --exit test/bug/plugins.js`.
const expect = require('../expect');
const os = require('os');
const path = require('path');
const Gun = require('../..');
require('../../lib/open');
require('../../lib/load');
require('../../lib/unset');
require('../../lib/time');
const afore = require('../../lib/afore');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Plugins', function () {
	this.timeout(30000);
	let count = 0;
	let gun;
	beforeEach(() => {
		gun = Gun({
			localStorage: false,
			radisk: false,
			multicast: false,
			service: false,
			stats: false,
			axe: false,
			file: path.join(os.tmpdir(), 'gun-plugins-' + process.pid + '-' + ++count)
		});
	});
	// The souls and keys of all chains that somebody listens to.
	function listeners() {
		const found = [];
		const seen = new Set();
		(function walk(context, name) {
			if (seen.has(context)) {
				return;
			}
			seen.add(context);
			Object.keys(context.any || {}).forEach(() => found.push(name));
			Object.keys(context.next || {}).forEach((key) => walk(context.next[key], name + '/' + key));
			Object.keys(context.each || {}).forEach((key) => walk(context.each[key]._, name + '/map'));
		})(gun._, '');
		return found;
	}

	it('afore() adds a listener before the others, once', () => {
		const seen = [];
		const context = gun._;
		const listen = (name) =>
			function (msg) {
				seen.push(name);
				if (seen.length < 20) {
					this.to.next(msg);
				}
			};
		const old = context.on('custom', listen('old'));
		const first = afore(context.on('custom'), listen('first'));
		context.on('custom', 1);
		expect(seen.splice(0)).to.eql(['first', 'old']);
		old.off();
		context.on('custom', 1);
		expect(seen.splice(0)).to.eql(['first']);
		first.off();
		context.on('custom', 1);
		expect(seen).to.eql([]);
	});

	describe('open()', () => {
		it('follows a link that changes, without mixing the nodes', async () => {
			let doc;
			gun.get('a').put({ x: 1 });
			gun.get('b').put({ y: 2 });
			gun.get('doc').put({ first: { '#': 'a' }, second: { '#': 'a' } });
			gun.get('doc').open((data) => (doc = data));
			await wait(100);
			gun.get('doc').get('first').put(gun.get('b'));
			await wait(100);
			expect(doc).to.eql({ first: { y: 2 }, second: { x: 1 } });
			gun.get('a').put({ x: 5 });
			gun.get('doc').get('first').put(gun.get('a'));
			await wait(100);
			expect(doc).to.eql({ first: { x: 5 }, second: { x: 5 } });
			expect(listeners().sort()).to.eql(['/a', '/doc']);
		});
		it('does the same if the chain itself is a link', async () => {
			let doc;
			const current = gun.get('app').get('current');
			gun.get('a').put({ x: 1 });
			gun.get('b').put({ y: 2 });
			current.put(gun.get('a'));
			current.open((data) => (doc = data));
			await wait(100);
			for (const [value, expected] of [
				[gun.get('b'), { y: 2 }],
				[null, null],
				[gun.get('a'), { x: 1 }],
				[7, 7],
				[gun.get('b'), { y: 2 }]
			]) {
				current.put(value);
				await wait(100);
				expect(doc).to.eql(expected);
			}
		});
		it('shows the object that is written after null or a plain value (515, 364)', async () => {
			for (const first of [null, 'text']) {
				const node = gun.get('app').get('node of ' + first);
				const opened = [];
				const loaded = [];
				node.put(first);
				node.open((data) => opened.push(data));
				await wait(100);
				node.load((data) => loaded.push(data));
				await wait(200);
				node.put({ name: 'c' });
				await wait(100);
				node.load((data) => loaded.push(data));
				await wait(200);
				expect(opened).to.eql([first, { name: 'c' }]);
				expect(loaded).to.eql([first, { name: 'c' }]);
			}
		});
		it('replaces a link at the maximum depth', async () => {
			let doc;
			gun.get('doc').put({ link: { '#': 'a' }, was: 1 });
			gun.get('doc').open((data) => (doc = data), { depth: 1 });
			await wait(100);
			gun.get('doc').put({ link: { '#': 'b' }, was: { '#': 'c' } });
			await wait(100);
			expect(doc).to.eql({ link: { '#': 'b' }, was: { '#': 'c' } });
		});
		it('points a link to the document itself at the same object', async () => {
			let doc;
			gun.get('loop').put({ name: 'loop', self: { '#': 'loop' } });
			gun.get('loop').open((data) => (doc = data));
			await wait(100);
			expect(doc.self === doc).to.be(true);
		});
		it('does not find souls such as "constructor" in its own objects', async () => {
			let doc;
			gun.get('doc').put({ a: { '#': 'constructor' }, b: { '#': '__proto__' } });
			gun.get('doc').open((data) => (doc = data));
			await wait(100);
			expect(typeof doc.a).to.be('object');
			expect(doc.b === Object.prototype).to.be(false);
		});
		it('does not change the options, so they can be used again', async () => {
			const options = { wait: 20 };
			const seen = [];
			gun.get('a').put({ x: 1 });
			gun.get('b').put({ y: 2 });
			gun.get('a').open((data) => seen.push(data), options);
			gun.get('b').open((data) => seen.push(data), options);
			await wait(150);
			expect(seen).to.eql([{ x: 1 }, { y: 2 }]);
			expect(options).to.eql({ wait: 20 });
		});
		it('stops everything with event.off(), and with off() on the chain', async () => {
			let calls = 0;
			let event;
			const doc = gun.get('doc');
			doc.put({ a: { b: { c: 1 } }, empty: {}, missing: { '#': 'nowhere' } });
			for (const stop of [() => event.off(), () => doc.off()]) {
				doc.open((data, key, state, listener) => {
					calls++;
					event = listener;
				});
				await wait(100);
				expect(calls).to.be(1);
				expect(listeners().length).to.be(5);
				doc.get('a').get('b').put({ c: Math.random() });
				stop();
				await wait(100);
				expect(calls).to.be(1);
				expect(listeners()).to.eql([]);
				calls = 0;
			}
		});
	});

	describe('load()', () => {
		it('leaves no listeners', async () => {
			const seen = [];
			gun.get('doc').put({ empty: {}, missing: { '#': 'nowhere' }, value: 1 });
			gun.get('doc').load((data) => seen.push(data));
			gun.get('not there').load((data) => seen.push(data));
			gun
				.get('doc')
				.get('not there')
				.load((data) => seen.push(data));
			await wait(1500); // load() waits a second for the nodes that are not there
			expect(seen).to.eql([undefined, undefined, { empty: {}, missing: {}, value: 1 }]);
			expect(listeners()).to.eql([]);
		});
		it('loads each item of a map, also one that comes later', async () => {
			const seen = [];
			gun.get('list').set({ i: 1 });
			gun
				.get('list')
				.map()
				.load((data) => seen.push(data.i));
			await wait(200);
			gun.get('list').set({ i: 2 });
			await wait(200);
			expect(seen).to.eql([1, 2]);
		});
	});

	it('unset() ignores what is not a chain', async () => {
		const list = gun.get('list');
		const item = list.set({ i: 1 });
		await wait(50);
		list.unset({});
		list.unset();
		list.unset('text');
		await wait(50);
		expect(Object.keys(gun._.graph.list)).to.eql(['_', item._.link || item._.soul]);
	});

	describe('time()', () => {
		// Shortly after the start of a second.
		async function newSecond() {
			await wait(1010 - (Date.now() % 1000));
		}
		it('reads the last items, and not the others of the same second', async () => {
			const line = gun.get('time');
			await newSecond();
			for (let i = 0; i < 5; i++) {
				line.time('item ' + i);
				await wait(20);
			}
			const seen = [];
			const none = [];
			line.time((data) => seen.push(data), 3);
			line.time((data) => none.push(data));
			await wait(200);
			expect(seen).to.eql(['item 4', 'item 3', 'item 2']);
			expect(none).to.eql([]);
		});
		it('goes on after the second in which it started', async () => {
			const line = gun.get('time');
			const seen = [];
			await newSecond();
			line.time('first');
			line.time((data) => seen.push(data));
			await wait(20);
			seen.length = 0;
			for (let i = 0; i < 4; i++) {
				line.time(i);
				await wait(600);
			}
			expect(seen).to.eql([0, 1, 2, 3]);
		});
		it('goes on after the minute, hour, day, month and year change (953)', async () => {
			const real = Gun.state;
			let clock;
			Gun.state = Object.assign(() => +new Date(clock), real);
			try {
				for (const old of [undefined, '2020-10-30T09:00:00Z']) {
					const line = gun.get('time ' + old);
					if (old) {
						clock = old;
						line.time('old');
						await wait(50);
					}
					clock = '2020-10-30T10:10:10Z';
					const seen = [];
					line.time((data) => seen.push(data));
					await wait(50);
					const times = [
						'2020-10-30T10:10:11Z',
						'2020-10-30T10:11:12Z',
						'2020-10-30T11:00:01Z',
						'2020-10-31T00:00:01Z',
						'2020-11-01T00:00:01Z',
						'2021-01-01T00:00:01Z'
					];
					for (clock of times) {
						line.time(clock);
						await wait(50);
					}
					expect(seen).to.eql(times);
				}
			} finally {
				Gun.state = real;
			}
		});
		it('can start in the past, and leave out new items', async () => {
			const line = gun.get('time');
			await newSecond();
			await wait(800);
			line.time('old');
			await wait(50);
			const start = new Date();
			await wait(50);
			line.time('late in its second');
			await wait(400);
			const both = [];
			const past = [];
			line.time((data) => both.push(data), { start, last: 1 });
			line.time((data) => past.push(data), { last: 2, next: false });
			await wait(200);
			line.time('new');
			await wait(200);
			expect(both.sort()).to.eql(['late in its second', 'new', 'old']);
			expect(past).to.eql(['late in its second', 'old']);
		});
	});

	describe('load() with linked nodes that come later (1346)', () => {
		// Answers reads from `graph`, each after `delay` ms, as a slow relay would.
		function answerLate(graph, delay) {
			gun._.on('get', function (msg) {
				this.to.next(msg);
				const node = graph[msg.get['#']];
				if (node) {
					setTimeout(() => {
						gun._.on('in', { '@': msg['#'], put: { [node._['#']]: JSON.parse(JSON.stringify(node)) } });
					}, delay);
				}
			});
		}
		const node = (soul, data) => {
			const states = {};
			Object.keys(data).forEach((key) => (states[key] = 1));
			return { _: { '#': soul, '>': states }, ...data };
		};
		const load = (soul) => new Promise((resolve) => gun.get(soul).load(resolve));

		it('waits for all of them', async () => {
			const graph = { list: node('list', { a: { '#': 'a' }, b: { '#': 'b' } }) };
			graph.a = node('a', { text: 'one', more: { '#': 'c' } });
			graph.b = node('b', { text: 'two' });
			graph.c = node('c', { text: 'three' });
			answerLate(graph, 200);
			expect(await load('list')).to.eql({ a: { text: 'one', more: { text: 'three' } }, b: { text: 'two' } });
		});
		it('gives up on a node that nobody has', async () => {
			answerLate({ list: node('list', { a: { '#': 'nowhere' }, b: 1 }) }, 10);
			const start = Date.now();
			expect(await load('list')).to.eql({ a: {}, b: 1 });
			expect(Date.now() - start).to.be.below(3000);
		});
	});

	describe('the answer to a write when nobody can acknowledge it (997)', () => {
		const put = (key) => {
			const start = Date.now();
			return new Promise((resolve) => {
				gun.get('alone' + key).put({ a: 1 }, (ack) => resolve({ ack, time: Date.now() - start }));
			});
		};
		it('comes soon', async () => {
			const { ack, time } = await put(1);
			expect(ack.lack).to.be(true);
			expect(time).to.be.below(2000);
		});
		it('waits for a storage plugin', async () => {
			gun._.on('put', function (msg) {
				this.to.next(msg);
				setTimeout(() => gun._.on('in', { '@': msg['#'], ok: 1 }), 600);
			});
			const { ack } = await put(2);
			expect(ack.err).to.be(undefined);
			expect(ack.ok).to.be.ok();
		});
		it('waits for a peer', async () => {
			gun._.opt.peers.slow = { id: 'slow' };
			const answer = await Promise.race([put(3), wait(1500).then(() => 'waiting')]);
			expect(answer).to.be('waiting');
		});
		it('still names a real error', async () => {
			const user = await Gun.SEA.pair();
			const start = Date.now();
			const ack = await new Promise((resolve) =>
				gun
					.get('~' + user.pub)
					.get('a')
					.put('b', resolve)
			);
			expect(ack.err).to.be('Unverified data.');
			expect(Date.now() - start).to.be.below(2000);
		});
	});
});
