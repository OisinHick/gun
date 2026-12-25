// gun/lib/fun.js: visual effect for the demos. Shows a <div class="joy"> for 0.8 seconds at every key
// press, touch or click, or at a random place if the event has no position. Style it with CSS.
// Load it with a <script> tag after jQuery. Also available as window.fun(event).
window.fun = function fun(event) {
	setTimeout(() => {
		event = event || {};
		const $img = $('<div class="joy"></div>')
			.css({
				position: 'fixed',
				width: 100,
				top: (event.y || event.clientY || Math.random() * $(window).height()) - 50,
				left: (event.x || event.clientX || event.pageX || Math.random() * $(window).width()) - 50,
				transform: 'rotate(' + Math.random() * 360 + 'deg)'
			})
			.appendTo('body');
		setTimeout(() => {
			$img.remove();
		}, 800);
	}, 10);
};
$(document).on('keyup', fun).on('touchstart', fun).on('mousedown', fun);
