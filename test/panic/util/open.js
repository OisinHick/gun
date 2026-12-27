// Opens the browser pages of a PANIC test with puppeteer or playwright-core, whichever is installed.
//
//   web(count, url, options)  open `url` in `count` pages; `options` go to the launcher. Returns a promise
//                             that rejects when a page cannot be opened. Without a launcher it asks you to
//                             open the pages by hand.
//   cleanup()                 close the browsers; returns a promise
//
// With playwright-core every page gets a browser context of its own, so that the pages do not share
// localStorage, like separate browsers. PANIC_BROWSER names the browser program to start.
// See README.md in this folder for how to run a PANIC test.

const openBrowsers = [];

// puppeteer, or else the Chromium of playwright-core, which has nearly the same interface; undefined without either.
function findLauncher() {
	for (const name of ['puppeteer', 'playwright-core']) {
		try {
			const library = require(name);
			return library.chromium || library;
		} catch (error) {
			if (error.code !== 'MODULE_NOT_FOUND') {
				throw error;
			}
		}
	}
	return undefined;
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

async function openPage(browser, url, name, options) {
	const context = browser.newContext ? await browser.newContext(options.context) : browser;
	const page = await context.newPage();
	page.on('console', (msg) => {
		// Objects are shown as "JSHandle@object", which says nothing.
		if (msg.text() !== 'JSHandle@object') {
			console.log(`${name} [${msg.type()}]: ${msg.text()}`);
		}
	});
	page.on('pageerror', (error) => {
		console.log(`${name} [uncaught]: ${error.message}`);
	});
	await page.goto(url);
}

async function web(count, url, options) {
	const launcher = findLauncher();
	if (!launcher) {
		console.log('PLEASE OPEN ' + url + ' IN ' + count + ' BROWSER(S)!');
		console.log('Install puppeteer or playwright-core to have the pages opened for you.');
		return;
	}
	options = options || {};
	const browser = await launcher.launch(launchOptions(options.launch));
	openBrowsers.push(browser);
	const pages = [];
	for (let i = 0; i < count; i++) {
		pages.push(openPage(browser, url, i, options));
	}
	await Promise.all(pages);
}

async function cleanup() {
	await Promise.all(openBrowsers.splice(0).map((browser) => browser.close()));
}

module.exports = { web, cleanup };
