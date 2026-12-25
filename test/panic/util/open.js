// Opens the browser pages of a PANIC test with puppeteer, if that is installed.
//
//   web(count, url, options)  open `url` in `count` pages; `count` may be left out, `options` go to
//                             puppeteer. Without puppeteer it asks you to open the pages by hand.
//   cleanup()                 close the browsers; returns a promise, or undefined if none are open

const openBrowsers = [];

module.exports = {
	web: (count, url, options) => {
		if (typeof count === 'string') {
			options = url;
			url = count;
			count = 1;
		}
		if (!url || typeof url !== 'string') {
			throw new Error('Invalid URL');
		}
		try {
			require('puppeteer')
				.launch(options)
				.then((browser) => {
					openBrowsers.push(browser);
					Array(count)
						.fill(0)
						.forEach((unused, i) => {
							console.log('Opening browser page ' + i + ' with puppeteer...');
							browser
								.newPage()
								.then((page) => {
									page.on('console', (msg) => {
										// Objects are shown as "JSHandle@object", which says nothing.
										if (msg.text() === 'JSHandle@object') {
											return;
										}
										console.log(`${i} [${msg.type()}]: ${msg.text()}`);
									});
									return page.goto(url);
								})
								.then(() => {
									console.log('Browser page ' + i + ' open');
								})
								.catch((err) => {
									console.error('Browser page ' + i + ' failed:', err.message);
								});
						});
				})
				.catch((err) => {
					console.error('Puppeteer could not start a browser:', err.message);
					console.log('PLEASE OPEN ' + url + ' IN ' + count + ' BROWSER(S)!');
				});
		} catch (err) {
			console.log('PLEASE OPEN ' + url + ' IN ' + count + ' BROWSER(S)!');
			console.warn(
				'Consider installing puppeteer to automate browser management (npm i -g puppeteer && npm link puppeteer)'
			);
		}
	},
	cleanup: () => {
		if (openBrowsers.length === 0) {
			return undefined;
		}
		console.log('Closing all puppeteer browsers...');
		return Promise.all(openBrowsers.map((browser) => browser.close())).then(() =>
			console.log('Closed all puppeteer browsers')
		);
	}
};
