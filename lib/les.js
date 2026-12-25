// gun/lib/les.js: LES ("Last rEcently uSed"), a small in-memory garbage collector for Node.
// Originally by Collin Conrad (@masterex1000).
//
// Optional: nothing in this repo loads it. Require it after gun and before creating an instance.
// It keeps a queue of souls, ordered by last write. Every `gc_delay` ms it walks the queue from the
// oldest write on and calls gun.get(soul).off() on each node that is important enough to remove. That
// drops the node's listeners and its copy in memory; storage and peers keep the data.
//
// Options for the Gun constructor:
//   memory              memory limit in MB (default: env WEB_MEMORY, or 512); aims to stay below 80% of it
//   gc_enable           false turns the collector off for this instance (default true)
//   gc_delay            milliseconds between collections (default 1000)
//   gc_info_enable      print memory statistics (default true)
//   gc_info             least milliseconds between two of those prints (default 5000)
//   gc_info_mini        print them in a shorter form (default false)
//   gc_importance_func  (writtenAt, now, memoryRatio) => number; a node is removed at 100 or more.
//                       The default removes a node about 10 seconds after its last write when memory is
//                       at the limit, and after about 40 seconds at half of it.
//
// Adds to every chain:
//   gcDequeue()  do not collect this node until it is written again
//   gcCollect()  move this node to the front of the queue
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

	Gun.chain.gcDequeue = function () {
		const { dequeueNode } = this._.root;
		// Only there if the collector runs on this instance.
		if (dequeueNode) {
			this.get((soul) => dequeueNode(soul), true);
		}
		return this;
	};

	Gun.chain.gcCollect = function () {
		const { collectNode } = this._.root;
		if (collectNode) {
			this.get((soul) => collectNode(soul), true);
		}
		return this;
	};

	Gun.on('opt', function (root) {
		this.to.next(root);
		const opt = root.opt;
		if (root.once || opt.gc_enable === false) {
			return;
		}
		// Not Node.
		if (typeof process === 'undefined' || !process.memoryUsage) {
			return;
		}

		const infoEnabled = 'gc_info_enable' in opt ? opt.gc_info_enable : true;
		const infoInterval = opt.gc_info || 5000;
		const importanceOf = opt.gc_importance_func || defaultImportance;
		const maxMB = parseFloat(opt.memory || process.env.WEB_MEMORY || 512) * 0.8;
		// [soul, last write in ms] pairs, oldest write first.
		const queue = [];
		// Souls that are in the queue, so that a new one needs no search.
		const trackedSouls = new Set();
		let lastInfoAt = 0;

		root.dequeueNode = removeFromQueue;
		root.collectNode = function (soul) {
			const entry = removeFromQueue(soul);
			if (!entry) {
				return;
			}
			// Collection stops at the first node that is too young, so take over the age of the oldest one.
			const writtenAt = queue.length ? Math.min(queue[0][1], entry[1]) : entry[1];
			queue.unshift([soul, writtenAt]);
			trackedSouls.add(soul);
		};

		const timer = setInterval(collect, opt.gc_delay || 1000);
		// Do not keep the process alive only for this.
		if (timer.unref) {
			timer.unref();
		}

		// Every written value passes here as {'#': soul, '.': key, ':': value, '>': state}.
		root.on('put', function (msg) {
			this.to.next(msg);
			const soul = (msg.put || '')['#'];
			if (!soul) {
				return;
			}
			removeFromQueue(soul);
			queue.push([soul, Date.now()]);
			trackedSouls.add(soul);
		});

		// Returns the removed entry, if there was one.
		function removeFromQueue(soul) {
			if (!trackedSouls.delete(soul)) {
				return;
			}
			return queue.splice(
				queue.findIndex((entry) => entry[0] === soul),
				1
			)[0];
		}

		function collect() {
			const now = Date.now();
			const usedMB = process.memoryUsage().rss / 1024 / 1024;
			const memoryRatio = usedMB / maxMB;

			if (infoEnabled && now - lastInfoAt >= infoInterval) {
				printInfo(usedMB, memoryRatio);
				lastInfoAt = now;
			}

			let freed = 0;
			// The queue is ordered by age, so nothing behind the first node that may stay needs a look.
			while (queue.length && importanceOf(queue[0][1], now, memoryRatio) >= 100) {
				const soul = queue.shift()[0];
				trackedSouls.delete(soul);
				root.$.get(soul).off();
				freed++;
			}
			if (freed) {
				console.log('|GC| Removed %s nodes in %s seconds', freed, (Date.now() - now) / 1000);
			}
		}

		function printInfo(usedMB, memoryRatio) {
			const nodeCount = Object.keys(root.graph || {}).length;
			console.log(
				opt.gc_info_mini
					? '|GC| %s, Mem Ratio %s, Ram %sMB, Nodes in mem %s, Tracked Nodes %s'
					: '|GC| %s | Current Memory Ratio: %s | Current Ram Usage %sMB | Nodes in Memory %s | Tracked Nodes %s',
				new Date().toLocaleString(),
				memoryRatio.toFixed(2),
				usedMB.toFixed(2),
				nodeCount,
				queue.length
			);
		}
	});

	function defaultImportance(writtenAt, now, memoryRatio) {
		return ((now - writtenAt) / 1000) * 10 * memoryRatio * memoryRatio;
	}
})();
