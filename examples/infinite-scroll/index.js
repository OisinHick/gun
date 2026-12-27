// Infinite scroll demo: shows a long list of posts from GUN with a fixed number of DOM elements.
// ScrollWindow keeps the posts around the current position. When the first or last element is reached
// that window moves on, while paddings keep the scroll position stable.
// Browser-only, loaded by index.html after jQuery, gun.js and ScrollWindow.js. It has no peers: the posts
// that you generate stay in this browser.
// window.onRender(elements), if set, is called after each render (used by the PANIC test).

const gun = new Gun();

const size = 20;
const gunNode = gun.get('posts');

// Return a function that runs `callback` once calls have stopped for `wait` ms.
function debounce(callback, wait) {
	let timeout;
	return function (...args) {
		clearTimeout(timeout);
		timeout = setTimeout(() => callback(...args), wait);
	};
}

// The center before the last move in each direction; when it did not change, there are no more posts.
let previousDownCenter = -1;
let previousUpCenter = -1;
// Set from a move until its posts are shown, or until none came for a second.
let isMoving = false;
let moveTimeout;

// Show the posts (oldest first in `elements`) in the fixed set of elements, newest on top.
const render = (elements) => {
	const startedAt = new Date();
	elements.reverse().forEach((data, index) => {
		const date = new Date(data.date);
		$('#date' + index).text(date.toLocaleDateString() + ' ' + date.toLocaleTimeString());
		$('#text' + index).text(data.text);
		$('#img' + index).attr('src', '');
		$('#img' + index).attr('src', getPicture(date.getTime()));
		$('#post' + index).css({ visibility: 'visible' });
	});
	console.log('rendering took', new Date().getTime() - startedAt.getTime(), 'ms');
	if (window.onRender) {
		window.onRender(elements);
	}
	endMove();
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
const getPicture = (seed) => {
	return 'https://picsum.photos/seed/' + (seed % 999999) + '/100/100';
};

// '120px' -> 120
const getNumFromStyle = (text) => Number(text.substring(0, text.length - 2));

// Move half a window of space between the paddings, so that the page does not jump.
const adjustPaddings = (isScrollDown) => {
	const container = document.getElementById('container');
	const currentPaddingTop = getNumFromStyle(container.style.paddingTop);
	const currentPaddingBottom = getNumFromStyle(container.style.paddingBottom);
	const remPaddingsVal = 198 * (size / 2); // a post is about 198 pixels high with the fonts of style.css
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

// Move the window when the user has scrolled to its first or last element, or past it. This checks where
// the elements are, not whether they just came into view, because fast scrolling can skip that moment.
const loadMore = () => {
	if (isMoving) {
		return;
	}
	const getBox = (index) => document.getElementById('post' + index).getBoundingClientRect();
	const { center, opts } = scroller;
	if (
		getBox(size - 1).top < window.innerHeight &&
		opts.stickTo !== 'bottom' &&
		center !== previousDownCenter
	) {
		previousDownCenter = center;
		previousUpCenter = -1;
		move(true);
	} else if (getBox(0).bottom > 0 && opts.stickTo !== 'top' && center !== previousUpCenter) {
		previousUpCenter = center;
		previousDownCenter = -1;
		move(false);
	}
};
const endMove = () => {
	clearTimeout(moveTimeout);
	isMoving = false;
	loadMore();
};
const move = (isScrollDown) => {
	isMoving = true;
	const previousCenter = scroller.center;
	const newCenter = isScrollDown ? scroller.down(size / 2) : scroller.up(size / 2);
	if (newCenter === previousCenter) {
		isMoving = false; // no more posts this way, so nothing will be rendered
		return;
	}
	moveTimeout = setTimeout(endMove, 1000);
	adjustPaddings(isScrollDown);
};

initList();
window.addEventListener('scroll', loadMore);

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
