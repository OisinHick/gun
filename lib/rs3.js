// gun/lib/rs3.js: stores RAD files in S3 (or a compatible service) instead of on disk.
//
// Loaded by lib/server.js, active when AWS_S3_BUCKET or opt.s3 is set (opt.s3 = false turns it
// off). Needs `@aws-sdk/client-s3` (version 3 of the AWS SDK) or the older `aws-sdk` (version 2) next to gun;
// version 3 is taken when both are there. Config: opt.s3 or env AWS_S3_BUCKET, AWS_REGION, AWS_S3_PREFIX, AWS_ACCESS_KEY_ID,
// AWS_SECRET_ACCESS_KEY, fakes3. In a browser pass a ready client as opt.s3.s3 and load
// lib/rfsmix.js first.
// Exports Store(opt), also window.RS3: a RAD store with put, del, get and list (see lib/radisk.js).
(function () {
	let AWS;
	const inBrowser = typeof window !== 'undefined';
	const Gun = inBrowser ? window.Gun : require('../gun');
	const mix = inBrowser && window.RadMix ? window.RadMix : require('./rfsmix');
	let env = !inBrowser
		? (function () {
				try {
					return require('./env');
				} catch (error) {} // the options may be enough
			})()
		: null;

	const hasOwn = Object.prototype.hasOwnProperty;
	Gun.on('create', function (root) {
		this.to.next(root);
		const opt = root.opt;
		const envBucket = env && hasOwn.call(env, 'AWS_S3_BUCKET') && env.AWS_S3_BUCKET;
		if (opt.s3 === false || (!opt.s3 && !envBucket)) {
			return;
		}

		const opts = opt.s3 || (opt.s3 = {});
		if (!opts.s3 && !inBrowser) {
			env = env || {};
			opts.bucket = opts.bucket || env.AWS_S3_BUCKET;
			opts.region = opts.region || env.AWS_REGION || 'us-east-1';
			if (opts.prefix === undefined && env.AWS_S3_PREFIX !== undefined) {
				opts.prefix = env.AWS_S3_PREFIX;
			}
			opts.accessKeyId = opts.key = opts.key || opts.accessKeyId || env.AWS_ACCESS_KEY_ID;
			opts.secretAccessKey = opts.secret = opts.secret || opts.secretAccessKey || env.AWS_SECRET_ACCESS_KEY;

			// opts.fakes3 should be the domain name of the S3-compatible service
			if ((opts.fakes3 = opts.fakes3 || env.fakes3)) {
				opts.endpoint = opts.fakes3;
				opts.sslEnabled = false;
				opts.bucket = opts.bucket.replace('.', 'p');
			}

			opts.s3 = connect(opts);
		}
		if (!opts.s3) {
			return;
		}

		opt.store = Object.keys(opts.s3).length === 0 ? opt.store : Store(opt);
	});

	// A client of the AWS SDK: version 3 when it is installed, else version 2.
	function connect(opts) {
		let sdk;
		let loadError;
		try {
			sdk = require('@aws-sdk/client-s3');
		} catch (error) {
			loadError = error;
		}
		if (sdk && sdk.S3Client) {
			return wrapV3(sdk, opts);
		}
		try {
			AWS = AWS || require('aws-sdk');
		} catch (error) {
			console.log('Please `npm install @aws-sdk/client-s3` (or the older `aws-sdk`) next to gun.');
			if (loadError && loadError.code !== 'MODULE_NOT_FOUND') {
				console.log('@aws-sdk/client-s3 did not load: ' + (loadError.message || loadError));
			}
			throw new Error('AWS_SDK_NOT_INSTALLED');
		}
		opts.config = new AWS.Config(opts);
		return new AWS.S3(opts.config);
	}

	// Version 3 of the SDK works with commands and promises. This gives its client the four functions with
	// callbacks of version 2 that the store uses. `sdk` is the module `@aws-sdk/client-s3`.
	function wrapV3(sdk, opts) {
		const config = { region: (hasOwn.call(opts, 'region') && opts.region) || 'us-east-1' };
		if (
			hasOwn.call(opts, 'accessKeyId') &&
			opts.accessKeyId &&
			hasOwn.call(opts, 'secretAccessKey') &&
			opts.secretAccessKey
		) {
			config.credentials = { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey };
		}
		if (hasOwn.call(opts, 'endpoint') && opts.endpoint) {
			let endpoint = String(opts.endpoint);
			if (!/^https?:\/\//i.test(endpoint)) {
				// Version 2 took a domain name, version 3 wants a URL. Anything else with a scheme is a mistake.
				if (/^[a-z][a-z0-9+.-]*:(\/\/|[^0-9])/i.test(endpoint)) {
					throw new Error('The S3 endpoint has to be a domain name or an http(s) URL.');
				}
				endpoint = (opts.sslEnabled === false ? 'http://' : 'https://') + endpoint;
			}
			config.endpoint = endpoint;
			if (
				(hasOwn.call(opts, 'forcePathStyle') && opts.forcePathStyle) ||
				(hasOwn.call(opts, 's3ForcePathStyle') && opts.s3ForcePathStyle)
			) {
				config.forcePathStyle = true;
			}
		}
		const client = new sdk.S3Client(config);
		// The content comes as a stream. Version 2 gave a Buffer, and so does this.
		const readBody = function (body, callback) {
			if (!body || Buffer.isBuffer(body) || typeof body === 'string') {
				return callback(undefined, body || undefined);
			}
			if (typeof body.transformToByteArray === 'function') {
				body.transformToByteArray().then(
					(bytes) => callback(undefined, Buffer.from(bytes)),
					(error) => callback(error)
				);
				return;
			}
			if (typeof body.on === 'function') {
				const chunks = [];
				body.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
				body.on('end', () => callback(undefined, Buffer.concat(chunks)));
				body.on('error', (error) => callback(error));
				return;
			}
			callback(undefined, body);
		};
		// Version 3 names the kind of error in `name`, the store reads `code` as in version 2.
		const fail = function (callback) {
			return function (error) {
				if (error && error.code === undefined && typeof error.name === 'string') {
					try {
						error.code = error.name;
					} catch (e) {} // a frozen error stays as it is
				}
				callback(error || new Error('S3 request failed'));
			};
		};
		const send = function (Command, params, callback) {
			client.send(new Command(params)).then((result) => callback(undefined, result), fail(callback));
		};
		return {
			client,
			getObject(params, callback) {
				client.send(new sdk.GetObjectCommand(params)).then((result) => {
					readBody(result && result.Body, (error, data) => {
						if (error) {
							return fail(callback)(error);
						}
						callback(undefined, { Body: data });
					});
				}, fail(callback));
			},
			putObject(params, callback) {
				send(sdk.PutObjectCommand, params, callback);
			},
			deleteObject(params, callback) {
				send(sdk.DeleteObjectCommand, params, callback);
			},
			listObjectsV2(params, callback) {
				send(sdk.ListObjectsV2Command, params, callback);
			}
		};
	}
	Store.wrapV3 = wrapV3;

	// Create (or reuse, one per opt.file) the store.
	function Store(opt) {
		let store;
		opt = opt || {};
		opt.file = String(opt.file || 'radata');
		const opts = opt.s3 || (opt.s3 = {});
		const s3 = opts.s3;
		// safe: anchored leading/trailing slash trim, O(n)
		let prefix = (opts.prefix !== undefined ? String(opts.prefix) : opt.file).replace(/^\/+|\/+$/g, '');
		if (prefix) {
			prefix += '/';
		}
		// Requests under way: `g` maps a file to the callbacks waiting for its download, and `l[1]` holds
		// the callbacks waiting for the file listing.
		const pending = { g: Object.create(null), l: Object.create(null) };
		const noop = function () {};
		// Coalesces the writes to each file, see lib/rfsmix.js.
		const gate = mix.gate((file, isDelete, data, done) => {
			if (isDelete) {
				if (typeof s3.deleteObject !== 'function') {
					return done(undefined, 1);
				}
				s3.deleteObject({ Bucket: opts.bucket, Key: prefix + file }, done);
				return;
			}
			s3.putObject({ Bucket: opts.bucket, Key: prefix + file, Body: data }, (err) => {
				done(err, 's3');
			});
		});

		store = function Store() {};
		const stores = Store.stores || (Store.stores = Object.create(null));
		if (stores[opt.file]) {
			console.log('Warning: reusing same S3 store and options as 1st.');
			return stores[opt.file];
		}
		stores[opt.file] = store;

		store.put = function (file, data, callback) {
			callback = callback || noop;
			if (!mix.safe(file)) {
				return callback('Invalid file name!');
			}
			delete pending.g[file];
			delete pending.l[1];
			gate(file, false, data, callback);
		};
		store.del = function (file, callback) {
			callback = callback || noop;
			if (!mix.safe(file)) {
				return callback('Invalid file name!');
			}
			delete pending.g[file];
			delete pending.l[1];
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
			const params = { Bucket: opts.bucket, Key: prefix + (file || '') };
			s3.getObject(params, (err, ack) => {
				if (err && err.code === 'NoSuchKey') {
					err = undefined;
				}
				if (pending.g[file] === callbacks) {
					delete pending.g[file];
				}
				const data = (ack || '').Body;
				let index = 0;
				let waiting;
				while ((waiting = callbacks[index++])) {
					waiting(err, data);
				}
			});
		};
		// List all files: callback(name) for each one, then callback() at the end, or
		// callback(undefined, error). A callback stops early by returning true.
		// `params` and `callbacks` are only passed when it calls itself for the next page.
		store.list = function (callback, match, params, callbacks) {
			if (!callbacks) {
				if (pending.l[1]) {
					return pending.l[1].push({ callback, end: false });
				}
				callbacks = pending.l[1] = [{ callback, end: false }];
			}
			params = params || (prefix ? { Bucket: opts.bucket, Prefix: prefix } : { Bucket: opts.bucket });
			s3.listObjectsV2(params, (err, data) => {
				// Who asks from now on would miss this page, and needs a listing of its own.
				if (pending.l[1] === callbacks) {
					delete pending.l[1];
				}
				if (err) {
					(Gun.log || console.log)(err, err.stack);
					let index = 0;
					let waiting;
					while ((waiting = callbacks[index++])) {
						if (!waiting.end) {
							waiting.end = true;
							waiting.callback(undefined, err);
						}
					}
					return;
				}
				const hasMore = !!(
					data &&
					data.IsTruncated &&
					data.NextContinuationToken &&
					data.NextContinuationToken !== params.ContinuationToken
				);
				const contents = data && Array.isArray(data.Contents) ? data.Contents : [];
				let active = 0;
				// Give one page of names to one receiver.
				const deliver = function (receiver) {
					let key;
					if (receiver.end) {
						return;
					}
					for (let j = 0; j < contents.length; j++) {
						const item = contents[j];
						key = item && typeof item.Key === 'string' ? item.Key : '';
						if (prefix) {
							if (key.indexOf(prefix) !== 0) {
								continue;
							}
							key = key.slice(prefix.length);
						}
						// Objects in deeper folders are not RAD files of this store.
						if (key && key.indexOf('/') < 0 && receiver.callback(key)) {
							receiver.end = true;
							return;
						}
					}
					if (hasMore) {
						active++;
						return;
					}
					// The stream interface needs a final call to know that the list is complete.
					receiver.end = true;
					receiver.callback();
				};
				let index = 0;
				let waiting;
				while ((waiting = callbacks[index++])) {
					deliver(waiting);
				}
				if (!hasMore || !active) {
					return;
				}
				params.ContinuationToken = data.NextContinuationToken;
				store.list(callback, match, params, callbacks);
			});
		};
		// Keep a copy on disk as well, unless opt.rfs is false.
		if (opt.rfs !== false) {
			store = mix(opt.store && opt.store.get && opt.store.put ? opt.store : opt, store);
		}
		return (stores[opt.file] = store);
	}

	if (inBrowser) {
		window.RS3 = Store;
	} else {
		try {
			module.exports = Store;
		} catch (error) {}
	}
})();
