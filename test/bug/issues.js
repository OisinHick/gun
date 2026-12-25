// Problems reported at https://github.com/amark/gun/issues that were still in the code; the number of the
// issue is in each title. Run with `npx mocha --exit test/bug/issues.js`.
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Gun = require('../..');
const SEA = Gun.SEA;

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
			expect(acks.filter(Boolean)).to.eql([]);
			expect(gun._.graph.parent.child).to.eql({ '#': 'parent/child' });
		});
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
				return !errors.some(Boolean) && key in gun._.graph['~' + alice.pub];
			};
			expect(await write('in/a')).to.be(true);
			expect(await write('in/z')).to.be(false);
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
