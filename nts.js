// gun/nts.js: placeholder. The old Network Time Sync plugin was removed; this file only logs a notice.
// TODO: IMPORTANT: add it back: track connections, handle echoes and set the time based on known
// latency, send pings.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('./gun');

	Gun.on('create', function (root) {
		Gun.log.once('nts', 'gun/nts is removed deprecated old');
		this.to.next(root);
	});
})();
