// Two limits of SEA accounts that were left in the code.
// 1. Accounts made before 2019 published their `auth` record ({ek: encrypted keys, s: salt}) with a
//    signature of the text "[object Object]". Anyone could copy it below a record of their own.
// 2. A write followed by user.leave() was refused with "Unverified data." (issue 725).
// Run with `npx mocha --exit test/bug/sea-account.js`.
const expect = require('../expect');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Gun = require('../..');
const SEA = Gun.SEA;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SEA accounts', function () {
	this.timeout(30000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-sea-account-'));
	let count = 0;
	const create = (options) =>
		Gun({
			localStorage: false,
			multicast: false,
			service: false,
			stats: false,
			axe: false,
			file: path.join(folder, '' + ++count),
			...options
		});
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	// The account of test/sea/sea.js 'legacy', made with gun@0.9.99999: alias bob, password test123.
	const source = fs.readFileSync(path.join(__dirname, '../sea/sea.js'), 'utf8');
	const encoded = source.split("it('legacy', ")[1].match(/atob\(\s*'([^']+)'/)[1];
	const old = JSON.parse(Buffer.from(encoded, 'base64').toString('binary'));
	const soul = old._['#'];
	const priv = 'leIA-BOFLECsOOdT_B8B0s1Ii0VHZZGlHz8q_dK-xLs';
	// A record of someone else, below the signature of the account.
	const forge = (record) =>
		'SEA' + JSON.stringify({ m: JSON.stringify(record), s: JSON.parse(old.auth.slice(3)).s });
	// Hands `auth` to `gun` as another peer would.
	async function receive(gun, auth, state) {
		gun._.on('in', {
			'#': String.random(9),
			put: { [soul]: { _: { '#': soul, '>': { auth: state } }, auth } }
		});
		await wait(300);
		return (gun._.graph[soul] || {}).auth;
	}
	// A gun whose store holds the old account, as an old version would have left it.
	async function stored(auth) {
		const file = path.join(folder, '' + ++count);
		const trusted = function () {};
		trusted.faith = true; // as lib/store.js marks what it has read
		create({ file })._.on('in', {
			'#': String.random(9),
			put: {
				[soul]: { ...old, auth },
				'~@bob': Gun.state.ify({}, soul, 1, { '#': soul }, '~@bob')
			},
			_: trusted
		});
		await wait(1000);
		return { gun: create({ file }) }; // not the chain itself: `await` would take it for a promise
	}
	const login = (gun) => new Promise((resolve) => gun.user().auth('bob', 'test123', resolve));

	describe('the old, weak signature of an `auth` record', () => {
		const log = console.log;
		before(() => (console.log = () => {})); // every refused signature is logged
		after(() => {
			console.log = log;
			delete SEA.opt.legacy;
		});

		it('does not verify', async () => {
			expect(await SEA.verify(old.auth, old.pub)).to.be(undefined);
			expect(await SEA.verify(forge({ ek: 'theirs', s: 'salt' }), old.pub)).to.be(undefined);
			expect(await SEA.verify(forge({ anything: 1 }), old.pub)).to.be(undefined);
		});

		it('is refused from other peers', async () => {
			const gun = create({ radisk: false });
			expect(await receive(gun, old.auth, 1)).to.be(undefined);
			expect(await receive(gun, forge({ ek: 'theirs', s: 'salt' }), 2)).to.be(undefined);
		});

		it('never replaces a record where old data is allowed', async () => {
			SEA.opt.legacy = true;
			const gun = create({ radisk: false });
			expect(await receive(gun, old.auth, 1)).to.be(old.auth);
			expect(await receive(gun, forge({ ek: 'theirs', s: 'salt' }), 2)).to.be(old.auth);
			expect(await receive(gun, forge({ anything: 1 }), 2)).to.be(old.auth);
			delete SEA.opt.legacy;
		});

		it('never replaces a record that is only on disk', async () => {
			const { gun } = await stored(old.auth);
			SEA.opt.legacy = true;
			expect(gun._.graph[soul]).to.be(undefined);
			expect(await receive(gun, forge({ ek: 'theirs', s: 'salt' }), 2)).not.to.be.ok();
			delete SEA.opt.legacy;
			const ack = await login(gun);
			expect(ack.err).to.not.be.ok();
			expect(gun.user()._.sea.priv).to.be(priv);
		});

		it('is accepted where old data is allowed and the disk has none', async () => {
			SEA.opt.legacy = true;
			expect(await receive(create(), old.auth, 1)).to.be(old.auth);
			delete SEA.opt.legacy;
		});

		it('still lets the owner log in, and their record is saved again with a real signature', async () => {
			const { gun } = await stored(old.auth);
			const ack = await login(gun);
			expect(ack.err).to.not.be.ok();
			expect(gun.user()._.sea.priv).to.be(priv);
			await wait(1500);
			const auth = gun._.graph[soul].auth;
			expect(auth).not.to.be(old.auth);
			const state = gun._.graph[soul]._['>'].auth;
			expect(state).to.be.above(SEA.opt.shuffle_attack);
			// Another peer accepts the new record.
			expect(await receive(create({ radisk: false }), auth, state)).to.be(auth);
		});

		it('does not log in with keys that are not those of the account', async () => {
			// The keys of someone else, encrypted with the password that the owner will type.
			const other = await SEA.pair();
			const salt = 'salt';
			const proof = await SEA.work('test123', salt);
			const ek = await SEA.encrypt({ priv: other.priv, epriv: other.epriv }, proof, null, { raw: 1 });
			const { gun } = await stored(forge({ ek, s: salt }));
			const ack = await login(gun);
			expect(ack.err).to.be.ok();
			expect(gun.user().is).to.not.be.ok();
		});
	});

	describe('user.leave() right after a write (725)', () => {
		const writes = {
			'a value': (user, ack) => user.get('a').put('b', ack),
			'an object': (user, ack) => user.get('o').put({ x: 1, y: { z: 2 } }, ack),
			'a deep path': (user, ack) => user.get('p').get('q').get('r').put('s', ack),
			'a set': (user, ack) => user.get('list').set({ n: 1 }, ack)
		};
		Object.keys(writes).forEach((name) => {
			it('keeps ' + name, async () => {
				const pair = await SEA.pair();
				const gun = create();
				const user = gun.user();
				await new Promise((resolve) => user.auth(pair, resolve));
				const ack = await new Promise((resolve) => {
					writes[name](user, resolve);
					user.leave();
				});
				expect(ack.err).to.not.be.ok();
				expect(user.is).to.not.be.ok();
				// Signed by the user: another peer accepts every property.
				const other = create({ radisk: false });
				const souls = Object.keys(gun._.graph).filter((key) => key.indexOf('~' + pair.pub) === 0);
				expect(souls.length).to.be.above(0);
				other._.on('in', {
					'#': String.random(9),
					put: Object.fromEntries(souls.map((key) => [key, gun._.graph[key]]))
				});
				await wait(300);
				souls.forEach((key) => {
					expect(other._.graph[key]).to.eql(gun._.graph[key]);
				});
			});
		});

		it('is signed by the user who wrote, not by the one who logs in next', async () => {
			const alice = await SEA.pair();
			const bob = await SEA.pair();
			const gun = create();
			const user = gun.user();
			await new Promise((resolve) => user.auth(bob, resolve));
			const second = await new Promise((resolve) => {
				user.get('a').put('b', resolve);
				user.leave();
				user.auth(alice);
			});
			expect(second.err).to.not.be.ok();
			expect(gun._.graph['~' + bob.pub].a).to.contain('"b"');
		});
	});

	describe('text that looks like a number (804)', () => {
		const texts = ['4e2', '1.0', '-0', ' 7', '12345678901234567890'];
		it('comes back from decrypt as it was', async () => {
			for (const text of texts) {
				expect(await SEA.decrypt(await SEA.encrypt(text, 'secret'), 'secret')).to.be(text);
			}
		});
		it('comes back from verify as it was', async () => {
			const pair = await SEA.pair();
			for (const text of texts) {
				expect(await SEA.verify(await SEA.sign(text, pair), pair.pub)).to.be(text);
			}
		});
		it('does not change numbers, objects and other JSON', async () => {
			for (const value of [400, 0.5, -3, 1e21, 1e-7, true, null, { a: 1 }, [1, 2]]) {
				expect(await SEA.decrypt(await SEA.encrypt(value, 'secret'), 'secret')).to.eql(value);
			}
			expect(await SEA.decrypt(await SEA.encrypt('{"a":1}', 'secret'), 'secret')).to.eql({ a: 1 });
		});
	});

	describe('await on the user (912)', () => {
		const inTime = (promise) => Promise.race([promise, wait(8000).then(() => 'never')]);
		it('gives the account after create() and auth(), with and without a callback', async () => {
			const user = create().user();
			let ack;
			const made = await inTime(user.create('dora', 'long password', (answer) => (ack = answer)));
			expect(made.pub).to.be(user.is.pub);
			expect(ack).to.eql({ ok: 0, pub: made.pub });
			user.leave();
			expect((await inTime(user.auth('dora', 'long password'))).pub).to.be(made.pub);
			expect(user.is.pub).to.be(made.pub);

			const second = create().user();
			expect((await inTime(second.create('eve', 'long password'))).alias).to.be('eve');
			expect(second.is.alias).to.be('eve');
		});
		it('gives undefined when that fails, or when nobody has logged in', async () => {
			const user = create().user();
			expect(await inTime(user)).to.be(undefined);
			expect(await inTime(user.leave())).to.be(undefined);
			expect(await inTime(user.recall({ sessionStorage: true }))).to.be(undefined);
			expect(await inTime(user.create('fay', 'short'))).to.be(undefined);
			expect(await inTime(user.auth('nobody', 'long password', { retries: 0 }))).to.be(undefined);
			const made = await inTime(user.create('fay', 'long password'));
			expect(made.alias).to.be('fay');
			await wait(1000);
			expect(await inTime(user.auth('fay', 'wrong password'))).to.be(undefined);
		});
		it('does not change the chain that create() returns', async () => {
			const user = create().user();
			expect(user.create('gil', 'long password', () => {})).to.be(user);
			await inTime(user);
			user.get('name').put('Gil');
			expect(await inTime(user.get('name').then())).to.be('Gil');
		});
	});
});
