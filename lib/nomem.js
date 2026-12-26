// lib/nomem.js — RAD store that keeps nothing: every write is acknowledged and thrown away.
//
//   Gun({ store: Nomem() })
//
// Node: require('gun/lib/nomem'). Browsers: a <script> tag, which sets window.Nomem.
function Nomem() {
	return {
		put(file, data, callback) {
			callback(null, -9);
		},
		get(file, callback) {
			callback(null);
		}
	};
}

if (typeof window !== 'undefined') {
	window.Nomem = Nomem;
} else {
	module.exports = Nomem;
}
