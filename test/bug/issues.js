// Problems reported at https://github.com/amark/gun/issues that were still in the code; the number of the
// issue is in each title. Run with `npx mocha --exit test/bug/issues.js`.
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Gun = require('../..');
const SEA = Gun.SEA;

const NO_ACK = 'Error: No ACK yet.'; // nobody can acknowledge a write that is only in memory
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, ms) {
	const end = Date.now() + ms;
	while (!check() && Date.now() < end) {
		await wait(20);
	}
	return check();
}

describe('Reported issues', function () {
	this.timeout(30000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-issues-'));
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
	async function relay(options) {
		const web = http.createServer();
		await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
		servers.push(web);
		const gun = Gun({ ...inMemory(), ...options, web });
		return { gun, url: 'http://127.0.0.1:' + web.address().port + '/gun' };
	}
	after(() => {
		servers.forEach((web) => web.close());
		fs.rmSync(folder, { recursive: true, force: true });
	});

	describe('peers', () => {
		it('a Node client with AXE sends its writes to the relay (983, 1089)', async () => {
			const { gun, url } = await relay({ axe: true });
			Gun({ ...inMemory(), axe: true, peers: [url] })
				.get('from-node')
				.put({ hello: 'relay' });
			const node = () => gun._.graph['from-node'];
			expect(await until(() => node() && node().hello === 'relay', 3000)).to.be(true);
		});
		it('a peer added with opt() is asked for what we listen to (381, 499)', async () => {
			const { gun, url } = await relay();
			gun.get('added-later').put({ hello: 'client' });
			const client = Gun(inMemory());
			let seen;
			client.get('added-later').on((data) => (seen = data.hello));
			await wait(100);
			client.opt({ peers: [url] });
			expect(await until(() => seen === 'client', 3000)).to.be(true);
		});
	});

	describe('put', () => {
		it('can be called twice with the same options (1338)', async () => {
			const gun = Gun(inMemory());
			const options = { opt: {} };
			gun.get('twice').get('a').put(1, null, options);
			gun.get('twice').get('b').put(2, null, options);
			gun.get('twice-set').set({ a: 1 }, null, options);
			gun.get('twice-set').set({ b: 1 }, null, options);
			await wait(100);
			expect(options).to.eql({ opt: {} });
			expect(gun._.graph.twice.b).to.be(2);
			expect(Object.keys(gun._.graph['twice-set']).length).to.be(3);
		});
		it('works on a new path without any storage or peers (941)', async () => {
			const gun = Gun(inMemory());
			gun.get('no-storage').get('b').get('c').put('x');
			let seen;
			gun
				.get('no-storage')
				.get('b')
				.get('c')
				.once((data) => (seen = data));
			expect(await until(() => seen === 'x', 2000)).to.be(true);
		});
		it('saves an empty object below another node without an error (683)', async () => {
			const gun = Gun(inMemory());
			const acks = [];
			gun
				.get('parent')
				.get('child')
				.put({}, (ack) => acks.push(ack.err));
			await wait(300);
			expect(acks.filter((err) => err && err !== NO_ACK)).to.eql([]);
			expect(gun._.graph.parent.child).to.eql({ '#': 'parent/child' });
		});
	});

	describe('reading', () => {
		const items = { a1: 1, a2: 2, b1: 3 };
		it('a LEX works below a link (754, 993, 1051, 1063, 1259, 1267)', async () => {
			const gun = Gun(inMemory());
			gun.get('lex').get('list').put(items);
			await wait(100);
			const seen = [[], [], []];
			const lex = { '.': { '*': 'a' } };
			const list = gun.get('lex').get('list');
			list
				.get(lex)
				.map()
				.on((data, key) => seen[0].push(key));
			list.map(lex).on((data, key) => seen[1].push(key));
			list.map().on((data, key) => seen[2].push(key));
			await wait(300);
			expect(seen.map((keys) => [...new Set(keys)].sort())).to.eql([
				['a1', 'a2'],
				['a1', 'a2'],
				['a1', 'a2', 'b1']
			]);
		});
		it('map() gets every item of several puts in one turn (1406)', async () => {
			const gun = Gun(inMemory());
			const seen = new Set();
			gun
				.get('several')
				.get('list')
				.map()
				.on((data, key) => seen.add(key));
			for (let i = 0; i < 10; i++) {
				gun
					.get('several')
					.get('list')
					.get('item' + i)
					.put({ i });
			}
			await wait(500);
			expect(seen.size).to.be(10);
		});
		it('hundreds of puts below a new node, through a relay, all finish', async () => {
			// Each put waits for the one before it. When they resume inside each other, the stack overflows.
			const server = http.createServer();
			servers.push(server);
			Gun({ ...inMemory(), web: server, radisk: true, file: path.join(folder, 'many') });
			await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
			const gun = Gun({
				...inMemory(),
				axe: false,
				peers: [`http://127.0.0.1:${server.address().port}/gun`]
			});
			let saved = 0;
			for (let i = 0; i < 1000; i++) {
				gun
					.get('many')
					.get('items')
					.get('item' + i)
					.put({ i }, (ack) => (saved += ack.err ? 0 : 1));
			}
			await until(() => saved === 1000, 15000);
			expect(saved).to.be(1000);
		});
		it('once() answers when a link leads to nothing (517)', async () => {
			const gun = Gun(inMemory());
			const seen = [];
			gun.get('to-nothing').put({ link: { '#': 'nothing here' } });
			await wait(50);
			gun
				.get('to-nothing')
				.get('link')
				.once((data) => seen.push(data));
			await wait(600);
			expect(seen).to.eql([undefined]);
		});
		it('off() stops map() listeners, and the chain can be used again (541, 1314)', async () => {
			const gun = Gun(inMemory());
			const list = gun.get('off');
			const seen = [];
			const again = [];
			list.put(items);
			list.map().on((data) => seen.push(data));
			await wait(100);
			seen.length = 0;
			list.off();
			list.put({ a1: 11 });
			await wait(200);
			expect(seen).to.eql([]);
			list.put({ a1: 12 });
			list.get('a1').on((data) => again.push(data));
			await wait(200);
			expect(again.pop()).to.be(12);
		});
		it('once(callback).off() still calls back', async () => {
			const gun = Gun(inMemory());
			const seen = [];
			gun.get('once-off').put({ a: 1 });
			await wait(50);
			gun
				.get('once-off')
				.once((data) => seen.push(data.a))
				.off();
			await wait(300);
			expect(seen).to.eql([1]);
		});
	});

	describe('plugins', () => {
		require('../../lib/open');
		require('../../lib/load');
		require('../../lib/unset');
		const list = { x: { n: 1 }, y: { n: 2 } };
		it('map().open() keeps the items apart (516, 1090)', async () => {
			const gun = Gun(inMemory());
			const seen = {};
			gun.get('open').put(list);
			await wait(50);
			gun
				.get('open')
				.map()
				.open((doc, key) => (seen[key] = doc));
			await wait(300);
			expect(seen).to.eql(list);
		});
		it('open() does not leave an old null in the item (515)', async () => {
			const gun = Gun(inMemory());
			let seen;
			gun.get('open-null').open((doc) => (seen = doc));
			for (const o of [{ p: 1 }, null, { q: 3 }]) {
				gun.get('open-null').put({ o });
				await wait(100);
			}
			expect(seen.o).not.to.have.key('o');
			expect(seen.o.q).to.be(3);
		});
		it('load() answers when there is nothing (896)', async () => {
			const seen = [];
			Gun(inMemory())
				.get('not there')
				.load((doc) => seen.push(doc));
			await wait(500);
			expect(seen).to.eql([undefined]);
		});
		it('unset() works on an item that is not loaded (404)', async () => {
			const gun = Gun(inMemory());
			gun.get('carl').put({ name: 'Carl' });
			gun.get('people').set(gun.get('carl'));
			gun.get('group').get('first').put(gun.get('carl'));
			await wait(100);
			gun.get('people').unset(gun.get('group').get('first'));
			await wait(200);
			expect(gun._.graph.people.carl).to.be(null);
		});
	});

	it('error monitors may replace setTimeout after GUN is loaded (1289)', async () => {
		const real = global.setTimeout;
		const gun = Gun(inMemory());
		const seen = [];
		try {
			global.setTimeout = (...args) => real(...args);
			gun.get('monitored').put({ a: 1, b: { c: 2 } });
			gun
				.get('monitored')
				.map()
				.once((data, key) => seen.push(key));
			await new Promise((resolve) => real(resolve, 400));
		} finally {
			global.setTimeout = real;
		}
		expect(seen.sort()).to.eql(['a', 'b']);
	});
	it('names the right key in an error (780, 1320)', async () => {
		let error;
		Gun(inMemory())
			.get('path')
			.put({ a: { b: 1, c: 2 }, d: { e: [1] } }, (ack) => (error = ack.err));
		await wait(100);
		expect(error).to.contain('path.d.e');
		expect(error).not.to.contain('.a.');
	});
	it('a LEX checks the prefix and the range (1186, 1204)', () => {
		const pattern = { '*': 'a', '>': 'ab', '<': 'ad' };
		expect(['aa', 'ab', 'ac', 'ae', 'b'].filter((text) => String.match(text, pattern))).to.eql(['ab', 'ac']);
	});
	it('ids sort by time (852)', () => {
		const uuid = Gun(inMemory()).back('opt.uuid');
		const ids = Array.from({ length: 2000 }, () => uuid());
		expect(ids.slice().sort()).to.eql(ids);
	});

	describe('SEA', () => {
		it('a certificate checks the prefix and the range (1186)', async () => {
			const [alice, bob] = [await SEA.pair(), await SEA.pair()];
			const cert = await SEA.certify(bob.pub, { '*': 'in', '<': 'in/m' }, alice);
			const gun = Gun(inMemory());
			await new Promise((resolve) => gun.user().auth(bob, resolve));
			const write = async (key) => {
				const errors = [];
				gun
					.get('~' + alice.pub)
					.get(key)
					.put('hi', (ack) => errors.push(ack.err), { opt: { cert } });
				await wait(500);
				return !errors.some((err) => err && err !== NO_ACK) && key in gun._.graph['~' + alice.pub];
			};
			expect(await write('in/a')).to.be(true);
			expect(await write('in/z')).to.be(false);
		});
		it('signs the text that a browser would sign (1253)', async () => {
			require('../../lib/yson');
			const data = { z: 1, a: { y: 2, b: 3 } };
			const text = await new Promise((resolve) =>
				JSON.stringifyAsync(data, (error, result) => resolve(result))
			);
			expect(text).to.be(JSON.stringify(data));
			const sorted = await new Promise((resolve) =>
				JSON.stringifyAsync(
					data,
					(error, result) => resolve(result),
					() => {}
				)
			);
			expect(sorted).to.be('{"a":{"b":3,"y":2},"z":1}');
		});
		it('the name of a deleted account can be used again (755)', async () => {
			const gun = Gun(inMemory());
			const user = gun.user();
			const create = () => new Promise((resolve) => user.create('again', 'long password', resolve));
			const first = await create();
			expect((await create()).err).to.be.ok();
			user.leave();
			expect((await create()).err).to.be('User already created!');
			await new Promise((resolve) => user.delete('again', 'long password', resolve));
			const second = await create();
			expect(second.err).to.be(undefined);
			expect(second.pub).not.to.be(first.pub);
		});
		it('user.is after create() means that writes go to the account', (done) => {
			const gun = Gun(inMemory());
			const user = gun.user();
			user.create('someone', 'long password', async (ack) => {
				user.get('note').put('mine');
				await wait(500);
				try {
					expect(gun._.graph['~' + ack.pub].note).to.contain('mine');
					done();
				} catch (error) {
					done(error);
				}
			});
		});
	});
});
