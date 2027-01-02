;(function(){

// The firewall: checks every changed property before it enters the graph.
// Souls with special rules:
//   '~@'            list of all aliases; each key must link to '~@key'
//   '~@alias'       accounts using an alias; each key must link to itself
//   '~pub', '~pub/…' user graph; values must be signed by pub or come with its certificate
//   'a#…'           content addressed; the key must be the hash of the value
// Everything else is open, unless opt.secure is set.
const SEA = require('./sea');
const shim = require('./shim');
const settings = require('./settings');
const hasOwn = shim.has;
const get = shim.get;
const Gun = (SEA.window || '').GUN || require('../gun');

// Like String.match(target, pattern), except that a {'*': prefix} pattern only matches at
// path boundaries: 'inbox' matches 'inbox' and 'inbox/a', but not 'inbox2'.
function matchPath(target, pattern) {
	if (typeof target !== 'string') {
		return false;
	}
	if (pattern && typeof pattern === 'object') {
		const prefix = pattern['*'];
		if (typeof prefix === 'string' && hasOwn.call(pattern, '*') && !hasOwn.call(pattern, '=')) {
			if (!prefix.length) {
				return String.match(target, pattern);
			}
			if (target.slice(0, prefix.length) !== prefix) {
				return false;
			}
			if (
				prefix[prefix.length - 1] !== '/' &&
				target.length !== prefix.length &&
				target[prefix.length] !== '/'
			) {
				return false;
			}
			// String.match() checks '>' and '<', if there are any.
			return String.match(target, pattern);
		}
	}
	return String.match(target, pattern);
}

// put() does its work later: it first looks up souls, and then every property passes check()
// in a turn of its own. A user who leaves meanwhile (user.leave() right after a put) would have
// that write refused as unsigned. So put() notes who is logged in when it is called, under the
// graph that it sends: writers maps that graph to the key pair. The pair is never sent.
const writers = new WeakMap();
const chainPut = Gun.chain.put;
Gun.chain.put = function (data, callback, job) {
	const pair = get(get(get(this._.root, 'user'), '_'), 'sea');
	if (pair && !(job && job.run)) {
		job = Object.assign({}, job);
		job.graph = job.graph || Object.create(null);
		writers.set(job.graph, pair);
	}
	return chainPut.call(this, data, callback, job);
};

// Runs when a gun instance is created and whenever its options change.
Gun.on('opt', function (context) {
	if (!context.sea) {
		// Only once per instance.
		context.sea = { own: Object.create(null) };
		check.savesNothing = true; // for gun.put(): it does not acknowledge writes
		context.on('put', check, context); // only runs on accepted changes (HAM diffs), not on all traffic
	}
	this.to.next(context); // pass on to the next listener
});

// Checks one property (soul, key, value, state) of a change. To accept it, pass the message
// on with eve.to.next(msg); to refuse it, call reject(reason).
// Accepted signed values reach the graph as their plain value in put['='], while put[':']
// keeps the signature for storage and other peers.
// Several public keys can link to the same node, so a link alone is no proof of ownership.
function check(msg) {
	const eve = this;
	const context = eve.as;
	const put = msg.put;
	const soul = put['#'];
	const key = put['.'];
	const value = put[':'];
	const state = put['>'];
	const msgId = msg['#'];
	let candidate;
	if (!soul || !key) {
		return;
	}
	if (
		msg._ &&
		msg._.faith &&
		context.opt &&
		context.opt.faith &&
		typeof msg._ === 'function' &&
		hasOwn.call(msg._, 'faith') &&
		hasOwn.call(context.opt, 'faith')
	) {
		// Trusted source, e.g. our own storage: unpack without checking the signature.
		SEA.opt.pack(put, (raw) => {
			SEA.verify(raw, false, (data) => {
				put['='] = SEA.opt.unpack(data, key, put, true);
				if (put['='] === undefined && state < SEA.opt.shuffle_attack) {
					// Stored by a version from before 2019, as 'SEA{"m": value, "s": signature}'.
					put['='] = oldMessage(value);
				}
				eve.to.next(msg);
			});
		});
		return;
	}
	// Answers the message with an error. This relies on how gun's internal acks work, and may
	// refer to one part of a batch instead of the original message.
	const reject = function (reason) {
		context.on('in', { '@': msgId, err: (msg.err = reason) });
	};
	if ((msg._ || '').DBG) {
		(msg._ || '').DBG.c = Date.now();
	}
	if (soul.indexOf('<?') >= 0) {
		// "Forget": in a soul like 'a~pub.key/b<?9' data older than 9 seconds is not synced.
		candidate = parseFloat(soul.split('<?')[1] || '');
		if (candidate > 0 && isFinite(candidate) && state < Gun.state() - candidate * 1000) {
			// WARNING: depends on a gun internal (the `stun` counter of pending changes).
			candidate = msg._;
			if (candidate && candidate.stun) {
				candidate.stun--;
			}
			return;
		}
	}

	if (soul === '~@') {
		check.alias(eve, msg, value, key, soul, context, reject);
		return;
	}
	if (soul.slice(0, 2) === '~@') {
		check.pubs(eve, msg, value, key, soul, context, reject);
		return;
	}
	if (soul.indexOf('#') >= 0) {
		check.hash(eve, msg, value, key, soul, context, reject);
		return;
	}
	// A constant of its own, not `candidate`: the minifier of webpack 5.114 writes the
	// assignment and the test as `candidate = pub(soul) ? … : …`, which passes on the old value.
	const pub = SEA.opt.pub(soul);
	if (pub) {
		check.pub(eve, msg, value, key, soul, context, reject, context.user || '', pub);
		return;
	}
	check.any(eve, msg, value, key, soul, context, reject, context.user || '');
}
// Content addressing: the last '#' part of the key must be the SHA-256 of the value, in
// base64 or hex (hex support by @i001962).
check.hash = function (eve, msg, value, key, soul, context, reject) {
	const target = key.split('#').slice(-1)[0];
	// Passes the message on if `data` has the hash in the key.
	const checkHash = function (data) {
		if (typeof data !== 'string') {
			return reject('Data hash only works on strings!');
		}
		SEA.work(
			data,
			null,
			(hash) => {
				if (
					hash &&
					(hash === target ||
						(/^[0-9a-fA-F]{64}$/.test(target) &&
							hash === shim.Buffer.from(target, 'hex').toString('base64')))
				) {
					return eve.to.next(msg);
				}
				reject('Data hash not same as hash!');
			},
			{ name: 'SHA-256', encode: 'base64' }
		);
	};
	const pub = SEA.opt.pub(soul);
	if (!pub) {
		return checkHash(value);
	}
	// In a user graph, other peers send the value with its signature around it. So the signature or
	// certificate is checked first, as for any other key, and then the hash of the value that was signed.
	const afterSignature = { as: eve.as, to: { next: (msg) => checkHash(msg.put['=']) } };
	check.pub(afterSignature, msg, value, key, soul, context, reject, context.user || '', pub);
};
check.alias = function (eve, msg, value, key, soul, context, reject) {
	// Example: {_: {'#': '~@'}, alice: {'#': '~@alice'}}
	if (!value) {
		return reject('Data must exist!');
	}
	if ('~@' + key === linkOf(value)) {
		return eve.to.next(msg);
	}
	reject('Alias not same!');
};
check.pubs = function (eve, msg, value, key, soul, context, reject) {
	// Example: {_: {'#': '~@alice'}, '~asdf': {'#': '~asdf'}}
	if (!value) {
		return reject('Alias must exist!');
	}
	const link = linkOf(value);
	const pub = link && SEA.opt.pub(link);
	// The link must be equal to its own key and be a valid user soul, so that nobody can
	// tamper with the list of public keys.
	if (link && key === link && pub && link === '~' + pub) {
		return eve.to.next(msg);
	}
	reject('Alias not same!');
};
// User graph of `pub`. Three cases:
//   1. we are logged in and writing locally: sign the value (and attach opt.cert when it is
//      someone else's graph);
//   2. the value has '*' (the writer's pub) and '+' (a certificate by `pub`): check both;
//   3. otherwise it must be signed by `pub` itself.
check.pub = async function (eve, msg, value, key, soul, context, reject, user, pub) {
	let unpacked;
	const raw = (await settings.parse(value)) || {};
	// Checks that `certificate` was issued by `pub` and lets `certificant` write this key.
	// Calls callback(certificate data) if so, otherwise reject().
	const verify = (certificate, certificant, plainVal, callback) => {
		const certMessage = get(certificate, 'm');
		const certSignature = get(certificate, 's');
		if (
			certMessage !== undefined &&
			typeof certSignature === 'string' &&
			certSignature &&
			certificant &&
			typeof certificant === 'string' &&
			pub &&
			(soul === '~' + pub || soul.slice(0, pub.length + 2) === '~' + pub + '/')
		) {
			return SEA.verify({ m: certMessage, s: certSignature }, pub, (data) => {
				let timer;
				let settled;
				let graph;
				let writeBlockSoul;
				let writeBlock;
				// No data: the graph's owner did not issue this certificate.
				if (!data || typeof data !== 'object') {
					return reject('Certificate verification fail.');
				}
				const rawExpiry = get(data, 'e');
				if (rawExpiry !== undefined) {
					const expiry = parseFloat(rawExpiry);
					if (!isFinite(expiry) || msg.put['>'] > expiry || Gun.state() > expiry) {
						return reject('Certificate expired.');
					}
				}
				const certified = get(data, 'c');
				const rawWritePolicy = get(data, 'w');
				const isCertified =
					typeof certified === 'string'
						? certified === '*' || certified === certificant
						: Array.isArray(certified) &&
							(certified.indexOf('*') > -1 || certified.indexOf(certificant) > -1);
				// data.c: who is certified. data.w: what they may write. Read permission (data.r)
				// is not enforced yet.
				if (rawWritePolicy && isCertified) {
					// The path below the user's own soul, without and with the key.
					const path = soul.length > pub.length + 2 ? soul.slice(pub.length + 2) : '';
					const fullPath = path ? path + '/' + key : key;
					const writePolicies = Array.isArray(rawWritePolicy)
						? rawWritePolicy
						: typeof rawWritePolicy === 'object' || typeof rawWritePolicy === 'string'
							? [rawWritePolicy]
							: [];
					// A link to the child node 'soul/key', as made by gun when a path is created.
					const isChildLink = linkOf(plainVal) === soul + '/' + key;
					for (const lex of writePolicies) {
						const soulPattern = get(lex, '#');
						const keyPattern = get(lex, '.');
						let matched;
						let enteredSubtree;
						if (soulPattern !== undefined && keyPattern !== undefined) {
							matched = matchPath(path, soulPattern) && matchPath(key, keyPattern);
							enteredSubtree = true;
						} else if (soulPattern !== undefined) {
							matched = matchPath(path, soulPattern);
							enteredSubtree = true;
						} else if (keyPattern !== undefined) {
							matched = matchPath(key, keyPattern);
							enteredSubtree = true;
						} else {
							matched = matchPath(fullPath, lex);
							enteredSubtree = Boolean(path && matchPath(path, lex));
						}
						if (matched) {
							// '+' containing '*': the path or key must contain the certificant's pub.
							const mustContain = get(lex, '+');
							if (mustContain !== undefined) {
								if (typeof mustContain !== 'string' && !Array.isArray(mustContain)) {
									return reject('Certificate invalid.');
								}
								if (
									mustContain.indexOf('*') > -1 &&
									path.indexOf(certificant) === -1 &&
									key.indexOf(certificant) === -1 &&
									!(isChildLink && !enteredSubtree)
								) {
									return reject(`Path "${path}" or key "${key}" must contain string "${certificant}".`);
								}
							}
							if (!isCertShape(data, lex)) {
								return reject('Certificate invalid.');
							}
							// The path is allowed; now check the write block list, if there is one.
							// Deprecated: refuses when the list cannot be loaded, and allows at most
							// 64 lookups at a time.
							writeBlock = get(data, 'wb');
							writeBlockSoul = get(writeBlock, '#');
							if (writeBlock && (typeof writeBlock === 'string' || typeof writeBlockSoul === 'string')) {
								if (SEA.opt.wb === false) {
									return reject('Write blocklist (wb) deprecated.');
								}
								graph = eve.as.root.graph;
								const blockStatus = checkWbInGraph(graph, pub, writeBlock, writeBlockSoul, certificant);
								if (blockStatus === -1) {
									return reject(`Certificant ${certificant} blocked.`);
								}
								if (blockStatus === 1) {
									return callback(data);
								}
								if (pendingBlockLookups >= 64) {
									return reject('Write blocklist (wb) busy or deprecated.');
								}
								pendingBlockLookups++;
								const rootChain = eve.as.root.$.back(-1);
								const blockTarget = typeof writeBlock === 'string' ? writeBlock : writeBlockSoul;
								const writeBlockChain =
									typeof writeBlock === 'string' && writeBlock.slice(0, 1) !== '~'
										? rootChain.get('~' + pub).get(blockTarget)
										: rootChain.get(blockTarget);
								// Load the list from the network; whichever of the timeout and once() comes
								// first decides.
								settled = false;
								timer = setTimeout(() => {
									if (settled) {
										return;
									}
									settled = true;
									pendingBlockLookups--;
									const status = checkWbInGraph(graph, pub, writeBlock, writeBlockSoul, certificant);
									if (status === -1) {
										return reject(`Certificant ${certificant} blocked.`);
									}
									if (status === 1) {
										return callback(data);
									}
									reject('Write blocklist (wb) unavailable or deprecated.');
								}, 99);
								if (timer && timer.unref) {
									timer.unref();
								}
								return writeBlockChain.once(
									(node) => {
										if (settled) {
											return;
										}
										settled = true;
										clearTimeout(timer);
										pendingBlockLookups--;
										const status = checkWbInGraph(graph, pub, writeBlock, writeBlockSoul, certificant);
										if (status === -1) {
											return reject(`Certificant ${certificant} blocked.`);
										}
										if (status === 1) {
											return callback(data);
										}
										if (!node || typeof node !== 'object' || !get(get(node, '_'), '#')) {
											return reject('Write blocklist (wb) unavailable or deprecated.');
										}
										const entry = unpackGraphVal(get(node, certificant));
										if (entry === 1 || entry === true) {
											return reject(`Certificant ${certificant} blocked.`);
										}
										return callback(data);
									},
									{ wait: 40 }
								);
							}
							return callback(data);
						}
					}
				}
				return reject('Certificate verification fail.');
			});
		}
		return reject('Certificate invalid.');
	};

	if (key === 'pub' && '~' + pub === soul) {
		// The one unsigned property: it must be the key from the soul.
		if (value === pub) {
			return eve.to.next(msg);
		}
		return reject('Account not same!');
	}

	const rawStar = get(raw, '*');
	const rawPlus = get(raw, '+');
	const meta = msg._ || 0;
	// A write is signed by the user who made it, also when they have left since (see writers).
	const writer = writers.get(get(meta.msg && hasOwn.call(meta, 'msg') && meta.msg, 'put'));
	const myPair = writer || get(get(user, '_'), 'sea');
	const myPub = writer ? get(writer, 'pub') : get(get(user, 'is'), 'pub');
	const putOptions = get(meta.msg && hasOwn.call(meta, 'msg') && meta.msg, 'opt');
	const certOption = get(putOptions, 'cert');
	if (
		!(meta.via && hasOwn.call(meta, 'via')) &&
		myPub &&
		myPair &&
		!rawStar &&
		!rawPlus &&
		(pub === myPub || (pub !== myPub && certOption))
	) {
		SEA.opt.pack(msg.put, (packed) => {
			SEA.sign(
				packed,
				myPair,
				async (data) => {
					if (data === undefined) {
						return reject(SEA.err || 'Signature fail.');
					}
					msg.put[':'] = { ':': (unpacked = SEA.opt.unpack(data.m, key, msg.put, true)), '~': data.s };
					msg.put['='] = unpacked;
					const envelope = envelopeOf(data);
					if (envelope) {
						msg.put[':'].w = envelope;
					}

					// Our own graph. Remember which nodes we link to (`unpacked` now holds the link).
					if (pub === myPub) {
						unpacked = linkOf(value);
						if (unpacked) {
							(context.sea.own[unpacked] = context.sea.own[unpacked] || Object.create(null))[myPub] = 1;
						}
						JSON.stringifyAsync(msg.put[':'], (err, text) => {
							if (err) {
								return reject(err || 'Stringify error.');
							}
							msg.put[':'] = text;
							return eve.to.next(msg);
						});
						return;
					}

					// Someone else's graph: attach the certificate and our pub, so that every peer
					// can check the write.
					if (certOption) {
						const cert = await settings.parse(certOption);
						if (cert && get(cert, 'm') !== undefined && get(cert, 's')) {
							verify(cert, myPub, unpacked, () => {
								msg.put[':']['+'] = cert; // '+' is a certificate
								msg.put[':']['*'] = myPub; // '*' is pub of the user who puts
								JSON.stringifyAsync(msg.put[':'], (err, text) => {
									if (err) {
										return reject(err || 'Stringify error.');
									}
									msg.put[':'] = text;
									return eve.to.next(msg);
								});
							});
						} else {
							reject('Certificate invalid.');
						}
					}
				},
				{ raw: 1 }
			);
		});
		return;
	}

	// Checks the value's signature against keyPub and passes the plain value on. The old
	// format is only allowed for trusted messages or with SEA.opt.legacy.
	const verifyMsg = (keyPub) => {
		const meta = msg._;
		// Read from our own storage or memory.
		const isTrusted = Boolean(
			typeof meta === 'function' &&
			meta.faith &&
			hasOwn.call(meta, 'faith') &&
			!(meta.via && hasOwn.call(meta, 'via'))
		);
		const allowLegacy = isTrusted || Boolean(SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy'));
		SEA.opt.pack(msg.put, (packed) => {
			SEA.verify(packed, keyPub, async (data) => {
				data = SEA.opt.unpack(data, key, msg.put, allowLegacy);
				if (data === undefined && allowLegacy) {
					data = oldAuth(soul, key, value, msg.put['>'], keyPub, context);
					if (data !== undefined && !isTrusted && get(context.graph[soul], 'auth') === undefined) {
						// Not in memory, but it may be on disk.
						const onDisk = await storedAuth(soul, context);
						if (onDisk !== undefined && onDisk !== value) {
							return reject('Unverified data.');
						}
						// Another record can have arrived meanwhile.
						data = oldAuth(soul, key, value, msg.put['>'], keyPub, context);
					}
				}
				// Not signed by keyPub, or signed for another soul, key or state.
				if (data === undefined) {
					const isLocal = !isTrusted && !(meta && meta.via);
					if (isLocal && !get(raw, '~') && !SEA.opt.check(value)) {
						Gun.log.once(
							'unsigned ' + pub,
							`Only the user ~${pub} can write to '${soul}'. Log in as that user, or pass a certificate (opt.cert).`
						);
					}
					return reject('Unverified data.');
				}
				const link = linkOf(data);
				if (link && pub === SEA.opt.pub(link)) {
					(context.sea.own[link] = context.sea.own[link] || Object.create(null))[pub] = 1;
				}
				msg.put['='] = data;
				msg.put[':'] = onlyChecked(raw, value);
				return eve.to.next(msg);
			});
		});
	};

	if (rawStar) {
		// The certificate must be checked before the signature of its holder counts
		// (thanks @MiniTurtle).
		verify(rawPlus || '', rawStar, get(raw, ':'), () => {
			verifyMsg(rawStar);
		});
		return;
	}
	verifyMsg(pub);
};
// Data outside any user graph: allowed, unless opt.secure is set.
check.any = function (eve, msg, value, key, soul, context, reject) {
	if (context.opt.secure) {
		return reject("Soul missing public key at '" + key + "'.");
	}
	// Extensions can listen to 'secure' to refuse the data; this listener runs once.
	context
		.on('secure', function (msg) {
			this.off();
			if (!context.opt.secure) {
				return eve.to.next(msg);
			}
			reject('Data cannot be changed.');
		})
		.on.on('secure', msg);
};

// The `auth` record of an account made before 2019: {ek: encrypted keys, s: salt}. Its
// signature proves nothing (see SEA.opt.fall_verify), so it cannot be verified here. Where old
// data is allowed, it is taken as it is when no `auth` of this account is known yet, and never
// replaces one: user.auth() only logs in with keys that belong to the account, and then saves
// the record again in the current format. Returns the record, or undefined.
function oldAuth(soul, key, value, state, pub, context) {
	if (key !== 'auth' || soul !== '~' + pub || !(state < SEA.opt.shuffle_attack)) {
		return;
	}
	const known = get(context.graph[soul], 'auth');
	if (known !== undefined && known !== value) {
		return;
	}
	const record = oldMessage(value);
	if (!record || typeof record !== 'object' || Object.keys(record).sort().join() !== 'ek,s') {
		return;
	}
	return record;
}

// The `auth` record of an account in our own storage. Resolves with undefined when there is none, and
// with null when the storage does not answer, so that nothing is replaced then.
function storedAuth(soul, context) {
	const opt = context.opt;
	// How many of our storages will answer: lib/store.js, which adds `stats` when it is in use, and the
	// localStorage adapter of gun.js.
	let waiting = opt.store && opt.store.stats ? 1 : 0;
	if (opt.localStorage !== false) {
		let builtIn;
		try {
			builtIn = localStorage;
		} catch (e) {}
		waiting += builtIn || (opt.localStorage || '').setItem || Gun.window ? 1 : 0;
	}
	if (!waiting) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const id = context.ask(function (reply) {
			const found = get(get(get(reply, 'put'), soul), 'auth');
			if (found === undefined && !reply.err && --waiting > 0) {
				return; // the other storage has to answer too
			}
			this.off();
			resolve(found === undefined && reply.err ? null : found);
		});
		// Only to the storage, not to other peers.
		context.on('get', { '#': id, get: { '#': soul, '.': 'auth' }, $: context.$, _: function () {} });
	});
}

// The message in a value of the format from before 2019, 'SEA{"m": message, "s": signature}', or
// undefined. The signature is not checked.
function oldMessage(value) {
	if (typeof value !== 'string' || value.slice(0, 4) !== 'SEA{') {
		return;
	}
	try {
		const signed = JSON.parse(value.slice(3));
		if (!hasOwn.call(signed, 'm') || typeof signed.s !== 'string') {
			return;
		}
		try {
			return typeof signed.m === 'string' ? JSON.parse(signed.m) : signed.m;
		} catch (error) {
			return signed.m;
		}
	} catch (error) {}
}

// The text to store for a verified value: only the fields that were checked, in the order they
// had. Otherwise any peer could add fields, spaces or signature padding to someone's signed
// value. It would still verify, and could replace the original, because of two values with the
// same state the one that sorts last wins. Honest values keep the same text.
const SIGNED_FIELDS = [':', '~', '+', '*']; // value, signature, certificate, its holder
function onlyChecked(raw, text) {
	if (!raw || typeof raw !== 'object' || !hasOwn.call(raw, ':') || !hasOwn.call(raw, '~')) {
		return text;
	}
	const isCertified = Boolean(get(raw, '*'));
	const result = {};
	const envelope = envelopeOf(raw);
	for (const field of Object.keys(raw)) {
		if (field === 'w' && envelope) {
			result.w = envelope; // part of the signature, and checked with it
			continue;
		}
		if (!SIGNED_FIELDS.includes(field) || (!isCertified && (field === '+' || field === '*'))) {
			continue;
		}
		result[field] =
			field === '~' ? plainSignature(raw[field]) : field === '+' ? onlySigned(raw[field]) : raw[field];
	}
	return JSON.stringify(result);
}
// Some signatures need more than `s` to be checked, such as those of a passkey (lib/webauthn.js).
// The module that checks them sets SEA.opt.envelope: it gives a clean copy of that extra part, or
// undefined when it is not one. Without such a module there is no extra part, and `w` is ignored
// and not stored, as any unknown field.
function envelopeOf(signed) {
	const clean = SEA.opt.envelope;
	if (typeof clean !== 'function' || !hasOwn.call(SEA.opt, 'envelope')) {
		return;
	}
	const extra = signed && typeof signed === 'object' && hasOwn.call(signed, 'w') ? signed.w : undefined;
	return extra === undefined ? undefined : clean(extra) || undefined;
}
// A certificate with only its message and signature.
function onlySigned(certificate) {
	if (!certificate || typeof certificate !== 'object') {
		return certificate;
	}
	const result = {};
	for (const field of Object.keys(certificate)) {
		if (field === 'm' || field === 's') {
			result[field] = field === 's' ? plainSignature(certificate[field]) : certificate[field];
		}
	}
	return result;
}
// Decoding base64 skips characters that do not belong in it, so encode the signature again.
function plainSignature(signature) {
	if (typeof signature !== 'string') {
		return signature;
	}
	const bytes = shim.Buffer.from(signature, 'base64');
	return bytes.length === 64 ? bytes.toString('base64') : signature; // 64: P-256
}

// The soul a value links to, or false if it is not a link.
function linkOf(value) {
	const link = Gun.valid(value);
	return typeof link === 'string' && link;
}

const PUB_DELIMITER = /[^\w_-]/; // anything not alphanumeric or _ -
// The public key ('x.y') in a soul such as '~x.y/path' or 'a~x.y', or undefined.
SEA.opt.pub = function (soul) {
	if (typeof soul !== 'string' || !soul) {
		return;
	}
	soul = soul.split('~');
	if (!soul || !(soul = soul[1])) {
		return;
	}
	soul = soul.split(PUB_DELIMITER).slice(0, 2);
	if (!soul || soul.length != 2) {
		return;
	}
	if ((soul[0] || '')[0] === '@') {
		return;
	}
	soul = soul.slice(0, 2).join('.');
	return soul;
};
// Turns a stored value back into the {m, s} form that SEA.sign and SEA.verify use. The
// signed message holds soul, key, value and state, so a signature cannot be moved to
// another place. `data` is a put message ({'#','.',':','>'}), or a value together with
// `key`, `node` and `soul`. Unsigned data is given to callback unchanged.
SEA.opt.pack = function (data, callback, key, node, soul) {
	let signedValue;
	let isPut;
	if (SEA.opt.check(data)) {
		return callback(data);
	}
	if (
		data &&
		typeof data === 'object' &&
		data['#'] &&
		data['.'] &&
		data['>'] !== undefined &&
		hasOwn.call(data, '#') &&
		hasOwn.call(data, '.') &&
		hasOwn.call(data, '>')
	) {
		signedValue = get(data, ':');
		isPut = 1;
	}
	JSON.parseAsync(isPut ? signedValue : data, (err, meta) => {
		const sig =
			meta &&
			typeof meta === 'object' &&
			meta[':'] !== undefined &&
			hasOwn.call(meta, ':') &&
			hasOwn.call(meta, '~')
				? meta['~']
				: undefined;
		if (!sig) {
			callback(data);
			return;
		}
		const packed = {
			m: {
				'#': soul || get(data, '#'),
				'.': key || get(data, '.'),
				':': meta[':'],
				'>': get(data, '>') || Gun.state.is(node, key)
			},
			s: sig
		};
		const envelope = envelopeOf(meta);
		if (envelope) {
			packed.w = envelope;
		}
		callback(packed);
	});
};
const seaOpt = SEA.opt;
// Reverses pack: returns the plain value from a verified message, or undefined if the
// message was signed for another soul, key or state. `node` is a put message or a node;
// without one, the SEA.opt.fall_* values of the last fall_verify are used.
// allowLegacy accepts values from before SEA.opt.shuffle_attack, which were signed without
// soul, key and state.
SEA.opt.unpack = function (data, key, node, allowLegacy) {
	let soul;
	let wrapped;
	if (data === undefined) {
		return;
	}
	if (data && typeof data === 'object' && (wrapped = data[':']) !== undefined && hasOwn.call(data, ':')) {
		return wrapped;
	}
	if (
		node &&
		typeof node === 'object' &&
		node['#'] &&
		node['.'] &&
		node['>'] !== undefined &&
		node[':'] !== undefined &&
		hasOwn.call(node, '#') &&
		hasOwn.call(node, '.') &&
		hasOwn.call(node, '>') &&
		hasOwn.call(node, ':')
	) {
		soul = node['#'];
		const putKey = node['.'];
		const putState = node['>'];
		const raw = node[':'];
		if (data === raw) {
			return data;
		}
		if (!SEA.opt.check(raw)) {
			return data;
		}
		if (
			Array.isArray(data) &&
			data.length === 4 &&
			soul === data[0] &&
			putKey === data[1] &&
			floor(putState) === floor(data[3])
		) {
			return data[2];
		}
		if (
			putState < SEA.opt.shuffle_attack &&
			(allowLegacy || (SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy')))
		) {
			return data;
		}
		return;
	}
	key = key || seaOpt.fall_key;
	if (!node && seaOpt.fall_val) {
		node = Object.create(null);
		node[key] = seaOpt.fall_val;
	}
	if (!key || !node) {
		return;
	}
	if (data === node[key]) {
		return data;
	}
	if (!SEA.opt.check(node[key])) {
		return data;
	}
	soul = (node && node._ && node._['#']) || seaOpt.fall_soul;
	const state = Gun.state.is(node, key) || seaOpt.fall_state;
	if (
		Array.isArray(data) &&
		data.length === 4 &&
		soul === data[0] &&
		key === data[1] &&
		floor(state) === floor(data[3])
	) {
		return data[2];
	}
	if (
		state < SEA.opt.shuffle_attack &&
		(allowLegacy || (SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy')))
	) {
		return data;
	}
};
SEA.opt.shuffle_attack = 1546329600000; // Jan 1, 2019
const floor = Math.floor; // states can lose their decimals, so only their whole part is compared

const certKeys = Object.assign(Object.create(null), { c: 1, e: 1, r: 1, w: 1, rb: 1, wb: 1 });
const lexKeys = Object.assign(Object.create(null), {
	'+': 1,
	'#': 1,
	'.': 1,
	'=': 1,
	'*': 1,
	'>': 1,
	'<': 1
});
const subLexKeys = Object.assign(Object.create(null), { '=': 1, '*': 1, '>': 1, '<': 1 });
const objectToString = Object.prototype.toString;
// True if `object` is a plain object with no other keys than those in `allowed`.
function onlyKeys(object, allowed) {
	if (!object || typeof object !== 'object' || objectToString.call(object) !== '[object Object]') {
		return false;
	}
	for (const key in object) {
		if (hasOwn.call(object, key) && !allowed[key]) {
			return false;
		}
	}
	return true;
}
// Refuses certificates with unknown fields, in the data and in the matching policy.
function isCertShape(data, lex) {
	if (!onlyKeys(data, certKeys)) {
		return false;
	}
	if (typeof lex === 'string') {
		return true;
	}
	if (!onlyKeys(lex, lexKeys)) {
		return false;
	}
	const soulPattern = get(lex, '#');
	const keyPattern = get(lex, '.');
	if (
		soulPattern !== undefined &&
		typeof soulPattern !== 'string' &&
		!onlyKeys(soulPattern, subLexKeys)
	) {
		return false;
	}
	if (keyPattern !== undefined && typeof keyPattern !== 'string' && !onlyKeys(keyPattern, subLexKeys)) {
		return false;
	}
	return true;
}
let pendingBlockLookups = 0;
// The plain value of a signed value ('{":":value,"~":signature}') from the graph.
function unpackGraphVal(value) {
	if (typeof value === 'string' && value[0] === '{') {
		try {
			const parsed = JSON.parse(value);
			if (parsed && typeof parsed === 'object' && hasOwn.call(parsed, ':')) {
				return parsed[':'];
			}
		} catch (error) {}
	}
	return value;
}
// Looks for the certificant in the write block list, in memory only.
// Returns -1 if blocked, 1 if the list is there and does not block, 0 if it is not loaded.
function checkWbInGraph(graph, pub, writeBlock, writeBlockSoul, certificant) {
	if (!graph || typeof graph !== 'object') {
		return 0;
	}
	let targetSoul;
	if (typeof writeBlock === 'string' && writeBlock.slice(0, 1) !== '~') {
		const pubNode = get(graph, '~' + pub);
		const rawLink = pubNode && get(pubNode, writeBlock);
		if (rawLink !== undefined) {
			targetSoul = linkOf(unpackGraphVal(rawLink));
		}
		if (!targetSoul) {
			targetSoul = '~' + pub + '/' + writeBlock;
		}
	} else {
		targetSoul = typeof writeBlock === 'string' ? writeBlock : writeBlockSoul;
	}
	const blockNode = targetSoul && get(graph, targetSoul);
	if (!blockNode || typeof blockNode !== 'object' || !get(get(blockNode, '_'), '#')) {
		return 0;
	}
	const rawEntry = get(blockNode, certificant);
	if (rawEntry === undefined) {
		return 1;
	}
	const entry = unpackGraphVal(rawEntry);
	return entry === 1 || entry === true ? -1 : 1;
}
	
}());