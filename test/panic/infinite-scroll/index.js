// PANIC test for examples/infinite-scroll: generates config.each posts in the page and scrolls
// until every post has been rendered.
// Run with: mocha test/panic/infinite-scroll/index.js

const setup = require('../util/setup')({
	relays: 1,
	browsers: 1,
	page: 'test/panic/infinite-scroll/index.html',
	files: {
		'/ScrollWindow.js': 'examples/infinite-scroll/ScrollWindow.js',
		'/index.js': 'examples/infinite-scroll/index.js',
		'/style.css': 'examples/infinite-scroll/style.css'
	},
	config: { each: 1500 }
});
const { browsers } = setup;

describe('Infinite scroll', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false });

	setup.openBrowsers();

	it('Every post is shown while scrolling', function () {
		return setup.runEach(browsers, function (test) {
			localStorage.clear(); // Remove the data of an earlier run.
			const env = test.props;
			test.async();
			Gun(env.config.relayURLs);
			// All messages that will be sent, according to the configuration.
			let verified = 0;
			const total = env.config.each;
			const check = {};
			const report = $('<div>')
				.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
				.text(verified + ' / ' + total + ' Verified')
				.prependTo('body');

			// Count the posts that are visible for the first time.
			const count = () => {
				$('.post b').each(function () {
					const postDate = $(this).text();
					if (!postDate || check[postDate]) {
						return;
					}
					check[postDate] = true;
					verified += 1;
					report.text(verified + ' / ' + total + ' Verified');
					if (verified === total) {
						clearInterval(scrolling);
						test.done();
					}
				});
			};
			// The page follows the newest post while posts are being added. Start to scroll when it shows
			// the last one, or the posts that are added above the current position are never shown.
			const day = 24 * 60 * 60 * 1000;
			const newest = new Date(40 * 365 * day + (total - 1) * day); // see #generate in index.js
			const newestText = newest.toLocaleDateString() + ' ' + newest.toLocaleTimeString();
			let scrolling;
			window.onRender = () => {
				count();
				if (!scrolling && $('#date0').text() === newestText) {
					scrolling = setInterval(() => {
						$(window).scrollTop($(document).height());
					}, 50);
				}
			};

			$('#number').val(env.config.each);
			$('#generate button').click();
		});
	});

	setup.finish();
});
