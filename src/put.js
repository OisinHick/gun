;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
let noop;
let setState;
let isValid;
let runInTurn;
const Gun = require('./root');
// Walks the data depth-first (job.todo). Each nested object becomes its own node, stored by
// link, with every field stamped with one shared state. Each node needs a soul: an existing
// one, a path-derived "parent/key" soul for new data, or a uuid. Chains with no soul are
// wrapped via get(job). Once all souls are known, ran() sends job.graph out and routes acks to the callback.
Gun.chain.put = function (data, callback, job) {
	const gun = this;
	const context = gun._;
	Gun.on.reattach(context);
	const root = context.root;
	if (!job || !job.run) {
		job = Object.assign({}, job); // the caller may use its options again
	}
	job.root = context.root;
	if (!job.run) {
		job.run = root.once;
	}
	stun(job, context.id); // tell reads that this chain is being written
	job.ack = job.ack || callback;
	job.via = job.via || gun;
	job.data = job.data || data;
	if (!job.soul) {
		job.soul = context.soul || (typeof callback === 'string' && callback);
	}
	const state = (job.state = job.state || Gun.state());
	if (typeof data === 'function') {
		data((resolvedData) => {
			job.data = resolvedData;
			gun.put(undefined, undefined, job);
		});
		return gun;
	}
	if (!job.soul) {
		get(job);
		return gun;
	}
	job.$ = root.$.get(job.soul);
	job.todo = [{ it: job.data, ref: job.$ }];
	job.turn = job.turn || runInTurn;
	job.ran = job.ran || ran;
	// PERF: this holds back reads of every chain on the way, not only of those that are modified.
	(function walk() {
		let waitId;
		let isChain;
		let scratch;
		let child;
		let key;
		let parent;
		const todo = job.todo;
		parent = todo.pop();
		let value = parent.it;
		let validity;
		stun(job, parent.ref);
		scratch = parent.todo;
		if (scratch) {
			key = scratch.pop();
			value = value[key];
			if (scratch.length) {
				todo.push(parent);
			}
		}
		const path = key ? (parent.path || []).concat(key) : parent.path || [];
		if (key === '') {
			ran.err(job, 'Invalid data: 0 length key at ' + describePath(job, path));
			return;
		}
		validity = isValid(value);
		if (!validity && !(isChain = Gun.is(value))) {
			if (!Object.plain(value)) {
				ran.err(job, 'Invalid data: ' + describeType(value) + ' at ' + describePath(job, path));
				return;
			}
			const seen = job.seen || (job.seen = []);
			let index = seen.length;
			while (index--) {
				if (value === (scratch = seen[index]).it) {
					value = scratch.link;
					validity = value;
					break;
				}
			}
		}
		if (key && validity) {
			parent.node = setState(parent.node, key, state, value);
		} else {
			if (!job.seen) {
				ran.err(job, 'Data at root of graph must be a node (an object).');
				return;
			}
			job.seen.push(
				(child = {
					it: value,
					link: {},
					todo: isChain ? [] : Object.keys(value).sort().reverse(),
					path,
					up: parent
				})
			);
			parent.node = setState(parent.node, key, state, child.link);
			if (!isChain && child.todo.length) {
				todo.push(child);
			}
			// Find out which soul this object gets; got() is called as soon as it is known.
			waitId = job.seen.length;
			(job.wait || (job.wait = {}))[waitId] = '';
			if (isChain) {
				child.ref = value;
			} else {
				child.ref = key ? parent.ref.get(key) : parent.ref;
			}
			scratch = child.ref._;
			if (
				!isChain &&
				key &&
				parent.link['#'] &&
				parent.ref._.soul !== parent.link['#'] &&
				parent.ref._.link !== parent.link['#']
			) {
				child.ref = root.$.get(parent.link['#']).get(key);
				scratch = child.ref._;
			}
			scratch = (value && (value._ || '')['#']) || scratch.soul || scratch.link;
			if (scratch) {
				stun(job, child.ref);
				got({ soul: scratch });
			} else if (isChain) {
				child.ref.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
			} else if (parent.fresh) {
				child.fresh = 1;
				stun(job, child.ref);
				got({ soul: parent.link['#'] + '/' + key });
			} else if (key && !parent.link['#']) {
				(parent.wait || (parent.wait = [])).push(() => {
					let childRef;
					if (parent.fresh) {
						child.fresh = 1;
						stun(job, child.ref);
						got({ soul: parent.link['#'] + '/' + key });
						return;
					}
					child.ref = childRef = root.$.get(parent.link['#']).get(key);
					stun(job, childRef);
					const linkedSoul = childRef._.link;
					if (linkedSoul) {
						got({ soul: linkedSoul });
					} else {
						childRef.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
					}
				});
			} else {
				// PERF: this fetches the full data, although only the soul is needed.
				child.ref.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
			}
			function got(msg, listener) {
				let soul;
				const knownSoul = child.link['#'];
				// The first answer counts. When it is "not found" but another peer has a link here, the new link
				// replaces that one.
				if (listener) {
					listener.off();
					listener.rid(msg);
				}
				soul = knownSoul || msg.soul || soulOfReply(msg);
				if (!knownSoul) {
					stun(job, msg.$);
				}
				if (isChain && !soul && isValid((value._ || '').put) === true && value._.put !== null) {
					ran.err(job, 'Only a node can be linked! Not "' + value._.put + '"!');
					return;
				}
				if (!soul && !parent.link['#']) {
					// The parent's soul is not known yet: wait for it.
					(parent.wait || (parent.wait = [])).push(() => {
						got(msg, listener);
					});
					return;
				}
				// Nothing exists there yet: derive a soul from the path.
				if (!soul) {
					soul = [];
					(msg.$$ || msg.$).back((ancestor) => {
						scratch = ancestor.soul || ancestor.link;
						if (scratch) {
							return soul.push(scratch);
						}
						soul.push(ancestor.get);
					});
					soul = soul.reverse().join('/');
					child.fresh = 1;
				}
				child.link['#'] = soul;
				if (!isChain) {
					((job.graph || (job.graph = Object.create(null)))[soul] =
						child.node || (child.node = { _: {} }))._['#'] = soul;
				}
				delete job.wait[waitId];
				if (child.wait) {
					scheduler.each(child.wait, (resume) => {
						if (resume) {
							resume();
						}
					});
				}
				job.ran(job);
				if (listener) {
					Gun.on.finishOff(listener.at);
				}
			}
		}
		if (!todo.length) {
			return job.ran(job);
		}
		job.turn(walk);
	})();
	return gun;
};

