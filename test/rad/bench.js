// Write benchmark: sends bursts of small random nodes to a relay on localhost:8765 and reports puts per second.
// Browser: loaded by test/rad/browser.html, whose #wait and #burst inputs tune it.
// Node: `node test/rad/bench.js`.
const Gun = typeof window !== 'undefined' ? window.Gun : require('../../index');
Gun.TESTING = true;
try {
	localStorage.clear();
} catch (e) {}
try {
	indexedDB.deleteDatabase('radatatest');
} catch (e) {}

const gun = Gun({ peers: ['http://localhost:8765/gun'], localStorage: false });

// Settings: ms before the first burst, and the most writes per burst.
spam.wait = 100;
spam.burst = 100;
if (Gun.window) {
	document.getElementById('wait').onchange = function () {
		spam.wait = Number(this.value);
	};
	document.getElementById('burst').onchange = function () {
		spam.burst = Number(this.value);
	};
}

// Runs the benchmark: 100000 writes, in bursts of random size at random moments.
function spam() {
	const total = 100000;
	const start = Date.now();
	let sent = 0;
	let saved = 0;
	let slowWrites = 0;

	setTimeout(function sendBurst() {
		let writesLeft = Math.max(1, Math.ceil(Math.random() * spam.burst));
		while (writesLeft-- && sent < total) {
			sent++;
			writeOne();
		}
		if (sent < total) {
			setTimeout(sendBurst, Math.random() * 100);
		}
	}, spam.wait);

	// Writes one node under a random key.
	function writeOne() {
		let acked = false;
		const startedAt = Date.now();
		const key = Math.random().toString(32).slice(2);
		gun.get(key).put({ test: key }, (ack) => {
			if (ack.err) {
				console.log(ack);
			}
			// Count only the first acknowledgement of a write.
			if (acked) {
				return;
			}
			acked = true;
			saved++;
			if (Date.now() - startedAt > 1000) {
				slowWrites++;
			}
			if (saved === total) {
				clearInterval(reporter);
				report();
				console.log('DONE! Slow: ' + slowWrites);
				if (Gun.window) {
					document.body.style.backgroundColor = 'lime';
				}
			}
		});
	}

	function report() {
		const seconds = (Date.now() - start) / 1000;
		const status =
			'saved ' + saved + ' in ' + seconds + ' seconds, ' + Math.round(saved / seconds) + ' per second';
		if (Gun.window) {
			document.getElementById('debugs').innerText = status;
		} else {
			console.log(status);
		}
	}
	const reporter = setInterval(report, 500);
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
