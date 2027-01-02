// SEA: values that do not verify, certificates with an unusable option, options and
// callbacks of SEA's functions, and accounts from early 2019.
// Run with `npx mocha --exit test/bug/sea-firewall.js`.
const expect = require('../expect');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Gun = require('../..');
const SEA = Gun.SEA;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SEA firewall and functions', function () {
	this.timeout(30000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-sea-firewall-'));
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
	afterEach(() => {
		delete SEA.throw; // also when a test fails
	});
	after(() => {
		console.log = log;
		fs.rmSync(folder, { recursive: true, force: true });
	});

	describe('values that do not verify', () => {
		it('are refused in the old format when they are not old data', async () => {
			const signed = await SEA.sign('hello world', alice, null, { raw: 1 });
			for (const prefix of ['', 'SEA']) {
				const { value, err } = await receive('~' + alice.pub, 'alias', prefix + JSON.stringify(signed));
				expect(value).to.be(undefined);
				expect(err).to.be('Unverified data.');
			}
		});

		it('are answered with an error when SEA.throw is set', async () => {
			SEA.throw = true;
			const { value, err } = await receive('~' + alice.pub, 'a', '{":":1,"~":"abcd"}');
			SEA.throw = false;
			expect(value).to.be(undefined);
			expect(err).to.be('Unverified data.');
		});
	});

	it('keeps a text that only looks like a signed value', async () => {
		const gun = create();
		const soul = '~' + alice.pub;
		const text = '{":":1,"~":"x"}';
		await login(gun, alice);
		gun.user().get('a').put(text);
		await wait(300);
		const node = gun._.graph[soul];
		expect(JSON.parse(node.a)[':']).to.be(text);
		expect((await receive(soul, 'a', node.a, node._['>'].a)).value).to.be(node.a);
	});

	describe('SEA.certify', () => {
		const certify = (options) => SEA.certify(bob.pub, 'inbox', alice, null, options);
		it('refuses an expiry that is not a number', async () => {
			for (const expiry of [NaN, '', 'soon', '2027-01-01', Infinity]) {
				expect(await certify({ expiry })).to.be(undefined);
			}
			for (const expiry of [1e13, '10000000000000']) {
				expect((await SEA.verify(await certify({ expiry }), alice.pub)).e).to.be(1e13);
			}
		});
		it('refuses a block list that cannot be used', async () => {
			for (const block of [[bob.pub], { '#': 'soul' }, { write: [bob.pub] }, { write: { '#': {} } }]) {
				expect(await certify({ block })).to.be(undefined);
			}
			expect((await SEA.verify(await certify({ block: 'list' }), alice.pub)).wb).to.be('list');
			expect(await certify({ block: {} })).to.be.ok();
		});
		it('checks a block list of which only a part is in memory', async () => {
			const file = path.join(folder, 'blocked');
			const owner = create({ file, radisk: true });
			await login(owner, alice);
			const list = owner.user().get('blocked');
			list.get(bob.pub).put(true);
			list.get('someone').put(true);
			await wait(1500);
			const cert = await SEA.certify([bob.pub, carol.pub], { '*': 'inbox' }, alice, null, {
				block: 'blocked'
			});
			for (const [pair, expected] of [
				[bob, undefined],
				[carol, 'hello']
			]) {
				const gun = create({ file, radisk: true });
				const graph = gun.get('~' + alice.pub);
				await new Promise((resolve) => graph.get('blocked').get('someone').once(resolve));
				expect(gun._.graph['~' + alice.pub + '/blocked'][bob.pub]).to.be(undefined);
				await login(gun, pair);
				graph.get('inbox').put('hello', null, { opt: { cert } });
				await wait(500);
				const text = gun._.graph['~' + alice.pub].inbox;
				expect(text && JSON.parse(text)[':']).to.be(expected);
			}
		});
	});

	describe('options and callbacks', () => {
		it('SEA.sign and SEA.decrypt do not change the options', async () => {
			const options = {};
			await SEA.sign(await SEA.sign('first', alice), alice, null, options);
			expect(await SEA.verify(await SEA.sign('second', alice, null, options), alice)).to.be('second');
			const encrypted = await SEA.encrypt('secret', 'right');
			expect(await SEA.decrypt(encrypted, 'wrong', null, options)).to.be(undefined);
			expect(await SEA.decrypt(encrypted, 'right', null, options)).to.be('secret');
			expect(options).to.eql({});
		});
		it('SEA.sign signs what somebody else signed, also when SEA.throw is set', async () => {
			SEA.throw = true;
			const twice = await SEA.sign(await SEA.sign({ a: 1 }, alice), bob);
			SEA.throw = false;
			expect((await SEA.verify(twice, bob)).m).to.eql({ a: 1 });
		});
		it('user.create() refuses a pair that cannot sign', async () => {
			const user = create().user();
			const ack = await new Promise((resolve) => user.create({ pub: bob.pub, epub: bob.epub }, resolve));
			expect(ack.err).to.be('No signing key.');
		});
		it('user.secret() and user.grant() answer when nobody is logged in', async () => {
			const user = create().user();
			const secret = await new Promise((resolve) => user.get('a').secret('b', resolve));
			const grant = await new Promise((resolve) => user.get('a').grant(user, resolve));
			expect([secret.err, grant.err]).to.eql(['No user logged in.', 'No user logged in.']);
		});
		it('JSON.parseAsync and JSON.stringifyAsync run a callback that throws only once', () => {
			// In a process of its own, because lib/yson.js replaces both here.
			const script = `require('./gun.js'); require('./sea.js');
				let calls = 0;
				const callback = () => { calls++; throw 1; };
				try { JSON.parseAsync('1', callback); } catch (error) {}
				try { JSON.stringifyAsync(1, callback); } catch (error) {}
				process.stdout.write('calls: ' + calls); process.exit();`;
			const output = execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '../..') });
			expect(output.toString()).to.contain('calls: 2');
		});
	});

	it('logs in to an account of early 2019, whose messages are lists', async () => {
		// The account of test/sea/sea.js 'legacy []', made with gun@0.9.99999.
		const source = fs.readFileSync(path.join(__dirname, '../sea/sea.js'), 'utf8');
		const encoded = source.split("it('legacy []', ")[1].match(/atob\(\s*'([^']+)'/)[1];
		const old = JSON.parse(Buffer.from(encoded, 'base64').toString('binary'));
		const soul = old._['#'];
		const gun = create({ radisk: true }); // the login saves the record again, and waits for the disk
		gun._.graph[soul] = old;
		gun._.graph['~@alice'] = Gun.state.ify({}, soul, 1, { '#': soul }, '~@alice');
		const ack = await new Promise((resolve) => gun.user().auth('alice', 'test123', resolve));
		expect(ack.err).to.not.be.ok();
		expect(gun.user().is.pub).to.be(old.pub);
	});
});
