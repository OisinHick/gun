// Post-quantum encryption for SEA ("pq" = post-quantum, not a priority queue). It is part of
// sea.js since January 2027; this file stays so that pages and programs that load it keep
// working. It gives SEA.pq back.
(function () {
	let SEA;
	try {
		SEA =
			(typeof window !== 'undefined' && (window.SEA || (window.Gun && window.Gun.SEA))) || require('../sea');
	} catch (error) {}
	if (SEA && SEA.pq) {
		try {
			module.exports = SEA.pq;
		} catch (error) {}
	}
})();
