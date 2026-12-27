// Reads and writes that wait for data from a disk or a peer. Two tests about on() and off() also pass on
// the code before; the others fail there.
// Run with `npx mocha --exit test/bug/late-answers.js`.
const expect = require('../expect');
const Gun = require('../../gun');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Data that comes late', function () {
	this.timeout(20000);
	// An instance with a storage that answers after 20 ms.
	function create(saved) {
		const gun = Gun({ localStorage: false, WebSocket: false });
		const disk = JSON.parse(JSON.stringify(saved || {}));
		gun.reads = 0;
		gun._.on('get', function (msg) {
			this.to.next(msg);
			gun.reads++;
			const node = disk[msg.get['#']];
			const key = msg.get['.'];
			let found = node;
			if (node && typeof key === 'string') {
				found =
					key in node ? Gun.state.ify({}, key, Gun.state.is(node, key), node[key], msg.get['#']) : undefined;
			}
			setTimeout(() => Gun.on.get.ack(msg, found), 20);
		});
		gun._.on('put', function (msg) {
			this.to.next(msg);
			const { '#': soul, '.': key, ':': value, '>': state } = msg.put;
			disk[soul] = Gun.state.ify(disk[soul], key, state, value, soul);
			setTimeout(() => gun._.on('in', { '@': msg['#'], ok: 1 }), 20);
		});
		return gun;
	}
	const node = (soul, data) => ({
		_: { '#': soul, '>': Object.fromEntries(Object.keys(data).map((key) => [key, 1])) },
		...data
	});
	const saved = {
		app: node('app', { list: { '#': 'app/list' } }),
		'app/list': node('app/list', { a: { '#': 'a' }, b: { '#': 'b' } }),
		a: node('a', { t: 1 }),
		b: node('b', { t: 2 })
	};
	const plain = (data) => data && JSON.parse(JSON.stringify({ ...data, _: undefined }));

	describe('off()', () => {
		it('lets a once() before it call back, once', async () => {
			for (const read of [
				(gun) => gun.get('app').get('list'),
				(gun) => gun.get('a'),
				(gun) => gun.get('a').get('t')
			]) {
				const gun = create(saved);
				const calls = [];
				const chain = read(gun);
				chain.once((data) => calls.push(data));
				chain.off();
				await wait(400);
				expect(calls.length).to.be(1);
				expect(calls[0]).not.to.be(undefined);
			}
		});
		it('stops on() at once, also while a once() waits', async () => {
			const gun = create(saved);
			const heard = [];
			const chain = gun.get('app').get('list');
			chain.on((data) => heard.push(data));
			chain.once(() => {});
			chain.off();
			await wait(400);
			gun.get('app/list').put({ c: 1 });
			await wait(200);
			expect(heard).to.eql([]);
		});
		it('does not stop an on() that is added while a once() waits', async () => {
			const gun = create(saved);
			const chain = gun.get('app').get('list');
			let last;
			chain.once(() => {});
			chain.off();
			chain.on((data) => (last = data));
			await wait(400);
			gun.get('app/list').put({ c: 1 });
			await wait(200);
			expect(last.c).to.be(1);
		});
		it('keeps a write that is under way, and later ones work', async () => {
			for (const delay of [0, 1, 30]) {
				const gun = create(saved);
				const chain = gun.get('app').get('new');
				const acks = [];
				chain.get('one').put(1, (ack) => acks.push(ack.err || 'ok'));
				if (delay) {
					await wait(delay);
				}
				chain.off();
				await wait(500);
				gun
					.get('app')
					.get('new')
					.get('two')
					.put(2, (ack) => acks.push(ack.err || 'ok'));
				await wait(500);
				expect(acks).to.eql(['ok', 'ok']);
				let found;
				gun
					.get('app')
					.get('new')
					.once((data) => (found = plain(data)));
				await wait(400);
				expect(found).to.eql({ one: 1, two: 2 });
			}
		});
	});

	it('once().map() gives the items and not the list itself', async () => {
		const gun = create(saved);
		const keys = [];
		gun
			.get('app')
			.get('list')
			.once()
			.map()
			.once((data, key) => keys.push(key));
		await wait(600);
		expect(keys.sort()).to.eql(['a', 'b']);
	});

	it('put() into a long list reads each new item only once', async () => {
		const gun = create();
		const list = gun.get('app').get('list');
		const add = (from) => {
			const items = {};
			for (let i = 0; i < 100; i++) {
				items['k' + (from + i)] = { n: i };
			}
			return new Promise((resolve) => list.put(items, resolve));
		};
		await add(0);
		gun.reads = 0;
		await add(100);
		expect(gun.reads < 300).to.be(true);
		expect(Object.keys(gun._.graph['app/list']).length).to.be(201);
	});

	it('on() after a write gets the other fields from a storage that answers at once', async () => {
		const texts = {
			gun: 0,
			'late/': JSON.stringify({ app: saved.app, 'app/list': node('app/list', { old: 1 }) })
		};
		const store = { getItem: (key) => texts[key] || null, setItem: (key, text) => (texts[key] = text) };
		const gun = Gun({ localStorage: store, file: 'late/', WebSocket: false });
		const list = gun.get('app').get('list');
		list.put({ added: 2 });
		await wait(200);
		const heard = [];
		list.on((data) => heard.push(plain(data)));
		await wait(400);
		expect(heard[heard.length - 1]).to.eql({ old: 1, added: 2 });
		expect(heard.length < 3).to.be(true);
	});

	it('get() without a soul reports it and calls back', async () => {
		const gun = create();
		for (const lex of [{}, { '#': null }]) {
			const calls = [];
			gun.get(lex).once((data) => calls.push(data));
			await wait(100);
			expect(calls).to.eql([undefined]);
		}
	});
});
