// gun/lib/les.js — LES ("Last rEcently uSed") in-memory garbage collector.
//
// A FIFO-by-last-write queue of souls. Every 'put' through the root moves
// each written soul to the tail of `queue` with the current time.
// Every opt.gc_delay ms it samples process RSS; GC() then walks from the head
// (oldest write) and, while calcRemoveImportance(writtenAt, now, memRatio)
// >= 100, calls root.gun.get(soul).off() to drop that node's listeners/
// cache, stopping at the first node that is not yet "important" enough.
// Default importance = secondsSinceWrite * 10 * memRatio^2, so at memRatio
// 1.0 a node is collected ~10s after its last write, at 0.5 after ~40s.
// memRatio = rssMB / (0.8 * (opt.memory || env WEB_MEMORY || 512)).
//
// Loading: opt-in plugin; nothing in this repo loads it. It is effectively Node-only: the collector returns
// early without process.memoryUsage. In Node it does require("gun") (the
// installed package, not '../gun') unless USELOCALGUN is set to true.
// Exports nothing; side effects on the Gun constructor:
//   Gun.chain.gcDequeue()  stop tracking this chain's soul until next write
//   Gun.chain.gcCollect()  move this chain's soul to the head of the queue
//   Gun.on('opt', ...)     installs root.dequeueNode / root.collectNode and
//                          a root 'put' listener plus a setInterval timer.
//
// Options (see the block comment below): gc_enable, gc_delay (default
// 1000), gc_info_enable (default true), gc_info (default 5000),
// gc_info_mini, gc_importance_func, plus opt.memory (MB).
//
// Known problems:
//   - gc_enable uses `opt.gc_enable ? opt.gc_enable : true`, so passing
//     gc_enable: false still yields true — the GC cannot be disabled
//     through that option.
//   - dequeueNode() and collectNode() find the soul's index but then call
//     queue.shift(), which removes the HEAD entry, not the found one.
//     dequeueNode can therefore untrack the wrong soul; collectNode leaves
//     a duplicate entry for the soul and, if the queue had one entry,
//     reads queue[0][1] of an empty array (TypeError).
//   - The setInterval is never cleared or unref'd, so it keeps a Node
//     process alive.
(function () {
	// LES.js (Last rEcently uSed): a small, queue-based garbage collector for Gun.
	// Originally by: Collin Conrad (@masterex1000)

	/**
	 * Usage: require the file in your application.
	 *
	 * Options, passed to the Gun constructor:
	 *
	 *  - gc_enable : enables the gc, good if you are running multiple instances of gun, etc... def. true
	 *	- gc_delay	: sets the amount of time between attempted garbage collections in milliseconds
	 *	- gc_info_enable : Enables or Disables the info printout
	 *	- gc_info	: sets the ~ amount of time between info messages
	 *				  this is checked every time the gc is ran
	 *	- gc_info_mini : this will use a smaller, less user friendly info printout
	 *	- gc_importance_func : This will be the function used for finding the importance of a potential collect
	 *							takes the form of func(timestamp, ctime, memoryUsageRatio) {return val}
	 *							Collects when the returned value is 100 or more
	 */

	// Node only. false: use the installed package 'gun'; true: use '../gun'.
	const USELOCALGUN = false;

	// Prints the options and every node that is considered for collection.
	const DEBUG = false;

	if (!(typeof window !== 'undefined') && USELOCALGUN) {
		console.log(
			"NOTE: You currently have LES.js set to use the 'local' file version of gun, This might crash if set wrong!"
		);
	}

	const Gun = typeof window !== 'undefined' ? window.Gun : USELOCALGUN ? require('../gun') : require('gun');

	// Removes this node from garbage collection until its next write.
	Gun.chain.gcDequeue = function () {
		// Only there if the collector was installed on this root.
		if (this._.root.dequeueNode) {
			const chain = this;

			this.get((soul) => {
				chain._.root.dequeueNode(soul);
			}, true);
		}
	};

	// Moves this node to the front of the queue. It is still only collected once it is old enough.
	Gun.chain.gcCollect = function () {
		if (this._.root.collectNode) {
			const chain = this;

			this.get((soul) => {
				chain._.root.collectNode(soul);
			}, true);
		}
	};

	Gun.on('opt', function (root) {
		let lastInfoAt;
		let queue;
		let trackedSouls;
		let empty;
		let memory;
		const gcEnable = root.opt.gc_enable ? root.opt.gc_enable : true;
		const gcDelay = root.opt.gc_delay ? root.opt.gc_delay : 1000;

		const gcInfoEnable = 'gc_info_enable' in root.opt ? root.opt.gc_info_enable : true;
		const gcInfoInterval = root.opt.gc_info ? root.opt.gc_info : 5000;
		const gcInfoMini = root.opt.gc_info_mini ? root.opt.gc_info_mini : false;

		// Importance of removing a node; collected at 100 or more.
		const calcRemoveImportance = root.opt.gc_importance_func
			? root.opt.gc_importance_func
			: function (timestamp, currentTime, memoryUsageRatio) {
					const time = (currentTime - timestamp) * 0.001;
					return time * 10 * (memoryUsageRatio * memoryUsageRatio);
				};

		if (DEBUG) {
			console.log(root.opt);
		}

		this.to.next(root);

		if (root.once) {
			return;
		}
		if (typeof process === 'undefined') {
			return;
		}
		const memoryUsage = process.memoryUsage;

		if (!gcEnable) {
			return;
		}

		if (!memoryUsage) // not Node
		{
			return;
		}

		// max: memory limit in MB; used: current RSS in MB
		memory = {};
		empty = {};

		// Aim to stay below 80% of the limit.
		memory.max = parseFloat(root.opt.memory || process.env.WEB_MEMORY || 512) * 0.8;

		// Queue state. `queue` holds [soul, lastWriteMs] pairs ordered
		// oldest-write first (enqueue always pushes to the tail); `trackedSouls` is a
		// soul -> true membership map so enqueueNode can tell new from known.
		// Re-enqueueing a known soul is O(n) (findIndex + splice).
		trackedSouls = {};
		queue = [];
		lastInfoAt = 0; // last time the memory stats were printed

		root.dequeueNode = (soul) => {
			dequeueNode(soul);
		};

		root.collectNode = (soul) => {
			collectNode(soul);
		};

		const check = function () {
			memory.used = memoryUsage().rss / 1024 / 1024;
			setTimeout(() => {
				// Handle waiting requests first.
				GC(memory.used / memory.max);
			}, 1);
		};

		setInterval(check, gcDelay);

		// Track every node that is written.
		root.on('put', function (msg) {
			this.to.next(msg);
			const currentTime = Date.now();
			const souls = Object.keys(msg.put || empty);
			for (let i = 0; i < souls.length; i++) {
				enqueueNode(souls[i], currentTime);
			}
		});

		// Adds a soul to the queue, or moves it to the tail.
		function enqueueNode(soul, currentTime) {
			if (trackedSouls[soul] == true) {
				const index = queue.findIndex((entry) => {
					return entry[0] === soul;
				});
				if (index == -1) {
					console.error(
						"Something happened and the node '" +
							soul +
							"' won't get garbage collection unless the value is updated again"
					);
				} else {
					queue.splice(index, 1);
					queue.push([soul, currentTime]);
				}
			} else {
				queue.push([soul, currentTime]);
				trackedSouls[soul] = true;
			}
		}

		// Removes a node from the queue. BUG: removes the head instead, see the header.
		function dequeueNode(soul) {
			if (trackedSouls[soul] == true) {
				const index = queue.findIndex((entry) => {
					return entry[0] === soul;
				});
				if (index != -1) {
					queue.shift();
					trackedSouls[soul] = false;
				}
			}
		}

		// Moves a node to the head of the queue. BUG: see the header.
		function collectNode(soul) {
			if (trackedSouls[soul] == true) {
				const index = queue.findIndex((entry) => {
					return entry[0] === soul;
				});
				if (index != -1) {
					queue.shift();
				}
				queue.unshift([soul, queue[0][1]]); // with the time of the next node
				trackedSouls[soul] = true;
			}
		}

		// The collector itself.
		// Because the queue is ordered by write time and the default
		// importance grows with age, once the head is not collectable
		// nothing behind it is either — hence the early `break`.
		// "Removing" a node is root.gun.get(soul).off(): per gun.js it
		// unsubscribes the chain and deletes root.graph[soul] (the in-memory
		// cache); it does not delete data from storage or from peers.
		function GC(memRatio) {
			const now = Date.now();

			if (gcInfoEnable && now - lastInfoAt >= gcInfoInterval) {
				if (!gcInfoMini) {
					console.log(
						'|GC| %s | Current Memory Ratio: %d | Current Ram Usage %sMB | Nodes in Memory %s',
						new Date().toLocaleString(),
						round(memRatio, 2),
						round(memory.used, 2),
						Object.keys(root.graph || empty).length
					);
				} else {
					console.log(
						'|GC| %s, Mem Ratio %d, Ram %sMB, Nodes in mem %s, Tracked Nodes %s',
						new Date().toLocaleString(),
						round(memRatio, 2),
						round(memory.used, 2),
						Object.keys(root.graph || empty).length,
						queue.length
					);
				}
				lastInfoAt = now;
			}

			let freed = 0;

			while (queue.length > 0) {
				const soul = queue[0][0];
				const writtenAt = queue[0][1];
				if (DEBUG) {
					console.log(
						'Soul: ' +
							soul +
							' | Remove Importance: ' +
							calcRemoveImportance(writtenAt, now, memRatio) +
							' | Memory Ratio: ' +
							memRatio +
							' | Time Existed: ' +
							(now - writtenAt) / 1000
					);
				}
				if (calcRemoveImportance(queue[0][1], now, memRatio) >= 100) {
					root.gun.get(queue[0][0]).off();
					delete trackedSouls[queue[0][0]];
					queue.shift();
					freed++;
				} else {
					break;
				}
			}
			if (freed > 0) {
				console.log(
					'|GC| Removed %s nodes in %s seconds-----------------------------------------------------------------',
					freed,
					(Date.now() - now) * 0.001
				);
			}
		}

		function round(value, decimals) {
			return Number(Math.round(value + 'e' + decimals) + 'e-' + decimals);
		}
	});
})();
