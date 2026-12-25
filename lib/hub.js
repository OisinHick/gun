// gun/lib/hub.js: watches a directory and mirrors its text files into the graph, under
// gun.get('hub').get(<key>). Optional: needs the `chokidar` package.
//
// Not loaded by lib/server.js. Requiring it creates its own GUN instance.
// Exports: watch(directory, options).
const fs = require('fs');
const os = require('os');
const path = require('path');
const Gun = require('../index.js');
const ignore = require('./ignore');

const gun = Gun();

let chokidar;
try {
	chokidar = require('chokidar');
} catch (error) {} // watch() reports that it is missing

// Send the content of all files below `directory` to the database, and keep it up to date.
// The key of a file is options.alias plus the part of its absolute path after the OS user name, or
// plus the whole path when the user name is not in it. A deleted file becomes null.
//
// Options (https://gun.eco/docs/hub.js#options):
//   msg        print what happens (default true)
//   hubignore  skip what <directory>/.hubignore lists, in the format of .gitignore (see lib/ignore.js).
//              Without it, dotfiles are skipped (default false)
//   alias      start of each key (default: the OS user name)
function watch(directory, options) {
	if (!chokidar) {
		console.log(
			'If you want to use the hub feature, you must install `chokidar` by typing `npm i chokidar` in your terminal.'
		);
		return;
	}
	const { username } = os.userInfo();
	options = options || {};
	const alias = options.alias == null ? username : options.alias;
	const log = options.msg == null || options.msg ? console.log : () => {};
	const base = path.resolve(directory);
	const root = { base, pre: base.endsWith(path.sep) ? base : base + path.sep };
	const ignoreFile = path.join(base, '.hubignore');

	const watchOptions = { persistent: true };
	if (!options.hubignore) {
		watchOptions.ignored = /(^|[/\\])\../; // dotfiles
	}

	chokidar
		.watch(directory, watchOptions)
		.on('add', (file) => update(file, 'added'))
		.on('change', (file) => update(file, 'changed'))
		.on('unlink', (file) => update(file, 'removed'))
		.on('addDir', (dir) => log(`Directory ${dir} has been added`))
		.on('unlinkDir', (dir) => log(`Directory ${dir} has been removed`))
		.on('error', (error) => log(`Watcher error: ${error}`))
		.on('ready', () => log('Initial scan complete. Ready for changes'));

	function update(file, action) {
		const absolute = path.resolve(file);
		if (absolute === ignoreFile) {
			return;
		}
		// The rules are cached until .hubignore changes.
		if (options.hubignore && ignore.file(ignoreFile).has(root, absolute)) {
			log(`File ${file} has been ${action}, but is ignored`);
			return;
		}
		let content = null;
		if (action !== 'removed') {
			try {
				content = fs.readFileSync(absolute, 'utf-8');
			} catch (error) {
				// It may be gone again already.
				log(`File ${file} cannot be read: ${error.message}`);
				return;
			}
		}
		log(`File ${file} has been ${action}`);
		gun.get('hub').get(keyOf(absolute)).put(content);
	}

	function keyOf(absolute) {
		const at = absolute.indexOf(username);
		return alias + (at < 0 ? absolute : absolute.slice(at + username.length));
	}
}

module.exports = { watch };
