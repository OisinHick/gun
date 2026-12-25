// gun/lib/hub.js: watches a directory and mirrors its text files into the graph, under
// gun.get('hub').get(<alias + path>). Optional: needs the `chokidar` package.
//
// Not loaded by lib/server.js. Requiring it creates its own GUN instance.
// Exports: watch(directory, options).
const fs = require('fs');
const Gun = require('../index.js');

const gun = Gun();

let chokidar;

try {
	chokidar = require('chokidar');
	// Optional: watch() reports when chokidar is missing.
} catch (error) {}

/**
 * Watches a directory and send all its content in the database
 * @constructor
 * @param {string} directory - Which directory hub should watch.
 * @param {Object} options - https://gun.eco/docs/hub.js#options
 */
function watch(directory, options) {
	options = options || { msg: true, hubignore: false, alias: require('os').userInfo().username };

	if (options.msg == null) {
		options.msg = true;
	}
	if (options.hubignore == null) {
		options.hubignore = false;
	}
	if (options.alias == null) {
		options.alias = require('os').userInfo().username;
	}

	const keyPrefix = options.alias;

	let watcher;
	try {
		if (options.hubignore) {
			watcher = chokidar.watch(directory, {
				persistent: true
			});
		} else if (!options.hubignore) {
			watcher = chokidar.watch(directory, {
				ignored: /(^|[\/\\])\../, // ignore dotfiles
				persistent: true
			});
		}

		const log = console.log.bind(console);

		let hubignore;

		// The key of a file is keyPrefix plus the part of its path after the OS user name.
		// With `hubignore`, files named in <directory>/.hubignore are skipped.
		watcher
			.on('add', async (path) => {
				if (options.hubignore && path.includes('.hubignore')) {
					hubignore = fs.readFileSync(directory + '/.hubignore', 'utf-8');
				} else if (
					!path.includes('.hubignore') &&
					!(hubignore && hubignore.includes(path.substring(path.lastIndexOf('/') + 1)))
				) {
					if (options.msg) {
						log(`File ${path} has been added`);
					}

					if (path[path.search(/^./gm)] === '/' || '.') {
						gun
							.get('hub')
							.get(keyPrefix + path.split(require('os').userInfo().username)[1])
							.put(fs.readFileSync(path, 'utf-8'));
					} else {
						gun
							.get('hub')
							.get(keyPrefix + '/' + path.split(require('os').userInfo().username)[1])
							.put(fs.readFileSync(path, 'utf-8'));
					}
				} else if (options.msg) {
					log(`The addition of ${path} has been ignored !`);
				}
			})
			.on('change', async (path) => {
				if (options.hubignore && path.includes('.hubignore')) {
					hubignore = fs.readFileSync(directory + '/.hubignore', 'utf-8');
				} else if (
					!path.includes('.hubignore') &&
					!(hubignore && hubignore.includes(path.substring(path.lastIndexOf('/') + 1)))
				) {
					if (options.msg) {
						log(`File ${path} has been changed`);
					}
					if (path[path.search(/^./gm)] === '/' || '.') {
						gun
							.get('hub')
							.get(keyPrefix + path.split(require('os').userInfo().username)[1])
							.put(fs.readFileSync(path, 'utf-8'));
					} else {
						gun
							.get('hub')
							.get(keyPrefix + '/' + path.split(require('os').userInfo().username)[1])
							.put(fs.readFileSync(path, 'utf-8'));
					}
				} else if (options.msg) {
					log(`The changes on ${path} has been ignored.`);
				}
			})
			.on('unlink', async (path) => {
				if (options.hubignore && path.includes('.hubignore')) {
					hubignore = fs.readFileSync(directory + '/.hubignore', 'utf-8');
				} else if (
					!path.includes('.hubignore') &&
					!(hubignore && hubignore.includes(path.substring(path.lastIndexOf('/') + 1)))
				) {
					if (options.msg) {
						log(`File ${path} has been removed`);
					}
					if (path[path.search(/^./gm)] === '/' || '.') {
						gun
							.get('hub')
							.get(keyPrefix + path.split(require('os').userInfo().username)[1])
							.put(null);
					} else {
						gun
							.get('hub')
							.get(keyPrefix + '/' + path.split(require('os').userInfo().username)[1])
							.put(null);
					}
				} else if (options.msg) {
					log(`The deletion of ${path} has been ignored!`);
				}
			});
		if (options.msg) {
			watcher
				.on('addDir', (path) => log(`Directory ${path} has been added`))
				.on('unlinkDir', (path) => log(`Directory ${path} has been removed`))
				.on('error', (error) => log(`Watcher error: ${error}`))
				.on('ready', () => log('Initial scan complete. Ready for changes'));
		}
	} catch (err) {
		console.log(
			'If you want to use the hub feature, you must install `chokidar` by typing `npm i chokidar` in your terminal.'
		);
	}
}

module.exports = { watch };
