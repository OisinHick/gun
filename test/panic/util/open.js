// Opens the browser pages of a PANIC test with puppeteer or playwright-core, whichever is installed.
//
//   web(count, url, options)  open `url` in `count` pages; `count` may be left out, `options` go to
//                             the launcher. Without a launcher it asks you to open the pages by hand.
//   cleanup()                 close the browsers; returns a promise, or undefined if none are open
//
// With playwright-core every page gets a browser context of its own, so that the pages do not share
// localStorage, like separate browsers. PANIC_BROWSER names the browser program to start.
// See README.md in this folder for how to run a PANIC test.

const openBrowsers = [];

// puppeteer, or else the Chromium of playwright-core, which has nearly the same interface.
function launcher() {
	try {
		return require('puppeteer');
	} catch (error) {
		return require('playwright-core').chromium;
	}
}
// The pages run on one machine: WebRTC must be allowed to use local addresses directly.
function launchOptions(options) {
	options = Object.assign({}, options);
	options.args = (options.args || []).concat('--disable-features=WebRtcHideLocalIpsWithMdns');
	if (process.env.PANIC_BROWSER && !options.executablePath) {
		options.executablePath = process.env.PANIC_BROWSER;
	}
	return options;
}
function newPage(browser) {
	if (typeof browser.newContext === 'function') {
		return browser.newContext().then((context) => context.newPage());
	}
	return browser.newPage();
}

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
			launcher()
				.launch(launchOptions(options))
				.then((browser) => {
					openBrowsers.push(browser);
					Array(count)
						.fill(0)
						.forEach((unused, i) => {
							console.log('Opening browser page ' + i + ' with puppeteer...');
							newPage(browser)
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
