// gun/lib/aws.js: small S3 client wrapper around `aws-sdk`, from before lib/rs3.js.
//
// Not loaded by lib/server.js, and `aws-sdk` (version 2) has to be installed separately (`npm install aws-sdk`); new code
// should use lib/rs3.js. Exports S3Client(opt), with PUT, GET, del, dbs and keys. Options default to
// the AWS_* environment variables. `fakes3` points it at another S3-compatible server.
// Callbacks receive (error, response), except GET, see there.
module.exports = (function (Gun) {
	function S3Client(opt) {
		if (!(this instanceof S3Client)) {
			return new S3Client(opt);
		}
		const self = this;
		opt = opt || {};
		opt.bucket = opt.bucket || opt.Bucket || process.env.AWS_S3_BUCKET;
		opt.region = opt.region || process.env.AWS_REGION || 'us-east-1';
		opt.accessKeyId = opt.key = opt.key || opt.accessKeyId || process.env.AWS_ACCESS_KEY_ID;
		opt.secretAccessKey = opt.secret = opt.secret || opt.secretAccessKey || process.env.AWS_SECRET_ACCESS_KEY;
		if (!opt.accessKeyId || !opt.secretAccessKey) {
			return 0;
		}
		self.config = opt;
		self.AWS = require('aws-sdk');
		self.on = Gun.on;
		if ((self.config.fakes3 = self.config.fakes3 || opt.fakes3 || process.env.fakes3)) {
			self.AWS.config.endpoint = self.config.endpoint =
				opt.fakes3 || self.config.fakes3 || process.env.fakes3;
			self.AWS.config.sslEnabled = self.config.sslEnabled = false;
			self.AWS.config.bucket = self.config.bucket = self.config.bucket.replace('.', 'p');
		}
		self.AWS.config.update(self.config);
		self.S3 = function () {
			const client = new this.AWS.S3();
			if (this.config.fakes3) {
				client.endpoint = client.config.endpoint;
			}
			return client;
		};
		return self;
	}
	// Name under which requests for the same object are shared.
	S3Client.id = function (params) {
		return params.Bucket + '/' + params.Key;
	};
	S3Client.chain = S3Client.prototype;
	// Store a value. Objects and lists are stored as JSON.
	S3Client.chain.PUT = function (key, value, callback, params) {
		if (!key) {
			return;
		}
		params = params || {};
		params.Bucket = params.Bucket || this.config.bucket;
		params.Key = params.Key || key;
		params.Body = typeof value === 'string' ? value : JSON.stringify(value);
		if (value && typeof value === 'object') {
			params.ContentType = 'application/json';
		}
		this.S3().putObject(params, (error, response) => {
			if (!callback) {
				return;
			}
			callback(error, response);
		});
		return this;
	};
	// Read an object; calls callback(error, data, text, metadata, response), with `data` parsed when
	// the object is JSON. Requests for the same key made meanwhile share one download.
	S3Client.chain.GET = function (key, callback) {
		if (!key) {
			return;
		}
		const self = this;
		const params = {
			Bucket: self.config.bucket,
			Key: key
		};
		const requestId = S3Client.id(params);
		self.on(requestId, function (arg) {
			const error = arg[0];
			const data = arg[1];
			const text = arg[2];
			const metadata = arg[3];
			const response = arg[4];
			// Several callers can wait for the same download: tell the next one too.
			this.to.next(arg);
			this.off();
			delete self.batch[requestId];
			if (typeof callback !== 'function') {
				return;
			}
			try {
				callback(error, data, text, metadata, response);
			} catch (callbackError) {
				console.log(callbackError);
			}
		});
		self.batch = self.batch || {};
		if (self.batch[requestId]) {
			return self;
		}
		self.batch[requestId] = (self.batch[requestId] || 0) + 1;
		self.S3().getObject(params, function (error, response) {
			let data;
			let text;
			response = response || (this && this.httpResponse);
			if (error || !response) {
				return self.on(requestId, [error]);
			}
			response.Text = response.text = text = (response.Body || response.body || '').toString('utf8');
			response.Type = response.type = response.ContentType || (response.headers || {})['content-type'];
			if (response.type && response.type === 'application/json') {
				try {
					data = JSON.parse(text);
				} catch (parseError) {
					return self.on(requestId, [parseError, undefined, text, response.Metadata, response]);
				}
			}
			const metadata = response.Metadata;
			// Warning: `response` is the raw response, using it may result in SAX errors.
			self.on(requestId, [error, data, text, metadata, response]);
		});
		return self;
	};
	S3Client.chain.del = function (key, callback) {
		if (!key) {
			return;
		}
		const params = {
			Bucket: this.config.bucket,
			Key: key
		};
		this.S3().deleteObject(params, (error, response) => {
			if (!callback) {
				return;
			}
			callback(error, response);
		});
		return this;
	};
	// List the buckets.
	S3Client.chain.dbs = function (options, callback) {
		callback = callback || options;
		const params = {};
		this.S3().listBuckets(params, (error, response) => {
			if (typeof callback !== 'function') {
				return;
			}
			callback(error, response);
		});
		return this;
	};
	// List objects: `from` is the prefix and `upto` the delimiter, both optional.
	S3Client.chain.keys = function (from, upto, callback) {
		callback = callback || upto || from;
		const params = {
			Bucket: this.config.bucket
		};
		if (typeof from === 'string') {
			params.Prefix = from;
		}
		if (typeof upto === 'string') {
			params.Delimiter = upto;
		}
		this.S3().listObjects(params, (error, response) => {
			if (typeof callback !== 'function') {
				return;
			}
			callback(error, response);
		});
		return this;
	};
	return S3Client;
})(require('../gun'));
/*
Knox S3 config:
knox.createClient({ key: '', secret: '', bucket: '', endpoint: 'us-standard', port: 0,
	secure: true, token: '', style: '', agent: '' });

aws-sdk config for S3:
{ "accessKeyId": "akid", "secretAccessKey": "secret", "region": "us-west-2" }
AWS.config.loadFromPath('./config.json');
Environment: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, s3Bucket, AWS_REGION, sslEnabled
*/
