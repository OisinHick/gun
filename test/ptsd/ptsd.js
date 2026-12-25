// Browser UI for running and comparing benchmarks with Benchmark.js (used by ptsd.html and radix.html).
// Needs jQuery and benchmark.js on the page; exports the global `stool`:
//   add(title, code), setup(code), run(), abort(), clear(), share(), parse(gistId), text(code)
// Case code is edited in text areas, so it is handled as source text rather than as functions.
(function () {
	let suite;
	const console = window.console || {
		log: function (message) {
			alert(message);
		}
	};
	const stool = {};

	// Stops the running suite and marks unfinished rows as aborted.
	function abort() {
		if (!suite || (suite && !suite.running)) {
			return;
		}

		suite.abort();
		$('.result').each(function () {
			if ($(this).is('.running')) {
				$(this).text('aborted');
			}
		});
		return stool;
	}
	stool.abort = abort;

	// Aborts any run and resets the results.
	function clear() {
		if (suite && suite.running) {
			abort();
		}

		$('.results').each(function () {
			$(this).text('').removeClass('running');
		});
		return stool;
	}
	stool.clear = clear;

	// Benchmarks every row on the page, using the "common" field as shared setup code.
	function run() {
		abort();

		const titles = $('.title');
		const cases = $('.case');
		const results = $('.result');
		const common = $('#common');

		suite = new Benchmark.Suite();
		suite.on('complete', () => {
			$('body').removeClass('running');
		});

		$('body').addClass('running');

		results.each(function (i) {
			const result = $(this).addClass('running').text('queued');
			suite.add(titles[i].value, cases[i].value, {
				setup: common.val(),
				onError: function (errorEvent, secondArg, thirdArg) {
					console.log(errorEvent.message.message);
				},
				onCycle: (function (resultCell) {
					return function (event) {
						if (event.target.aborted) {
							return;
						}
						resultCell.text(Math.round(event.target.hz).toLocaleString() + ' ops/sec');
					};
				})(result),
				onComplete: (function (resultCell) {
					return function (event) {
						if (event.target.aborted) {
							return;
						}
						resultCell.text(Math.round(event.target.hz).toLocaleString() + ' ops/sec');
						resultCell.removeClass('running');
					};
				})(result)
			});
		});

		suite.run({ async: true });
		return stool;
	}
	stool.run = run;

	// Adds a benchmark row. With `code` (a function or source text) it returns `stool` for chaining; without it,
	// the empty jQuery row.
	function add(title, code) {
		const html =
			'<td><button class="remove" tabindex="-1">Remove</button></td><td class="inputs"><input type="text" class="title input" placeholder="Label"><textarea rows="6" class="case input" placeholder="Code"></textarea></td><td class="result"></td>';
		const suiteTable = $('#suite');
		const row = $('<tr>');
		row.html(html);
		row.find('.remove')[0].onclick = (function (row) {
			return function () {
				row.remove();
				clear();
			};
		})(row);

		const inputs = row.find('.input').each(function () {
			this.onkeydown = function () {
				abort();
				const shareResult = $('#share-result').text('');
				shareResult.attr('href', '');
			};
		});
		if (code) {
			code = stool.text(code);
			row.find('.title').val(title);
			row.find('.case').val(code);
		}
		suiteTable.append(row);

		clear();

		return code ? stool : row;
	}
	stool.add = add;

	// Sets the shared setup code that runs before each benchmark.
	function setup(code) {
		const common = $('#common');
		common.val(stool.text(code));
		return stool;
	}
	stool.setup = setup;

	// Saves all cases as an anonymous public GitHub gist and shows a link that reloads them from its id.
	function share() {
		const body = {
			public: true,
			files: {}
		};

		const titles = document.getElementsByClassName('title');
		const cases = document.getElementsByClassName('case');
		const common = document.getElementById('common');

		for (let i = 0; i < cases.length; i++) {
			if (cases[i].value) {
				body.files[titles[i].value || '__empty' + i] = { content: cases[i].value };
			}
		}

		if (common.value) {
			body.files.__common = { content: common.value };
		}

		if (Object.keys(body.files).length == 0) {
			return;
		}

		const req = new XMLHttpRequest();
		req.open('post', 'https://api.github.com/gists', true);
		req.onload = function () {
			const result = JSON.parse(req.responseText);
			const shareResult = document.getElementById('share-result');
			const location = window.location.toString().replace(/#.*$/, '');
			shareResult.href = shareResult.innerText = location + '#' + result.id;
		};
		req.send(JSON.stringify(body));
		return stool;
	}
	stool.share = share;

	// Loads the cases of a gist, by id or from the URL hash. Returns false when there is no id to load.
	function parse(id) {
		if (!id && !window.location.hash.length) {
			return false;
		}

		id = id || window.location.hash.substring(1);
		const req = new XMLHttpRequest();
		req.open('get', 'https://api.github.com/gists/' + id, true);
		req.onload = function () {
			const result = JSON.parse(req.responseText);
			const files = result.files;
			for (const file in files) {
				if (file == '__common') {
					document.getElementById('common').value = files[file].content;
				} else {
					// BUG: add() returns a jQuery object, which has no getElementsByClassName, so this throws for every case.
					const row = add();
					row.getElementsByClassName('title')[0].value = file;
					row.getElementsByClassName('case')[0].value = files[file].content;
				}
			}
		};
		req.send();

		const shareResult = document.getElementById('share-result');
		shareResult.href = shareResult.innerText = window.location;

		return true;
	}
	stool.parse = parse;

	// Source text of a function body, or `code` itself when it already is text.
	// Works for `function () { ... }` and `() => { ... }`; the parameters must not contain a `{`.
	stool.text = function (code) {
		if (typeof code === 'function') {
			const source = code.toString();
			return source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'));
		} else {
			return code;
		}
	};

	document.getElementById('add').onclick = function () {
		add();
		return false;
	};
	document.getElementById('run').onclick = run;
	document.getElementById('abort').onclick = abort;
	document.getElementById('share').onclick = share;

	if (!parse()) {
	}
	window.stool = stool; // export
})();
