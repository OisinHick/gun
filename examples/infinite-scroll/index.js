// Infinite scroll demo: shows a long list of posts from GUN with a fixed number of DOM elements.
// ScrollWindow keeps the posts around the current position; an IntersectionObserver on the first and
// last element moves that window while paddings keep the scroll position stable.
// Browser-only, loaded by index.html after jQuery, gun.js and ScrollWindow.js.
// window.onRender(elements), if set, is called after each render (used by the PANIC test).

const gun = new Gun();

const size = 20;
const gunNode = gun.get('posts');

// Return a function that runs `callback` once calls have stopped for `wait` ms, or, with
// `immediate`, on the first call of a burst.
function debounce(callback, wait, immediate) {
	let timeout;

	return function () {
		const context = this;
		const args = arguments;
		const later = function () {
			timeout = null;
			if (!immediate) {
				callback.apply(context, args);
			}
		};
		const callNow = immediate && !timeout;
		clearTimeout(timeout);
		timeout = setTimeout(later, wait);
		if (callNow) {
			callback.apply(context, args);
		}
	};
}

let topSentinelPreviousY = 0;
let topSentinelPreviousRatio = 0;
let bottomSentinelPreviousY = 0;
let bottomSentinelPreviousRatio = 0;
let previousDownIndex = -1;
let previousUpIndex = previousDownIndex;

// Show the posts (oldest first in `elements`) in the fixed set of elements, newest on top.
const render = (elements) => {
	const startedAt = new Date();
	elements.reverse().forEach((data, index) => {
		const date = new Date(data.date);
		$('#date' + index).text(date.toLocaleDateString() + ' ' + date.toLocaleTimeString());
		$('#text' + index).text(data.text);
		$('#img' + index).attr('src', '');
		$('#img' + index).attr('src', _getCatImg(date.getTime()));
		$('#post' + index).css({ visibility: 'visible' });
	});
	console.log('rendering took', new Date().getTime() - startedAt.getTime(), 'ms');
	if (window.onRender) {
		window.onRender(elements);
	}
};

const onChange = debounce(render, 20);

const scroller = new ScrollWindow(gunNode, { size, stickTo: 'top', onChange });

// Create the fixed set of hidden post elements.
const initList = () => {
	for (let index = 0; index < size; index++) {
		const $post = $('<div>')
			.addClass('post')
			.attr('id', 'post' + index)
			.css({ visibility: 'hidden' });
		$post.append($('<b>').attr('id', 'date' + index));
		$post.append($('<span>').attr('id', 'text' + index));
		$post.append(
			$('<img>')
				.attr('id', 'img' + index)
				.attr('height', 100)
				.attr('width', 100)
		);
		$('#container').append($post);
	}
};

// A picture URL that differs per post.
const _getCatImg = (seed) => {
	const url = 'https://source.unsplash.com/collection/139386/100x100/?sig=';
	return url + (seed % 999999);
};

// '120px' -> 120
const getNumFromStyle = (text) => Number(text.substring(0, text.length - 2));

// Move half a window of space between the paddings, so that the page does not jump.
const adjustPaddings = (isScrollDown) => {
	const container = document.getElementById('container');
	const currentPaddingTop = getNumFromStyle(container.style.paddingTop);
	const currentPaddingBottom = getNumFromStyle(container.style.paddingBottom);
	const remPaddingsVal = 198 * (size / 2); // TODO: calculate actual element heights
	if (isScrollDown) {
		container.style.paddingTop = currentPaddingTop + remPaddingsVal + 'px';
		container.style.paddingBottom =
			currentPaddingBottom === 0 ? '0px' : currentPaddingBottom - remPaddingsVal + 'px';
	} else {
		container.style.paddingBottom = currentPaddingBottom + remPaddingsVal + 'px';
		if (currentPaddingTop === 0) {
			$(window).scrollTop($('#post0').offset().top + remPaddingsVal);
		} else {
			container.style.paddingTop = currentPaddingTop - remPaddingsVal + 'px';
		}
	}
};

// First element came into view: load newer posts if the user scrolls up.
const topSentCallback = (entry) => {
	document.getElementById('container');

	const currentY = entry.boundingClientRect.top;
	const currentRatio = entry.intersectionRatio;
	const isIntersecting = entry.isIntersecting;

	// conditional check for Scrolling up
	if (
		currentY > topSentinelPreviousY &&
		isIntersecting &&
		currentRatio >= topSentinelPreviousRatio &&
		scroller.center !== previousUpIndex && // stop if no new results were received
		scroller.opts.stickTo !== 'top'
	) {
		previousUpIndex = scroller.center;
		adjustPaddings(false);
		scroller.up(size / 2);
	}
	topSentinelPreviousY = currentY;
	topSentinelPreviousRatio = currentRatio;
};

// Last element came into view: load older posts if the user scrolls down.
const botSentCallback = (entry) => {
	const currentY = entry.boundingClientRect.top;
	const currentRatio = entry.intersectionRatio;
	const isIntersecting = entry.isIntersecting;

	// conditional check for Scrolling down
	if (
		currentY < bottomSentinelPreviousY &&
		currentRatio > bottomSentinelPreviousRatio &&
		isIntersecting &&
		scroller.center !== previousDownIndex && // stop if no new results were received
		scroller.opts.stickTo !== 'bottom'
	) {
		previousDownIndex = scroller.center;
		adjustPaddings(true);
		scroller.down(size / 2);
	}
	bottomSentinelPreviousY = currentY;
	bottomSentinelPreviousRatio = currentRatio;
};

const initIntersectionObserver = () => {
	const options = {};

	const callback = (entries) => {
		entries.forEach((entry) => {
			if (entry.target.id === 'post0') {
				topSentCallback(entry);
			} else if (entry.target.id === `post${size - 1}`) {
				botSentCallback(entry);
			}
		});
	};

	// TODO: It's possible to quickly scroll past the sentinels without them firing. Top and bottom sentinels should extend to page top & bottom?
	const observer = new IntersectionObserver(callback, options);
	observer.observe(document.querySelector('#post0'));
	observer.observe(document.querySelector(`#post${size - 1}`));
};

initList(size);
initIntersectionObserver();

$('#top').click(() => {
	scroller.top();
	$('#container').css({ 'padding-top': 0, 'padding-bottom': 0 });
	$(document.body).animate({ scrollTop: 0 }, 500);
});
$('#bottom').click(() => {
	scroller.bottom();
	$('#container').css({ 'padding-top': 0, 'padding-bottom': 0 });
	$(document.body).animate({ scrollTop: $('#container').height() }, 500);
});

// Create test posts, one per day, starting about 40 years after 1970.
$('#generate').submit((event) => {
	event.preventDefault();
	const day = 24 * 60 * 60 * 1000;
	const year = 365 * day;
	const count = Number($('#number').val());
	for (let i = 0; i < count; i++) {
		const date = new Date(40 * year + i * day).toISOString();
		gunNode.get(date).put({ text: 'Hello world!', date: date });
	}
});
