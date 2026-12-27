// gun/lib/load.js: gun.load(callback, options) loads a whole document once.
// Same as gun.open() (lib/open.js, loaded if needed) but stops after the first callback, and calls
// back with undefined if there is nothing. After map() it loads every item once.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
if (!Gun.chain.open) {
	require('./open');
}

Gun.chain.load = function (callback, options) {
	const isMap = !this._.soul && !this._.has;
	const event = {}; // open() adds off()
	let isAnswered = false;
	this.open(
		function (...args) {
			isAnswered = true;
			callback.apply(this, args);
		},
		Object.assign({}, options, { off: true }, isMap ? undefined : { eve: event })
	);
	if (!isMap) {
		this.once((data, key) => {
			if (data === undefined && !isAnswered) {
				event.off(); // open() would wait for ever
				callback.call(this, undefined, key, options || {}, event);
			}
		});
	}
	return this;
};
