// Browser load generator: floods a local relay with large writes. Loaded by a script tag after gun.js.
(function () {
	// SPAM(callback, opt): calls callback(index, value) in bursts, where `value` is about 1 MB of random text.
	// `opt` is the total number of calls, or { each: total, wait: ms between bursts, burst: calls per burst }.
	// Setting window.SPAM to a falsy value stops it early.
	window.SPAM = function (callback, opt) {
		opt = typeof opt === 'number' ? { each: opt } : opt || {};
		const burstSize = opt.burst || 10;
		const limit = opt.each || 100;
		let count = 0;

		const timer = setInterval(() => {
			const filler = String.random(1000000);
			for (let i = 0; i < burstSize; i++) {
				if (!window.SPAM || count >= limit) {
					clearInterval(timer);
					return;
				}
				count++;
				callback(count, count + filler + count);
			}
		}, opt.wait || 1);
	};
})();

const gun = Gun({ localStorage: false, peers: 'http://localhost:8765/gun' });
const testNode = gun.get('test');
const room = String.random(100);
const pub = String.random(1000);
window.SPAM((index, value) => {
	console.log(index);
	const ref = testNode.set(
		{
			a: value,
			b: index,
			c: room,
			d: pub
		},
		() => {
			ref.off();
		}
	);
}, Infinity);
