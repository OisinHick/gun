// gun/lib/forget.js: does not store or pass on writes to the souls listed in opt.forget
// ({soul: anything}).
//
// Load it after gun.js and before the storage adapters, and set opt.forget when creating the instance;
// exports nothing. The value stays in memory until the page or process ends.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

	Gun.on('opt', function (root) {
		once(root);
		this.to.next(root);
	});

	// Installs the filter, once per root.
	function once(root) {
		if (root.once) {
			return;
		}
		const forget = (root.opt.forget = root.opt.forget || {});
		root.on('put', function (msg) {
			if (msg.put && Object.prototype.hasOwnProperty.call(forget, msg.put['#'])) {
				return;
			}
			this.to.next(msg);
		});
	}
})();
