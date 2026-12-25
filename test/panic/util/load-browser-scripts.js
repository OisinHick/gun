// Helper for PANIC tests: loadBrowserScripts(browsers, paths) loads extra scripts into the browsers.

module.exports = {
	/**
	 * Loads scripts in PANIC clients
	 * @param browsers a Panic.ClientList of browsers
	 * @param paths an array of paths to desired .js files
	 * @returns Promise which will resolve when all browsers have loaded all dependencies
	 */
	loadBrowserScripts: function (browsers, paths) {
		const promises = [];
		browsers.each(function (client) {
			promises.push(
				client.run(
					function (test) {
						test.async();
						const env = test.props;
						const imports = env.paths || [];
						/** Loads a single script in the browser */
						function load(src, callback) {
							const script = document.createElement('script');
							script.onload = callback;
							script.onerror = function () {
								test.fail('Could not load ' + src);
							};
							script.src = src;
							document.head.appendChild(script);
						}
						/** Loads scripts in order, waiting on each to load before proceeding */
						function loadAll(src, callback) {
							if (src.length === 0) {
								callback();
								return;
							}
							const nextSrc = src.shift();
							load(nextSrc, function () {
								loadAll(src, callback);
							});
						}

						loadAll(imports, function () {
							test.done();
						});
					},
					{ paths }
				)
			);
		});
		return Promise.all(promises);
	}
};
