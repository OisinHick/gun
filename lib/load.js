// gun/lib/load.js: gun.load(callback, opt) loads a whole document once.
// Same as gun.open() (lib/open.js, loaded if needed) but stops after the first callback.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
if (!Gun.chain.open) {
	require('./open');
}

Gun.chain.load = function (callback, opt, parent) {
	opt = opt || {};
	opt.off = true;
	return this.open(callback, opt, parent);
};
