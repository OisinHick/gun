// once(callback, {wait: 0}) on a node must not wait for the default 99 ms.
// Run with `npx mocha --exit test/bug/once-wait.js`.
const expect = require('../expect');
const Gun = require('../../gun');

describe('once() with a wait option', () => {
	const gun = Gun({ localStorage: false, radisk: false, multicast: false, axe: false });

	async function measure(options) {
		const start = Date.now();
		const node = await new Promise((resolve) => gun.get('node').once(resolve, options));
		expect(node.a).to.be(1);
		return Date.now() - start;
	}
	before(() => gun.get('node').put({ a: 1 }));

	it('waits 99 ms by default', async () => {
		expect(await measure()).to.be.above(90);
	});
	it('does not wait with 0', async () => {
		expect(await measure({ wait: 0 })).to.be.below(50);
	});
});
