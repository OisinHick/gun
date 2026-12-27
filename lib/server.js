// gun/lib/server.js: Node entry point. `require('gun')` (index.js) loads this file, which
// builds the full server-side GUN bundle and exports it.
//
// The plugins below attach themselves to GUN when they are required, so the require
// order is the order in which their 'opt' / 'create' handlers run.
// Exports: GUN (with GUN.serve, the HTTP file server).
(function () {
	require('./env');
	require('./yson');
	const GUN = require('../gun');
	GUN.serve = require('./serve');
	// Server-side defaults, applied only when the caller did not set them.
	GUN.on('opt', function (root) {
		if (root.opt.super === undefined) {
			root.opt.super = true;
		}
		// Skips the checks on data read from our own disk (see SEA.check in sea.js).
		if (root.opt.faith === undefined) {
			root.opt.faith = true;
		}
		root.opt.log = root.opt.log || GUN.log;
		this.to.next(root);
	});
	require('./store');
	require('./rfs');
	require('./rs3');
	require('./wire');
	require('./resync');
	require('./fence');
	require('./service');

	// SEA (security) and AXE (routing) are optional, but nobody should miss them without knowing.
	try {
		require('../sea');
	} catch (error) {
		console.log('SEA is not loaded, so signatures are not checked:', error);
	}
	try {
		require('../axe');
	} catch (error) {
		console.log('AXE is not loaded:', error);
	}
	require('./multicast');
	require('./stats');
	module.exports = GUN;
})();
