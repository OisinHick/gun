// Small smoke test for lib/radix.js (the in-memory radix tree). Run with mocha under Node.
// The full radix/radisk suite lives in ./rad/rad.js.
global.expect = require('./expect');

var Radix = require('../lib/radix');

describe('Radix', () => {
	it('read', () => {
		const rad = Radix();
		rad('asdf.pub', 'yum');
		rad('ablah', 'cool');
		rad('node/circle.bob', 'awesome');

		expect(rad('asdf.')).to.be.eql({ pub: { '': 'yum' } });
		expect(rad('nv/foo.bar')).to.be(undefined);
	});
});
