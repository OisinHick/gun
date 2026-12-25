// Browser load generator: floods a local relay with large writes. Loaded by a script tag after gun.js.
(function () {
	// SPAM(callback, opt): calls callback(index, value) in bursts, where `value` is about 1 MB of random text.
	// `opt` is the total number of calls, or { each: total, wait: ms between bursts, burst: calls per burst }.
	// Setting window.SPAM to a falsy value stops the callbacks; the interval itself is never cleared.
	window.SPAM = function (callback, opt) {
		let filler;
		let randomText;
		let limit;
		let burstSize;
		let count;
		opt = typeof opt === 'number' ? { each: opt } : opt || {};
		opt.wait = opt.wait || 1;
		setInterval(burst, opt.wait);

		const startedAt = Date.now();
		count = 0;
		const counter = 0;
		burstSize = opt.burst || 10;
		limit = opt.each || 100;
		randomText = String.random;

		function save(index) {
			if (!window.SPAM) {
				return;
			}
			if (index > limit) {
				return clearTimeout(undefined);
			}
			callback(index, index + filler + index);
		}
		function burst() {
			filler = randomText(1000000);
			for (let j = 0; j <= burstSize; j++) {
				save(++count);
			}
		}
	};
})();

const gun = Gun({ localStorage: false, peers: 'http://localhost:8765/gun' });
const testNode = gun.get('test');
const room = String.random(100);
const pub = String.random(1000);
SPAM((index, value) => {
	let ref;
	console.log(index);
	ref = testNode.set(
		{
			a: value,
			b: index,
			c: room,
			d: pub
		},
		(ack) => {
			ref.off();
		}
	);
}, 99999999999999);
