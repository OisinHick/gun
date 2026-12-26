// gun/lib/load.js: gun.load(callback, opt) loads a whole document once.
// Same as gun.open() (lib/open.js, loaded if needed) but stops after the first callback.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
if (!Gun.chain.open) {
	require('./open');
}

Gun.chain.load = function (callback, opt, parent) {
	opt = opt || {};
	opt.off = true;
	if (!parent) {
		this.once((data, key) => {
			if (data === undefined && opt.any && !opt.at) {
				opt.any = null; // nothing found, so open() would wait for ever
				callback.call(this, undefined, key, opt, opt.eve);
			}
		});
	}
	return this.open(callback, opt, parent);
};
