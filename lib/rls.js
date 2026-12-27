// lib/rls.js — RAD store on localStorage. Deprecated: localStorage holds about 5 MB; use lib/rindexed.js
// (IndexedDB) or lib/ropfs.js instead. Load it after gun.js and before lib/store.js. Sets
// window.RlocalStorage, and becomes opt.store of every new instance that has none.
(function () {
	console.log('DEPRECATED: lib/rls.js is deprecated; use lib/rindexed.js or lib/ropfs.js instead.');

	function Store(opt) {
		opt = opt || {};
		opt.file = String(opt.file || 'radata');
		const store = function Store() {};
		const storage = localStorage;
		store.put = function (key, data, callback) {
			try {
				storage.setItem('' + key, data);
			} catch (error) {
				callback(error); // it is full
				return;
			}
			callback(null, 1);
		};
		// callback(null, text), with null if there is no such file.
		store.get = function (key, callback) {
			callback(null, storage.getItem('' + key));
		};
		return store;
	}

	if (typeof window !== 'undefined') {
		(Store.window = window).RlocalStorage = Store;
	} else {
		try {
			module.exports = Store;
		} catch (e) {} // a <script> has no `module`
	}

	try {
		const Gun = (Store.window || '').Gun || require('../gun');
		Gun.on('create', function (root) {
			this.to.next(root);
			root.opt.store = root.opt.store || Store(root.opt);
		});
	} catch (e) {} // without GUN the store can still be used on its own
})();
