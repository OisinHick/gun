// Write benchmark: sends bursts of small random nodes to a relay on localhost:8765 and reports puts per second.
// Browser: loaded by test/rad/browser.html, whose #wait and #burst inputs tune it while it runs.
// Node: `node test/rad/bench.js`, from a checkout whose folder is named `gun`.
let gun;
const Gun = typeof window !== 'undefined' ? window.Gun : require('../../../gun/gun');

const Radisk = (Gun.window && window.Radisk) || require('../../../gun/lib/radisk');
Gun.TESTING = true;
try {
	localStorage.clear();
} catch (e) {}
try {
	indexedDB.deleteDatabase('radatatest');
} catch (e) {}
try {
	indexedDB.deleteDatabase('radata');
} catch (e) {}

const opt = { localStorage: false };
opt.store = (Gun.window && window.RindexedDB(opt)) || require('../../../gun/lib/rfs')(opt);
const rad = Radisk(opt);
gun = Gun('http://localhost:8765/gun');

if (Gun.window) {
	wait.onchange = function () {
		spam.wait = this.value;
	};
}
if (Gun.window) {
	burst.onchange = function () {
		spam.burst = this.value;
	};
}
// Starts the benchmark. Settings and progress live on the function itself, so the page inputs can change them:
//   max total writes, left writes not yet acknowledged, wait ms before the first burst,
//   burst upper bound of writes per burst, c writes sent, s start time, end duration (then `true` once reported)
function spam() {
	let spamTimer;
	spam.max = 100000;
	spam.left = spam.max;
	spam.wait = 100;
	spam.burst = 100;
	spam.c = 99;
	spam.s = Date.now();
	const spamStartedAt = Date.now();
	let slowWrites = 0;
	console.only.i = 1;
	spamTimer = setTimeout(function sendBurst() {
		if (spam.c >= spam.max) {
			clearTimeout(spamTimer);
			return;
		}
		setTimeout(sendBurst, Math.random() * 100);
		let writesLeft = spam.burst;
		writesLeft = Math.ceil(Math.random() * writesLeft);
		if (!writesLeft) {
			burst = 1;
			writesLeft = burst;
		}
		while (writesLeft--) {
			writeOne(++spam.c);
		}
		// Writes one node under a random key; the argument is only a counter and is replaced by that key.
		function writeOne(key) {
			let ackCount = 0;
			const startedAt = Date.now();
			key = Math.random().toString(32).slice(2);
			const ref = gun.get(key).put({ test: key }, (ack) => {
				const seconds = (Date.now() - startedAt) / 1000;
				if (seconds > 1) {
					++slowWrites;
				}
				if (ack.err) {
					console.log(ack);
				}
				// Count only the first acknowledgement of each write.
				if (ackCount++) {
					return;
				}
				if (--spam.left) {
					return;
				}
				spam.end = Date.now() - spam.s;
				console.log(
					'DONE!\n',
					spam.max,
					'in',
					spam.end / 1000,
					'seconds\n',
					Math.round(spam.max / (spam.end / 1000)),
					'per second. Slow:' + slowWrites
				);
				if (Gun.window) {
					document.body.style.backgroundColor = 'lime';
				}
			});
		}
	}, spam.wait);
	// Report progress twice a second until the run has finished.
	setInterval(() => {
		if (spam.end === true) {
			return;
		}
		if (spam.end) {
			spam.end = true;
		}
		const elapsed = Date.now() - spam.s;
		let savedCount;
		let elapsedSeconds;
		const status =
			'saved\n' +
			(savedCount = spam.max - spam.left) +
			' in ' +
			(elapsedSeconds = elapsed / 1000) +
			' seconds\n' +
			Math.round(savedCount / elapsedSeconds) +
			' per second';
		if (!(Gun.window && (debugs.innerText = status))) {
			console.log(status.replace(/\n/gi, ' '));
		}
	}, 500);
}
if (!Gun.window) {
	setTimeout(spam, 1);
}

// Browser only: exposes bare IndexedDB (`window.ind`) and localStorage (`window.loc`) stores with a
// put(key, data, callback) / get(key, callback) API, as raw baselines to compare against from the console.
(function () {
	if (!Gun.window) {
		return;
	}
	// IndexedDB store; calls made before the database is open retry every 9 ms.
	(function () {
		let db;
		const STORE_NAME = 'index';
		indexedDB.deleteDatabase(STORE_NAME);
		const openRequest = indexedDB.open(STORE_NAME, 1);
		const indexedStore = {};
		openRequest.onupgradeneeded = function (event) {
			event.target.result.createObjectStore(STORE_NAME);
		};
		openRequest.onsuccess = function () {
			db = openRequest.result;
		};
		openRequest.onerror = function (event) {
			console.log(event || 1);
		};
		indexedStore.put = function (key, data, callback) {
			if (!db) {
				setTimeout(() => {
					indexedStore.put(key, data, callback);
				}, 9);
				return;
			}
			const transaction = db.transaction([STORE_NAME], 'readwrite');
			const objectStore = transaction.objectStore(STORE_NAME);
			const request = objectStore.put(data, '' + key);
			request.onsuccess =
				objectStore.onsuccess =
				transaction.onsuccess =
					function () {
						callback(null, 1);
					};
			request.onabort =
				objectStore.onabort =
				transaction.onabort =
					function (event) {
						callback(event || 2);
					};
			request.onerror =
				objectStore.onerror =
				transaction.onerror =
					function (event) {
						callback(event || 3);
					};
		};
		indexedStore.get = function (key, callback) {
			if (!db) {
				setTimeout(() => {
					indexedStore.get(key, callback);
				}, 9);
				return;
			}
			const transaction = db.transaction([STORE_NAME], 'readwrite');
			const objectStore = transaction.objectStore(STORE_NAME);
			const request = objectStore.get('' + key);
			request.onsuccess = function () {
				callback(null, request.result);
			};
			request.onabort = function (event) {
				callback(event || 4);
			};
			request.onerror = function (event) {
				callback(event || 5);
			};
		};
		window.ind = indexedStore;
	})();

	(function () {
		localStorage.clear();
		const storage = localStorage;
		const localStore = {};
		localStore.put = function (key, data, callback) {
			storage['' + key] = data;
			callback(null, 1);
		};
		localStore.get = function (key, callback) {
			callback(null, storage['' + key]);
		};
		window.loc = localStore;
	})();
})();
