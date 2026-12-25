// gun/nts.js: placeholder. The Network Time Sync plugin was removed; the file only stays so that old
// pages that load it do not break. It logs a notice once.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('./gun');

	Gun.on('create', function (root) {
		Gun.log.once('nts', 'gun/nts.js does nothing any more, you can remove it.');
		this.to.next(root);
	});
})();
