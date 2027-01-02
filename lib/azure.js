// gun/lib/azure.js: stores RAD files in Azure Blob Storage instead of on disk.
//
// Not loaded by lib/server.js: call `require('gun/lib/azure')` after `require('gun')`, and
// `npm install @azure/storage-blob` (version 12). Active when opt.azure (or its older name
// opt.azureBlob) is set, or one of the environment variables below; opt.azure = false turns it off.
// Config, as opt.azure or environment:
//   connectionString  AZURE_STORAGE_CONNECTION_STRING, AZURE_BLOB_CONNECTION_STRING
//   accountName       AZURE_STORAGE_ACCOUNT_NAME, AZURE_BLOB_ACCOUNT_NAME
//   accountKey        AZURE_STORAGE_ACCOUNT_KEY, AZURE_BLOB_ACCOUNT_KEY
//   accountUrl        with `credential`, for other ways to sign in (such as a managed identity)
//   containerName     AZURE_STORAGE_CONTAINER_NAME, AZURE_BLOB_CONTAINER_NAME, AZURE_BLOB_CONTAINER;
//                     default: opt.file
//   prefix            AZURE_BLOB_PREFIX, AZURE_STORAGE_PREFIX; a folder inside the container, default: none
//   containerClient   a ready ContainerClient, instead of all of the above
// Exports Store(opt): a RAD store with put, del, get and list (see lib/radisk.js).
// The files are also kept on disk as a cache (lib/rfsmix.js), unless opt.rfs is false.
(function () {
	const Gun = require('../gun');
	const mix = require('./rfsmix');
	const env = process.env;
	const noop = function () {};

	const containerVariables = [
		'AZURE_STORAGE_CONTAINER_NAME',
		'AZURE_BLOB_CONTAINER_NAME',
		'AZURE_BLOB_CONTAINER',
		// Misspelled in the first version of this adapter, kept for those who use it.
		'AZURE_BLOB_CONTIAINER_NAME'
	];
	const connectionVariables = ['AZURE_STORAGE_CONNECTION_STRING', 'AZURE_BLOB_CONNECTION_STRING'];
	// First environment variable of the list that has a value.
	function fromEnv(names) {
		for (let i = 0; i < names.length; i++) {
			if (env[names[i]]) {
				return env[names[i]];
			}
		}
	}

	Gun.on('create', function (root) {
		this.to.next(root);
		const opt = root.opt;
		if (opt.azure === false || opt.azureBlob === false) {
			return;
		}
		if (!opt.azure && !opt.azureBlob && !fromEnv(containerVariables) && !fromEnv(connectionVariables)) {
			return;
		}
		const store = Store(opt);
		if (store) {
			opt.store = store;
		}
	});

	// Make the ContainerClient from the options and the environment. Returns undefined, after
	// a message, when the package or the account is missing.
	function connect(opts) {
		const connectionString = opts.connectionString || fromEnv(connectionVariables);
		const accountName =
			opts.accountName || fromEnv(['AZURE_STORAGE_ACCOUNT_NAME', 'AZURE_BLOB_ACCOUNT_NAME']);
		const accountKey = opts.accountKey || fromEnv(['AZURE_STORAGE_ACCOUNT_KEY', 'AZURE_BLOB_ACCOUNT_KEY']);
		// The name becomes part of the address that gets the signed requests. Azure allows 3 to 24 lowercase
		// letters and digits; anything else could point to another server.
		if (!connectionString && accountName && accountKey && !/^[a-z0-9]{3,24}$/.test(String(accountName))) {
			console.log('The Azure account name has to be 3 to 24 lowercase letters and digits.');
			return;
		}
		let sdk;
		try {
			sdk = require('@azure/storage-blob');
		} catch (error) {
			console.log('Please `npm install @azure/storage-blob` or add it to your package.json !');
			throw new Error('AZURE_SDK_NOT_INSTALLED');
		}
		let service;
		if (connectionString) {
			service = sdk.BlobServiceClient.fromConnectionString(connectionString);
		} else if (accountName && accountKey) {
			service = new sdk.BlobServiceClient(
				opts.accountUrl || 'https://' + accountName + '.blob.core.windows.net',
				new sdk.StorageSharedKeyCredential(accountName, accountKey)
			);
		} else if (opts.accountUrl) {
			service = new sdk.BlobServiceClient(opts.accountUrl, opts.credential);
		}
		if (!service) {
			console.log('Azure storage needs a connection string, or an account name and key.');
			return;
		}
		return service.getContainerClient(opts.containerName);
	}

	// Azure answers a missing blob or container with status 404.
	function notFound(error) {
		return !!(
			error &&
			(error.statusCode === 404 ||
				error.code === 'BlobNotFound' ||
				(error.details && error.details.errorCode === 'BlobNotFound'))
		);
	}

	// Create (or reuse, one per container and folder) the store.
	function Store(opt) {
		opt = opt || {};
		opt.file = String(opt.file || 'radata');
		let opts = opt.azure || opt.azureBlob;
		if (!opts || typeof opts !== 'object') {
			opts = {};
		}
		opt.azure = opts;
		opts.containerName = String(opts.containerName || fromEnv(containerVariables) || opt.file);
		let prefix =
			opts.prefix !== undefined ? opts.prefix : fromEnv(['AZURE_BLOB_PREFIX', 'AZURE_STORAGE_PREFIX']);
		// safe: anchored leading/trailing slash trim, O(n)
		prefix = String(prefix || '').replace(/^\/+|\/+$/g, '');
		if (prefix) {
			prefix += '/';
		}

		const stores = Store.stores || (Store.stores = Object.create(null));
		const storeKey = opts.containerName + '/' + prefix;
		if (stores[storeKey] && !opts.containerClient) {
			console.log('Warning: reusing same Azure store and options as 1st.');
			return stores[storeKey];
		}

		const container = opts.containerClient || connect(opts);
		if (!container) {
			return;
		}

		// The container is made at the first request. A failure is tried again at the next one.
		let ready;
		function ensureContainer() {
			if (ready) {
				return ready;
			}
			if (opts.create === false || typeof container.createIfNotExists !== 'function') {
				return (ready = Promise.resolve());
			}
			ready = Promise.resolve()
				.then(() => container.createIfNotExists())
				.then(noop);
			ready.catch(() => {
				ready = undefined;
			});
			return ready;
		}
		function blob(file) {
			return container.getBlockBlobClient(prefix + file);
		}

		// Requests under way: `g` maps a file to the callbacks waiting for its download.
		const pending = { g: Object.create(null) };
		// Coalesces the writes to each file, see lib/rfsmix.js.
		const gate = mix.gate((file, isDelete, data, done) => {
			ensureContainer()
				.then(() => {
					const client = blob(file);
					if (isDelete) {
						return typeof client.deleteIfExists === 'function' ? client.deleteIfExists() : client.delete();
					}
					const text = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
					return client.uploadData(Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8'));
				})
				.then(
					() => done(undefined, isDelete ? 1 : 'azure'),
					(error) => {
						// Deleting what is not there has the result that was asked for.
						if (isDelete && notFound(error)) {
							return done(undefined, 1);
						}
						done(error);
					}
				);
		});

		let store = function Store() {};
		store.containerClient = container;
		store.put = function (file, data, callback) {
			callback = callback || noop;
			if (!mix.safe(file)) {
				return callback('Invalid file name!');
			}
			delete pending.g[file];
			gate(file, false, data === undefined || data === null ? '' : data, callback);
		};
		store.del = function (file, callback) {
			callback = callback || noop;
			if (!mix.safe(file)) {
				return callback('Invalid file name!');
			}
			delete pending.g[file];
			gate(file, true, undefined, callback);
		};
		store.get = function (file, callback) {
			callback = callback || noop;
			if (!mix.safe(file)) {
				return callback('Invalid file name!');
			}
			// A write that is still under way answers the read.
			let shared = gate.hit(file);
			if (shared !== undefined) {
				callback(undefined, gate.del === shared ? undefined : shared);
				return;
			}
			shared = pending.g[file];
			if (shared) {
				shared.push(callback);
				return;
			}
			const callbacks = (pending.g[file] = [callback]);
			const answer = function (error, data) {
				if (pending.g[file] === callbacks) {
					delete pending.g[file];
				}
				for (let i = 0; i < callbacks.length; i++) {
					callbacks[i](error, data);
				}
			};
			ensureContainer()
				.then(() => blob(file).downloadToBuffer())
				.then(
					(buffer) => answer(undefined, buffer.toString('utf8')),
					(error) => (notFound(error) ? answer() : answer(error))
				);
		};
		// List all files: callback(name) for each one, then callback() at the end, or
		// callback(undefined, error). A callback stops early by returning true.
		store.list = function (callback) {
			if (typeof callback !== 'function') {
				return;
			}
			ensureContainer()
				.then(async () => {
					for await (const item of container.listBlobsFlat(prefix ? { prefix } : {})) {
						let name = item && typeof item.name === 'string' ? item.name : '';
						if (prefix) {
							if (name.indexOf(prefix) !== 0) {
								continue;
							}
							name = name.slice(prefix.length);
						}
						// Blobs in deeper folders are not RAD files of this store.
						if (name && name.indexOf('/') < 0 && callback(name)) {
							return true;
						}
					}
				})
				.then(
					(stopped) => {
						if (!stopped) {
							callback();
						}
					},
					(error) => {
						(Gun.log || console.log)(error);
						callback(undefined, error);
					}
				);
		};
		// Keep a copy on disk as well, unless opt.rfs is false.
		if (opt.rfs !== false) {
			store = mix(opt.store && opt.store.get && opt.store.put ? opt.store : opt, store);
		}
		return (stores[storeKey] = store);
	}

	module.exports = Store;
})();
