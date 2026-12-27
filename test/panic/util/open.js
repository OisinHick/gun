// Opens the browser pages of a PANIC test with puppeteer or playwright-core, whichever is installed.
//
//   web(count, url, options)  open `url` in `count` pages. Returns a promise that rejects when a page cannot be
//                             opened. Without a launcher it asks you to open the pages by hand.
//                             options.panic is the address of the PANIC server, for a page that does not join
//                             the test by itself.
//   cleanup()                 close the browsers; returns a promise
//
// With playwright-core every page gets a browser context of its own, so that the pages do not share
// localStorage, like separate browsers.
// Environment: PANIC_BROWSER is the browser program to start, PANIC_BROWSER_ARGS more arguments for it (such as
// --no-sandbox in a container).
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

function launchOptions() {
	// The pages run on one machine: WebRTC must be allowed to use local addresses directly.
	const args = ['--disable-features=WebRtcHideLocalIpsWithMdns'];
	if (process.env.PANIC_BROWSER_ARGS) {
		args.push(...process.env.PANIC_BROWSER_ARGS.split(' '));
	}
	const options = { args };
	if (process.env.PANIC_BROWSER) {
		options.executablePath = process.env.PANIC_BROWSER;
	}
	return options;
}

async function openPage(browser, url, name, panicURL) {
	const context = browser.newContext ? await browser.newContext() : browser;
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
	if (panicURL) {
		// panic.js replaces window.JSON, and with it the functions that GUN and SEA have added to it: put that back.
		await page.evaluate(() => {
			window.pageJSON = window.JSON;
		});
		await page.addScriptTag({ url: panicURL + '/panic.js' });
		await page.evaluate((server) => {
			window.JSON = window.pageJSON;
			window.panic.server(server);
		}, panicURL);
	}
}

async function web(count, url, options) {
	const launcher = findLauncher();
	if (!launcher) {
		console.log('PLEASE OPEN ' + url + ' IN ' + count + ' BROWSER(S)!');
		console.log('Install puppeteer or playwright-core to have the pages opened for you.');
		return;
	}
	const browser = await launcher.launch(launchOptions());
	openBrowsers.push(browser);
	const pages = [];
	for (let i = 0; i < count; i++) {
		pages.push(openPage(browser, url, i, options && options.panic));
	}
	await Promise.all(pages);
}

async function cleanup() {
	await Promise.all(openBrowsers.splice(0).map((browser) => browser.close()));
}

module.exports = { web, cleanup };
