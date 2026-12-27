// lib/ison.js gives the same results as JSON. All of these fail on the version before.
// Run with `npx mocha --exit test/bug/json-async.js`.
const expect = require('../expect');

describe('lib/ison.js', function () {
	this.timeout(10000);
	const before = { parse: JSON.parseAsync, stringify: JSON.stringifyAsync };
	const ison = require('../../lib/ison');
	JSON.parseAsync = before.parse; // loading it sets these, and other tests must not use it
	JSON.stringifyAsync = before.stringify;

	const promise = (fn, value, ...options) =>
		new Promise((resolve, reject) => {
			fn(value, (err, result) => (err ? reject(err) : resolve(result)), ...options);
		});
	const fails = (work) =>
		work.then(
			() => false,
			() => true
		);

	it('escapes control characters', async () => {
		const value = { 'a\u0000': 'b\u001f"\\\n' };
		expect(await promise(ison.stringifyAsync, value)).to.be(JSON.stringify(value));
	});
	it('can write two values at the same time', async () => {
		const item = { a: 1 };
		const value = { list: Array.from({ length: 3000 }, (_, i) => ({ i, item })) };
		const texts = await Promise.all([1, 2].map(() => promise(ison.stringifyAsync, value)));
		expect(texts.every((text) => text === JSON.stringify(value))).to.be(true);
	});
	it('leaves out what JSON leaves out, and uses toJSON', async () => {
		const value = { f() {}, s: Symbol('s'), j: { toJSON: () => ({ q: '"' }) }, list: [() => 1, undefined] };
		expect(await promise(ison.stringifyAsync, value)).to.be(JSON.stringify(value));
		expect(await promise(ison.stringifyAsync, { a: [1, { b: 2 }] }, null, 2)).to.be(
			JSON.stringify({ a: [1, { b: 2 }] }, null, 2)
		);
	});
	it('gives an error for a circular value', async () => {
		const object = { a: {} };
		object.a.b = object;
		const list = [];
		list.push(list);
		expect(await fails(promise(ison.stringifyAsync, object))).to.be(true);
		expect(await fails(promise(ison.stringifyAsync, list))).to.be(true);
	});
	it('gives an error for text that is not JSON', async () => {
		for (const text of ['{"a":x}', '{"a":[tru]}', '"\\q"', '1]', '-.5', '1e-', '"a', '']) {
			expect(await fails(promise(ison.parseAsync, text))).to.be(true);
		}
	});
	it('reads a "__proto__" key as an ordinary one', async () => {
		const value = await promise(ison.parseAsync, '{"__proto__":{"x":1}}');
		expect(Object.keys(value)).to.eql(['__proto__']);
		expect(value.x).to.be(undefined);
	});
});
