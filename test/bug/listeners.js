// on() and map() listeners run once for each change, off() does not break chains that the program still
// holds, and a put below map() writes to every item. All of these fail on the code before.
// Run with `npx mocha --exit test/bug/listeners.js`.
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Gun = require('../..');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Listeners', function () {
	this.timeout(30000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-listeners-'));
	const servers = [];
	let count = 0;
	const inMemory = () => ({
		localStorage: false,
		radisk: false,
		multicast: false,
		service: false,
		stats: false,
		axe: false,
		file: path.join(folder, '' + ++count)
	});
	async function relay() {
		const web = http.createServer();
		await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
		servers.push(web);
		Gun({ ...inMemory(), radisk: true, web });
		return 'http://127.0.0.1:' + web.address().port + '/gun';
	}
	// Counts the calls of a map().on() listener for each item.
	function counter(list) {
		const calls = {};
		list.map().on((data, key) => {
			calls[key] = (calls[key] || 0) + 1;
		});
		return calls;
	}
	const most = (calls) => Math.max(0, ...Object.values(calls));

	after(() => {
		servers.forEach((web) => web.close());
		fs.rmSync(folder, { recursive: true, force: true });
	});

	['on', 'once'].forEach((how) => {
		it(how + '() below a chain calls back after off() on that chain', async () => {
			const gun = Gun(inMemory());
			const node = () => gun.get('top').get('list');
			node().put({ child: { a: 1 }, name: 'N' });
			await wait(200);
			node().off();
			const found = [];
			node()
				.get('child')
				[how]((data) => found.push(data.a));
			await wait(400);
			expect(found).to.eql([1]);
		});
	});

	describe('on()', () => {
		it('runs once for a node that is in memory, however large', async () => {
			const gun = Gun(inMemory());
			const node = gun.get('large');
			for (let i = 0; i < 60; i++) {
				node.put({ ['key' + i]: i });
			}
			await wait(300);
			let old = 0;
			let young = 0;
			node.on(() => old++);
			await wait(200);
			expect(old).to.be(1);
			// A second listener gets the node as well, and the first one is left alone.
			node.on(() => young++);
			await wait(200);
			expect(young).to.be(1);
			expect(old).to.be(1);
			node.put({ key0: 'changed' });
			await wait(200);
			expect(old).to.be(2);
			expect(young).to.be(2);
		});
		it('does not run for an answer that comes after a write below the node', async () => {
			const gun = Gun(inMemory());
			const node = gun.get('a').get('b');
			node.put({ x: 1 });
			node.get('c').put({ y: 1 });
			await wait(100);
			let calls = 0;
			node.on(() => calls++);
			await wait(100);
			expect(calls).to.be(1);
			// This writes the link to c again. Then the answer to a read comes with the node as it was.
			node.get('c').put({ y: 2 });
			await wait(100);
			const root = gun._;
			root.$.get('a/b')._.on('in', { put: root.graph['a/b'], get: 'a/b', $: root.$.get('a/b') });
			await wait(100);
			expect(calls).to.be(1);
			node.put({ x: 2 });
			await wait(100);
			expect(calls).to.be(2);
		});
		it('waits for the other parts of a node that a peer sends in several', async () => {
			const url = await relay();
			const large = {};
			for (let i = 0; i < 60; i++) {
				large['key' + i] = i;
			}
			Gun({ ...inMemory(), peers: [url] })
				.get('parts')
				.put(large);
			await wait(1000);
			const sizes = [];
			const node = Gun({ ...inMemory(), peers: [url] }).get('parts');
			node.on((data) => sizes.push(Object.keys(data).length - 1));
			await wait(1500);
			expect(sizes).to.eql([60]);
			node.put({ key0: 'changed' });
			await wait(200);
			expect(sizes).to.eql([60, 60]);
		});
		it('runs again when the same value is written again', async () => {
			const gun = Gun(inMemory());
			const seen = [];
			gun
				.get('again')
				.get('a')
				.on((data) => seen.push(data));
			gun.get('again').get('a').put(1);
			await wait(100);
			gun.get('again').get('a').put(1);
			await wait(100);
			expect(seen).to.eql([1, 1]);
		});
		it('does not run for a put below a node that it links to', async () => {
			const gun = Gun(inMemory());
			let calls = 0;
			gun.get('parent').put({ name: 'p', child: { a: 1 } });
			await wait(100);
			gun.get('parent').on(() => calls++);
			await wait(100);
			expect(calls).to.be(1);
			gun.get('parent').get('child').put({ b: 2 });
			gun.get('parent').get('child').get('c').put(3);
			await wait(200);
			expect(calls).to.be(1);
			expect(gun._.graph['parent/child'].c).to.be(3);
		});
		it('gets the new node when a link changes, and the old one when it changes back', async () => {
			const gun = Gun(inMemory());
			const seen = [];
			gun.get('a1').put({ name: 'a' });
			gun.get('b1').put({ name: 'b' });
			gun.get('holder').get('it').put(gun.get('a1'));
			await wait(100);
			gun
				.get('holder')
				.get('it')
				.on((data) => seen.push(data.name));
			await wait(100);
			gun.get('holder').get('it').put(gun.get('b1'));
			await wait(100);
			gun.get('holder').get('it').put(gun.get('a1'));
			await wait(100);
			expect(seen).to.eql(['a', 'b', 'a']);
		});
	});

	describe('map().on()', () => {
		it('runs once for each item that is written here, with a relay that has nothing', async () => {
			const gun = Gun({ ...inMemory(), peers: [await relay()] });
			await wait(200);
			const calls = counter(gun.get('own'));
			for (let i = 0; i < 30; i++) {
				gun
					.get('own')
					.get('k' + i)
					.put({ n: i, m: i });
			}
			await wait(1500);
			expect(Object.keys(calls).length).to.be(30);
			expect(most(calls)).to.be(1);
		});
		it('runs once for each item that another peer writes', async () => {
			const url = await relay();
			const writer = Gun({ ...inMemory(), peers: [url] });
			const reader = Gun({ ...inMemory(), peers: [url] });
			await wait(200);
			const calls = counter(reader.get('others'));
			await wait(200);
			for (let i = 0; i < 30; i++) {
				writer
					.get('others')
					.get('k' + i)
					.put({ n: i, m: i });
			}
			await wait(1500);
			expect(Object.keys(calls).length).to.be(30);
			expect(most(calls)).to.be(1);
		});
		it('runs once for each item that is read from a relay, also when the answer has many parts', async () => {
			const url = await relay();
			const writer = Gun({ ...inMemory(), peers: [url] });
			for (let i = 0; i < 120; i++) {
				writer
					.get('stored')
					.get('k' + i)
					.put({ n: i, text: 'x'.repeat(300), deep: { n: i } });
			}
			await wait(2500);
			const reader = Gun({ ...inMemory(), peers: [url] });
			const calls = counter(reader.get('stored'));
			await wait(2500);
			expect(Object.keys(calls).length).to.be(120);
			expect(most(calls)).to.be(1);
			// and again for an item that changes
			writer.get('stored').get('k5').put({ n: 'new' });
			await wait(500);
			expect(calls.k5).to.be(2);
			expect(most(calls)).to.be(2);
		});
	});

	describe('off()', () => {
		it('a chain below it still reads and writes afterwards', async () => {
			for (const which of ['list', 'item']) {
				const gun = Gun(inMemory());
				const list = gun.get('off-' + which);
				const item = list.get('x');
				const field = item.get('n');
				item.put({ n: 1 });
				field.on(() => {});
				await wait(100);
				(which === 'list' ? list : item).off();
				field.put(2);
				await wait(100);
				expect(gun._.graph['off-' + which + '/x'].n).to.be(2);
				const seen = [];
				field.on((data) => seen.push(data));
				await wait(100);
				field.put(3);
				await wait(100);
				expect(seen).to.eql([2, 3]);
			}
		});
		it('get() returns the chain that the program still holds', async () => {
			const gun = Gun(inMemory());
			const item = gun.get('same').get('x');
			item.put({ n: 1 });
			await wait(50);
			item.off();
			expect(gun.get('same').get('x')).to.be(item);
			const seen = [];
			item.on((data) => seen.push(data.n));
			gun.get('same').get('x').put({ n: 2 });
			await wait(100);
			expect(seen.pop()).to.be(2);
		});
	});

	describe('put() below map()', () => {
		const items = { a: { v: 1, w: 1 }, b: { v: 2, w: 2 }, c: { v: 3, w: 3 } };
		it('writes a field of every item (121)', async () => {
			const gun = Gun({ ...inMemory(), radisk: true }); // storage, for the acks
			gun.get('each').put(items);
			await wait(100);
			let acks = 0;
			gun
				.get('each')
				.map()
				.get('v')
				.put(100, (ack) => (acks += ack.err ? 0 : 1));
			await wait(500);
			const graph = gun._.graph;
			expect(['a', 'b', 'c'].map((key) => graph['each/' + key].v)).to.eql([100, 100, 100]);
			expect(['a', 'b', 'c'].map((key) => graph['each/' + key].w)).to.eql([1, 2, 3]);
			expect(acks).to.be(3);
			// nothing else was written
			expect(Object.keys(graph).sort()).to.eql(['each', 'each/a', 'each/b', 'each/c']);
		});
		it('writes to the items themselves, and only to those of a filter', async () => {
			const gun = Gun(inMemory());
			gun.get('some').put(items);
			await wait(100);
			gun.get('some').map({ '*': 'b' }).put({ seen: true });
			await wait(500);
			const graph = gun._.graph;
			expect(graph['some/b'].seen).to.be(true);
			expect(graph['some/a'].seen).to.be(undefined);
			expect(graph['some/b'].v).to.be(2);
		});
		it('answers when there are no items', async () => {
			const gun = Gun(inMemory());
			let acked;
			gun
				.get('none')
				.map()
				.get('v')
				.put(1, (ack) => (acked = ack));
			await wait(500);
			expect(acked && !acked.err).to.be.ok();
			expect(Object.keys(gun._.graph)).to.eql([]);
		});
	});
});
