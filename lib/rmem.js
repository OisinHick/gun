// lib/rmem.js — RAD store that keeps everything in memory, for tests and temporary relays:
//
//   Gun({ store: Rmem() })
//
// Node: require('gun/lib/rmem'). Browsers: a <script> tag, which sets window.Rmem.
function Rmem() {
	const files = Object.create(null);
	return {
		put(file, data, callback) {
			files[file] = data;
			callback(null, 1);
		},
		get(file, callback) {
			callback(null, files[file]);
		}
	};
}

if (typeof window !== 'undefined') {
	window.Rmem = Rmem;
} else {
	module.exports = Rmem;
}
