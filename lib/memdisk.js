// gun/lib/memdisk.js: keeps the graph in memory and writes all of it to one JSON file.
//
// Take caution running this in production: it ONLY saves to disk what is in memory.
// Not loaded by lib/server.js. Works like lib/file.js, with the same options, but is always active and
// acknowledges with `ok: 0`, because it should not be relied upon as permanent storage.
// Exports nothing.
const Gun = require('../gun');
const attach = require('./file');

Gun.on('opt', function (root) {
	this.to.next(root);
	// With localStorage: true, lib/file.js looks after the file already.
	if (root.once || root.opt.localStorage === true) {
		return;
	}
	attach(root, { ok: 0, indent: 2 });
});
