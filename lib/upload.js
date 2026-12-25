// gun/lib/upload.js: jQuery plugin to read files that are dropped on an element or chosen in a file
// input. Load it with a <script> tag after jQuery.
//
//   $(element).upload(callback, input | {input, max})
//
// The files are read one after another; for each, callback({file, event, id}, upload) runs, where
// event.target.result is the content as a data URL and id the index. Files larger than opt.max bytes
// give {err, file} instead. upload.shrink() can then resize images.
(function () {
	function upload(callback, opt) {
		const $element = $(this);
		callback = callback || function () {};
		opt = $.isPlainObject(opt) ? opt : { input: opt };
		$element
			.on('drop', (event) => {
				event.preventDefault();
				upload.drop(((event.originalEvent || event).dataTransfer || {}).files || [], 0);
			})
			.on('dragover', (event) => {
				event.preventDefault();
			});
		$(opt.input || $element).on('change', function (event) {
			event = (event.target || this || {}).files;
			if (!event) {
				return;
			}
			upload.drop(event, 0);
		});
		// Reads files[index] and then the rest. Shared by all elements: the last .upload() call wins.
		upload.drop = function (files, index) {
			if (opt.max && (files[index].fileSize > opt.max || files[index].size > opt.max)) {
				callback({ err: 'File size is too large.', file: files[index] }, upload);
				if (files[++index]) {
					upload.drop(files, index);
				}
				return false;
			}
			const reader = new FileReader();
			reader.onload = function (event) {
				callback({ file: files[index], event: event, id: index }, upload);
				if (files[++index]) {
					upload.drop(files, index);
				}
			};
			if (files[index]) {
				reader.readAsDataURL(files[index]);
			}
		};
		return this;
	}
	// Resizes an image and calls callback(source) with source.base64 set to the new data URL.
	// `source` is the object from the upload callback, a load event, or a data URL. The default is
	// 1000 pixels wide with the same proportions; smaller data URLs are kept as they are.
	// (From Stack Overflow.)
	upload.shrink = function (source, callback, width, height) {
		if (!source) {
			return callback && callback({ err: 'No file!' });
		}
		if (source.err) {
			return;
		}
		const file = ((source.event || source).target || source).result || source;
		const image = new Image();
		if (!((file || '').split(';')[0].indexOf('image') + 1)) {
			source.err = 'Not an image!';
			return callback(source);
		}
		image.crossOrigin = 'Anonymous';
		image.src = file;
		image.onload = function () {
			if (
				image.width < (width = width || 1000) &&
				image.height < (height || Infinity) &&
				file.slice(0, 5) == 'data:'
			) {
				source.base64 = file;
				return callback(source || file);
			}
			if (!height) {
				height = image.height * (width / image.width);
			}
			const canvas = document.createElement('canvas');
			const context = canvas.getContext('2d');
			canvas.width = width;
			canvas.height = height;
			context.drawImage(image, 0, 0, width, height);
			const base64 = (source.base64 = canvas.toDataURL());
			callback((source.base64 && source) || base64);
		};
	};
	$.fn.upload = upload;
})();
