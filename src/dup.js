;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
require('./shim');
// check(id) returns the tracked entry (and refreshes it) if seen; track(id) records it.
// Entries older than opt.age (9s default) are swept by drop() on a timer.
// The mesh also stores routing hints on entries (e.g. .via = peer the message came from).
function Dup(opt) {
	let track;
	const dup = { s: Object.create(null) };
	const seen = dup.s;
	opt = opt || { max: 999, age: 1000 * 9 };
	dup.check = function (id) {
		if (!seen[id]) {
			return false;
		}
		return track(id);
	};
	track = dup.track = function (id) {
		const entry = seen[id] || (seen[id] = {});
		entry.was = dup.now = Date.now();
		if (!dup.to) {
			dup.to = setTimeout(dup.drop, opt.age + 9);
		}
		if (track.ed) {
			track.ed(id);
		}
		return entry;
	};
	dup.drop = function (age) {
		dup.to = null;
		dup.now = Date.now();
		const ids = Object.keys(seen);
		if (console.STAT) {
			console.STAT(dup.now, Date.now() - dup.now, 'dup drop keys');
		}
		// TODO: is Object.keys slow here?
		scheduler.each(
			ids,
			(id) => {
				const entry = seen[id];
				if (entry && (age || opt.age) > dup.now - entry.was) {
					return;
				}
				delete seen[id];
			},
			0,
			99
		);
	};
	return dup;
}
module.exports = Dup;
	
}());