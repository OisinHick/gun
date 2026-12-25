// gun/lib/fsrm.js: delete a folder and everything in it (like `rm -r`). Used by the tests and
// lib/unbuild.js.
//
// Exports (path, full): `path` is relative to the gun folder. `full`, when given, is used as is
// instead. Does nothing when the folder does not exist.
const fs = require('fs');
const nodePath = require('path');

const dir = __dirname + '/../';

module.exports = function removeDir(path, full) {
	path = full || nodePath.join(dir, path);
	if (!fs.existsSync(path)) {
		return;
	}
	fs.readdirSync(path).forEach((entry, index) => {
		const entryPath = path + '/' + entry;
		if (fs.lstatSync(entryPath).isDirectory()) {
			removeDir(null, entryPath);
		} else {
			fs.unlinkSync(entryPath);
		}
	});
	fs.rmdirSync(path);
};