// The soul that a read has found: that of the chain it is about, of its data, or of the link in the message.
function soulOfReply(msg) {
	const source = (msg.$$ || msg.$)._ || '';
	if (source.soul || source.link) {
		return source.soul || source.link;
	}
	const data = source.put || '';
	const soul = (data._ || '')['#'] || data['#'];
	if (soul) {
		return soul;
	}
	const update = msg.put || '';
	return msg.$$ && update ? update['#'] : (update['='] || update[':'] || '')['#'];
}

// Mark a chain as being written by this put (root.stun registry). Reads that started
// later on that chain (see any() in get) wait until the write finishes, then run.
function stun(job, chainOrId) {
	if (!chainOrId) {
		return;
	}
	chainOrId = (chainOrId._ || '').id || chainOrId;
	const registry = job.root.stun || (job.root.stun = { on: Gun.on });
	const probe = {};
	if (!job.stun) {
		job.stun = registry.on('stun', () => {});
		job.stun.marks = [];
	}
	const existing = registry.on('' + chainOrId);
	if (existing) {
		existing.the.last.next(probe);
	}
	if (probe.run >= job.run) {
		return;
	}
	job.stun.marks.push(
		registry.on('' + chainOrId, (check) => {
			check.run = check.run || job.run;
			check.stun = check.stun || job.stun;
		})
	);
}

