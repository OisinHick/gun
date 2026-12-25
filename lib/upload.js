// gun/lib/upload.js: jQuery plugin to read files that are dropped on an element or chosen in a file
// input. Load it with a <script> tag after jQuery.
//
//   $(element).upload(callback, input | {input, max})
//
// The files are read one after another; for each, callback({file, event, id}, upload) runs, where
// event.target.result is the content as a data URL and id the index. A file that cannot be read, or
// is larger than opt.max bytes, gives {err, file} instead. upload.shrink() can then resize images.
(function () {
	function upload(callback, opt) {
		const $element = $(this);
		callback = callback || function () {};
		opt = $.isPlainObject(opt) ? opt : { input: opt };
		$element
			.on('drop', (event) => {
				event.preventDefault();
				read(((event.originalEvent || event).dataTransfer || {}).files || [], 0);
			})
			.on('dragover', (event) => {
				event.preventDefault();
			});
		$(opt.input || $element).on('change', function (event) {
			const files = (event.target || this).files;
			if (files) {
				read(files, 0);
			}
		});
		// Lets the page pass files itself. It belongs to the last .upload() call.
		upload.drop = read;
		return this;

		// Read files[index], and then the rest.
		function read(files, index) {
			const file = files[index];
			if (!file) {
				return;
			}
			if (opt.max && file.size > opt.max) {
				callback({ err: 'File size is too large.', file }, upload);
				read(files, index + 1);
				return;
			}
			const reader = new FileReader();
			reader.onload = function (event) {
				callback({ file, event, id: index }, upload);
				read(files, index + 1);
			};
			reader.onerror = function () {
				callback({ err: 'File cannot be read.', file }, upload);
				read(files, index + 1);
			};
			reader.readAsDataURL(file);
		}
	}
	// Resizes an image and calls callback(source) with source.base64 set to the new data URL, or with
	// source.err. `source` is the object from the upload callback or a load event. It can also be an
	// image URL as text; then the callback gets the new data URL itself, or undefined when that failed.
	// The default is 1000 pixels wide with the same proportions; smaller data URLs are kept as they are.
	// (From Stack Overflow.)
	upload.shrink = function (source, callback, width, height) {
		callback = callback || function () {};
		if (!source || source.err) {
			return callback(source || { err: 'No file!' });
		}
		const url = ((source.event || source).target || source).result || source;
		if (typeof url !== 'string' || !url.split(';')[0].includes('image')) {
			return fail('Not an image!');
		}
		const image = new Image();
		image.crossOrigin = 'Anonymous';
		image.onerror = () => fail('Image cannot be loaded.');
		image.onload = function () {
			width = width || 1000;
			if (image.width < width && image.height < (height || Infinity) && url.slice(0, 5) === 'data:') {
				return done(url);
			}
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height || image.height * (width / image.width);
			canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
			done(canvas.toDataURL());
		};
		image.src = url;

		function done(base64) {
			if (typeof source === 'string') {
				return callback(base64);
			}
			source.base64 = base64;
			callback(source);
		}
		function fail(message) {
			if (typeof source === 'string') {
				return callback();
			}
			source.err = message;
			callback(source);
		}
	};
	$.fn.upload = upload;
})();
