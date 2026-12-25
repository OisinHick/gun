// Thousands of puts below one node, in progress at the same time, must not overflow the stack of the
// next read. This happened with many signed messages in one chat (stun() in gun.js).
// Run with `npx mocha --exit test/bug/put-overlap.js`.
const expect = require('../expect');
const Gun = require('../../gun');

describe('Overlapping puts', function () {
	this.timeout(20 * 1000);

	it('can be followed by a read', (done) => {
		const total = 30000;
		const held = [];
		// Holds every write, like SEA does while it signs. Must be there before gun's own listener.
		Gun.on('opt', function (root) {
			this.to.next(root);
			if (root.once || !root.opt.holdPuts) {
				return;
			}
			root.on('put', function (msg) {
				held.push(() => this.to.next(msg));
				if (held.length === total) {
					setTimeout(finishAllButLast, 100);
				}
			});
		});
		const gun = Gun({ localStorage: false, radisk: false, multicast: false, axe: false, holdPuts: true });
		const parent = gun.get('parent');
		for (let i = 0; i < total; i++) {
			parent.get('key' + i).put(i);
		}
		// One put stays in progress, so gun does not forget all of them at once.
		function finishAllButLast() {
			held.slice(0, -1).forEach((resume) => resume());
			setTimeout(() => {
				parent.get('key1').once((data) => {
					expect(data).to.be(1);
					done();
				});
				held[total - 1]();
			}, 1000);
		}
	});

	it('reports invalid data that was put', (done) => {
		Gun({ localStorage: false, radisk: false, multicast: false, axe: false })
			.get('invalid')
			.put(undefined, (ack) => {
				expect(ack.err).to.be.ok();
				done();
			});
	});
});