// Finish a put once nothing is pending: register an ask() for acks (the callback runs per ack, until
// opt.acks is exceeded), then emit 'out' with the assembled graph. The message's `_` hatch
// function ends the stun and resumes reads that were held. ran.err reports invalid data.
function ran(job) {
	let ackCount;
	if (job.err) {
		ran.end(job.stun, job.root);
		return;
	}
	if (job.todo.length || job.end || !Object.empty(job.wait)) {
		return;
	}
	job.end = 1;
	// A new empty object has a link to it, but no fields of its own to send.
	Object.keys(job.graph).forEach((soul) => {
		if (!job.graph[soul]._['>']) {
			delete job.graph[soul];
		}
	});
	const rootContext = job.$.back(-1)._;
	const root = rootContext.root;
	const askId = rootContext.ask(function (ack) {
		root.on('ack', ack);
		if (ack.err && !ack.lack) {
			Gun.log(ack);
		}
		// By default only the first ack is reported.
		if (++ackCount > (job.acks || 0)) {
			this.off();
		}
		if (!job.ack) {
			return;
		}
		job.ack(ack, this);
	}, job.opt);
	if (Object.empty(job.graph)) {
		rootContext.ask(askId, { '@': askId, ok: 1 }); // nothing to save
	}
	ackCount = 0;
	let heldReads = job.stun;
	let isChecked = false;
	const finish = function () {
		if (!isChecked && job.ack && isAlone(root)) {
			// Do not wait for opt.lack (issue 997). A peer that joins meanwhile can still answer.
			setTimeout(() => {
				if (isAlone(root)) {
					rootContext.ask(askId, { '@': askId, err: 'Error: No ACK yet.', lack: true });
				}
			}, ALONE_WAIT);
		}
		isChecked = true;
		// Runs when the batch ends: release the reads that were held back.
		if (!heldReads) {
			return;
		}
		ran.end(heldReads, root);
		heldReads = undefined;
	};
	finish.hatch = finish; // read by fire()
	// How many acks to ask for, unless the options say so.
	if (job.ack && !job.ok) {
		job.ok = job.acks || 9;
	}
	// This may run inside a get() that found a soul. Its root.pass must not hide the write from other listeners.
	const pass = root.pass;
	root.pass = undefined;
	job.via._.on('out', {
		put: (job.out = job.graph),
		ok: job.ok && { '@': job.ok + 1 },
		opt: job.opt,
		'#': askId,
		_: finish
	});
	root.pass = pass;
}
// True if nobody can save a write or acknowledge it: there are no peers, and only parts of gun itself listen.
// Any other listener may be a storage or network plugin. Multicast can still find peers.
const ALONE_WAIT = 99;
function isAlone(root) {
	if (!Object.empty(root.opt.peers) || (root.opt.multicast && !Gun.window)) {
		return false;
	}
	return ['in', 'out', 'put'].every((event) => {
		let listener = (root.tag[event] || '').to;
		while (listener && listener.the) {
			if (!listener.next.savesNothing) {
				return false;
			}
			listener = listener.to;
		}
		return true;
	});
}
// Runs held reads one after another. A read can finish the next put, which then has reads of its own
// to resume. Those wait in the same queue: when nested, hundreds of puts overflow the stack.
function resumeReads(root, reads) {
	if (root.resuming) {
		root.resuming.push(...reads);
		return;
	}
	const queue = (root.resuming = reads);
	const started = Date.now();
	try {
		while (queue.length && Date.now() - started < 9) {
			const resume = queue.shift();
			if (resume) {
				resume();
			}
		}
	} finally {
		root.resuming = undefined;
		if (queue.length) {
			scheduler.turn(() => resumeReads(root, queue)); // let other work go first
		}
	}
}
// Ends the stun of a put, also of one that failed, and resumes the reads that it held back.
ran.end = function (stunHandle, root) {
	// a function is truthy too, and can still be called like the listener it replaces
	stunHandle.end = noop;
	if (stunHandle.the.to === stunHandle && stunHandle === stunHandle.the.last) {
		delete root.stun;
	}
	stunHandle.off();
	// Remove the marks now. When they were left for the next read, that read could overflow the stack
	// after thousands of puts below one node.
	stunHandle.marks.forEach((mark) => mark.off());
	// The job lives on until its acks are in or late. Do not let it keep the reads for so long: many puts
	// in a loop hold back many reads each.
	const reads = Object.values(stunHandle.add || '');
	stunHandle.add = undefined;
	resumeReads(root, reads);
};
ran.err = function (job, message) {
	(job.ack || noop).call(job, (job.out = { err: (job.err = Gun.log(message)) }));
	job.ran(job);
};

// For puts on a chain without a soul (e.g. gun.get("a").get("b").put(x)): wrap the data in
// {key: data} for each level up to the nearest soul chain (or a new uuid), then put there.
function get(job) {
	let innerData;
	let mapContext;
	const context = job.via._;
	const data = job.data;
	const path = [];
	job.via = job.via.back((ancestor) => {
		if (ancestor.mapped) {
			mapContext = ancestor;
			return ancestor.$;
		}
		if (ancestor.soul || !ancestor.get) {
			return ancestor.$;
		}
		path.unshift(ancestor.get);
		innerData = job.data;
		(job.data = {})[ancestor.get] = innerData;
	});
	if (mapContext) {
		putEach(job, mapContext, path, data);
		return;
	}
	if (!job.via || !job.via._.soul) {
		job.via = context.root.$.get(((job.data || '')._ || '')['#'] || context.$.back('opt.uuid')());
	}
	job.via.put(job.data, job.ack, job);
}
// A put below map(), such as list.map().get('done').put(true): write to every item that the list has
// now. Items that are added later are not written to.
function putEach(job, mapContext, path, data) {
	const filter = mapContext.lex && (mapContext.lex['.'] || mapContext.lex['#'] || mapContext.lex);
	const options = job.opt ? { opt: job.opt } : undefined;
	if (job.stun) {
		ran.end(job.stun, job.root); // this job writes nothing itself
	}
	mapContext.back.$.once(function (list) {
		const keys = Object.plain(list)
			? Object.keys(list).filter((key) => key !== '_' && (!filter || String.match(key, filter)))
			: [];
		if (!keys.length) {
			if (job.ack) {
				job.ack.call(job, { ok: 1 });
			}
			return;
		}
		keys.forEach((key) => {
			let item = this.get(key);
			path.forEach((step) => {
				item = item.get(step);
			});
			item.put(data, job.ack, options);
		});
	});
}
// Where in the data a problem is, for error messages: "soul.key.key".
function describePath(job, path) {
	const above = [];
	job.via.back((ancestor) => {
		if (ancestor.get) {
			above.unshift(ancestor.get);
		}
	});
	return above.join('.') + '.' + path.join('.');
}
// Name of a value's type for error messages, e.g. "Array".
function describeType(value, constructorFn) {
	return (value && (constructorFn = value.constructor) && constructorFn.name) || typeof value;
}

noop = function () {};
runInTurn = scheduler.turn;
isValid = Gun.valid;
setState = Gun.state.ify;
	
}());