// A signed value holds only what was signed (from pull request 1442). Other peers cannot add fields, spaces
// or signature padding to it: neither to what is stored, nor to what is passed on.
// Run: npx mocha --exit test/bug/signed-junk.js
const expect = require('../expect');
const Gun = require('../../lib/server');
const SEA = Gun.SEA;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const create = () =>
	Gun({ localStorage: false, radisk: false, multicast: false, axe: false, service: false, stats: false });

// Sends one value to `gun` as another peer would, and returns the texts that it passes on.
async function receive(gun, soul, key, text, state) {
	const sent = [];
	gun._.on('out', function (msg) {
		const node = msg.put && msg.put[soul];
		if (node && node[key]) {
			sent.push(node[key]);
		}
		this.to.next(msg);
	});
	gun._.on('in', {
		'#': String.random(9),
		put: { [soul]: { _: { '#': soul, '>': { [key]: state } }, [key]: text } }
	});
	await wait(200);
	return sent;
}
const edit = (change) => (text) => {
	const value = JSON.parse(text);
	change(value);
	return JSON.stringify(value);
};
const junk = {
	'a field after': edit((value) => (value.p = 'z'.repeat(50))),
	'a field before': (text) => '{"p":"zz",' + text.slice(1),
	'a double field': (text) => '{":":"zz",' + text.slice(1),
	'a certificate without a holder': edit((value) => (value['+'] = { m: 'z' })),
	spaces: (text) => text.replace('{', '{  '),
	'spaces in the signature': edit((value) => (value['~'] = '  ' + value['~'] + '   ')),
	'padding of the signature': edit((value) => (value['~'] += '===='))
};
const certJunk = {
	'a field': edit((value) => (value.p = 'z'.repeat(50))),
	'a field in the certificate': edit((value) => (value['+'].p = 'z'.repeat(50))),
	'spaces in the signature of the certificate': edit((value) => (value['+'].s += '   '))
};

describe('Junk around signed values', function () {
	this.timeout(20000);
	let own, certified;

	before(async () => {
		const alice = await SEA.pair();
		const bob = await SEA.pair();
		const login = (gun, pair) => new Promise((resolve) => gun.user().auth(pair, resolve));
		const read = (gun, soul, key) => ({
			soul,
			key,
			text: gun._.graph[soul][key],
			state: gun._.graph[soul]._['>'][key]
		});

		const first = create();
		await login(first, alice);
		first.user().get('name').put('Alice');
		const second = create();
		await login(second, bob);
		const cert = await SEA.certify(bob.pub, { '*': 'inbox' }, alice);
		second
			.get('~' + alice.pub)
			.get('inbox')
			.put('Hello', null, { opt: { cert } });
		await wait(500);
		own = read(first, '~' + alice.pub, 'name');
		certified = read(second, '~' + alice.pub, 'inbox');
	});

	async function check(value, add) {
		const { soul, key, text, state } = value;
		expect(add(text)).not.to.be(text);
		for (const plainFirst of [true, false]) {
			const gun = create();
			if (plainFirst) {
				await receive(gun, soul, key, text, state);
				expect(gun._.graph[soul][key]).to.be(text);
			}
			const sent = await receive(gun, soul, key, add(text), state);
			// Refused, or cleaned.
			expect([undefined, text]).to.contain((gun._.graph[soul] || {})[key]);
			expect(sent.filter((one) => one !== text)).to.eql([]);
		}
	}
	it('leaves honest values as they are', async () => {
		for (const { soul, key, text, state } of [own, certified]) {
			const gun = create();
			const sent = await receive(gun, soul, key, text, state);
			expect(gun._.graph[soul][key]).to.be(text);
			expect(sent).to.eql([text]);
		}
	});
	it('accepts the field order of older relays', async () => {
		for (const { soul, key, text, state } of [own, certified]) {
			const value = JSON.parse(text);
			const sorted = JSON.stringify(
				Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
			);
			const gun = create();
			await receive(gun, soul, key, sorted, state);
			expect(gun._.graph[soul][key]).to.be(sorted);
		}
	});
	Object.keys(junk).forEach((name) => it('does not keep ' + name, () => check(own, junk[name])));
	Object.keys(certJunk).forEach((name) =>
		it('does not keep ' + name + ' (written with a certificate)', () => check(certified, certJunk[name]))
	);
});
