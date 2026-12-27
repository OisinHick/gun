// SEA: content-addressed data in a user graph (issue 1267), and the hint for a refused write (issue 976).
// Run with `npx mocha --exit test/bug/sea-issues.js`.
const expect = require('../expect');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Gun = require('../..');
const SEA = Gun.SEA;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Reported issues of SEA', function () {
	this.timeout(30000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-sea-issues-'));
	const log = console.log;
	let count = 0;
	let alice, bob, carol;
	const create = (options) =>
		Gun({
			localStorage: false,
			multicast: false,
			service: false,
			stats: false,
			axe: false,
			radisk: false,
			file: path.join(folder, '' + ++count),
			...options
		});
	const login = (gun, pair) => new Promise((resolve) => gun.user().auth(pair, resolve));
	// Hands one value to a new gun, as another peer would. Resolves with what it keeps and its answer.
	async function receive(soul, key, text, state = Gun.state()) {
		const gun = create();
		const id = String.random(9);
		let err;
		gun._.on('out', function (msg) {
			if (msg['@'] === id) {
				err = msg.err;
			}
			this.to.next(msg);
		});
		gun._.on('in', { '#': id, put: { [soul]: { _: { '#': soul, '>': { [key]: state } }, [key]: text } } });
		await wait(200);
		return { value: (gun._.graph[soul] || {})[key], err };
	}
	before(async () => {
		console.log = () => {}; // every refused signature is logged
		[alice, bob, carol] = [await SEA.pair(), await SEA.pair(), await SEA.pair()];
	});
	after(() => {
		console.log = log;
		fs.rmSync(folder, { recursive: true, force: true });
	});

	describe('content addressing in a user graph (1267)', () => {
		const data = '{"x":1}';
		let soul, base64;
		before(async () => {
			soul = '~' + alice.pub + '/#links';
			base64 = await SEA.work(data, null, null, { name: 'SHA-256' });
		});
		// The value as it travels between peers, signed by `pair` for this key.
		async function signedBy(pair, key, value, state, more) {
			const message = { '#': soul, '.': key, ':': value, '>': state };
			const { s } = await SEA.sign(message, pair, null, { raw: 1 });
			return JSON.stringify({ ':': value, '~': s, ...more });
		}
		const hashError = 'Data hash not same as hash!';

		it('accepts signed data with the right hash, in base64 and hex', async () => {
			for (const hash of [base64, Buffer.from(base64, 'base64').toString('hex')]) {
				const key = 'note#' + hash;
				const text = await signedBy(alice, key, data, 5);
				expect(await receive(soul, key, text, 5)).to.eql({ value: text, err: undefined });
			}
		});
		it('refuses a wrong hash with a valid signature', async () => {
			const key = 'note#' + base64;
			expect(await receive(soul, key, await signedBy(alice, key, 'other', 5), 5)).to.eql({
				value: undefined,
				err: hashError
			});
			// The hash of the signed text, instead of the value in it.
			const text = await signedBy(alice, 'note', data, 5);
			const wrapped = 'note#' + (await SEA.work(text, null, null, { name: 'SHA-256' }));
			expect((await receive(soul, wrapped, text, 5)).value).to.be(undefined);
		});
		it('refuses the right hash with a wrong or missing signature', async () => {
			const key = 'note#' + base64;
			const other = 'other#' + base64;
			for (const text of [
				data, // not signed
				JSON.stringify({ ':': data }),
				JSON.stringify({ ':': data, '~': 'abcd' }),
				await signedBy(bob, key, data, 5), // by someone else
				await signedBy(alice, other, data, 5), // for another key
				await signedBy(alice, key, data, 4) // for another state
			]) {
				const { value, err } = await receive(soul, key, text, 5);
				expect(value).to.be(undefined);
				expect(err).to.be('Unverified data.');
			}
		});
		it('checks the certificate as well', async () => {
			const key = bob.pub + '#' + base64;
			const policy = { '*': '#links', '+': '*' };
			const certBy = (issuer) => SEA.certify(bob.pub, policy, issuer, null, { raw: 1 });
			const good = { '+': await certBy(alice), '*': bob.pub };
			const text = await signedBy(bob, key, data, 5, good);
			expect(await receive(soul, key, text, 5)).to.eql({ value: text, err: undefined });
			const wrongHash = await signedBy(bob, key, 'other', 5, good);
			expect(await receive(soul, key, wrongHash, 5)).to.eql({ value: undefined, err: hashError });
			const forged = await signedBy(bob, key, data, 5, { '+': await certBy(bob), '*': bob.pub });
			expect((await receive(soul, key, forged, 5)).value).to.be(undefined);
			const notBob = await signedBy(carol, key, data, 5, good);
			expect((await receive(soul, key, notBob, 5)).value).to.be(undefined);
		});
		it('refuses a wrong hash from the owner before it is sent', async () => {
			const gun = create();
			await login(gun, alice);
			const links = gun.user().get('#links');
			links.get('good#' + base64).put(data);
			links.get('bad#' + base64).put('other');
			await wait(300);
			const node = gun._.graph[soul];
			expect(JSON.parse(node['good#' + base64])[':']).to.be(data);
			expect(node['bad#' + base64]).to.be(undefined);
		});
		it('stays strict for public data', async () => {
			expect((await receive('#', base64, data)).value).to.be(data);
			expect(await receive('#', base64, 'other')).to.eql({ value: undefined, err: hashError });
			// A signed value is only its own text here.
			const text = await signedBy(alice, base64, data, 5);
			expect((await receive('#', base64, text, 5)).value).to.be(undefined);
		});
	});

	it('says why a write to the graph of someone else is refused, for our own writes (976)', async () => {
		const lines = [];
		const quiet = console.log;
		console.log = (...args) => lines.push(args.join(' '));
		const gun = create();
		const hint = 'Only the user ~' + bob.pub + ' can write to';
		const count = () => lines.filter((line) => line.includes(hint)).length;
		try {
			const soul = '~' + bob.pub;
			const fromPeer = Object.assign(() => {}, { via: { id: 'peer' } }); // as the mesh marks it
			const put = { [soul]: { _: { '#': soul, '>': { a: 1 } }, a: 'from a peer' } };
			gun._.on('in', { '#': String.random(9), put, _: fromPeer });
			await wait(200);
			expect(gun._.graph[soul]).to.be(undefined);
			expect(count()).to.be(0);
			for (const pair of [null, alice]) {
				if (pair) {
					await login(gun, pair);
				}
				const ack = await new Promise((resolve) => gun.user(bob.pub).get('a').put('b', resolve));
				expect(ack.err).to.be('Unverified data.');
			}
			expect(count()).to.be(1); // once for each user
		} finally {
			console.log = quiet;
		}
	});
});
