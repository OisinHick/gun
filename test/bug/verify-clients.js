// lib/verify.js: who may open a WebSocket. Run with `npx mocha --exit test/bug/verify-clients.js`.
const expect = require('../expect');
const Gun = require('../..');
require('../../lib/verify');

// The answer of opt.verify to one client: true, or the HTTP status that it is refused with.
function ask(verify, origin = 'http://good', url = '/gun') {
	const context = Gun({
		localStorage: false,
		radisk: false,
		multicast: false,
		service: false,
		stats: false,
		axe: false,
		verify
	})._;
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve('no answer'), 500);
		context.opt.ws.verifyClient({ origin, req: { url } }, (isValid, status) => {
			clearTimeout(timer);
			resolve(isValid || status);
		});
	});
}

describe('lib/verify.js', () => {
	const error = console.error;
	before(() => (console.error = () => {}));
	after(() => (console.error = error));

	it('compares every origin with the whole pattern', async () => {
		const allowOrigins = /^http:\/\/good$/g;
		expect(await ask({ allowOrigins })).to.be(true);
		expect(await ask({ allowOrigins })).to.be(true);
		expect(await ask({ allowOrigins }, 'http://bad')).to.be(403);
	});
	it('does not take a promise for a yes', async () => {
		expect(await ask({ allowOrigins: async () => false })).to.be(403);
		expect(await ask({ allowOrigins: (origin) => origin === 'http://good' })).to.be(true);
		expect(await ask({ auth: async () => false }, '', '/gun?authorization=a')).to.be(403);
	});
	it('waits for a check that returns a promise', async () => {
		expect(await ask({ check: async () => true })).to.be(true);
		expect(await ask({ check: async () => false })).to.be(400);
		expect(await ask({ check: () => Promise.reject(new Error('down')) })).to.be(500);
		expect(await ask({ check: (info, yes) => void setTimeout(yes, 20) })).to.be(true);
	});
});
