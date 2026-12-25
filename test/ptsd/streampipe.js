// Stress script: pipes 5000 generated JSON records through a stream into GUN and prints a running count.
// Run with `node test/ptsd/streampipe.js`.
const stream = require('stream');
const Gun = require('../../index');

// Random string of uppercase letters.
const randomString = (length) => {
	const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	let text = '';
	for (let i = 0; i < length; i++) {
		text += possible[Math.floor(Math.random() * possible.length)];
	}
	return text;
};

// Emits `total` newline-terminated JSON records: {id, name, description}.
class Generator extends stream.Readable {
	constructor(total) {
		super();

		this._n = total;
		this._i = 0;
	}

	_read() {
		if (this._i < this._n) {
			this.push(
				JSON.stringify({
					id: `${this._i}`,
					name: randomString(20),
					description: randomString(200)
				})
			);
			this.push('\n');
			this._i++;
		} else {
			this.push(null);
		}
	}
}

// Re-splits the incoming chunks into single lines.
class Line extends stream.Transform {
	constructor() {
		super();
		this.buff = '';
	}

	trySendLine() {
		let index = this.buff.indexOf(`\n`);

		while (index !== -1) {
			const line = this.buff.slice(0, index);
			this.buff = this.buff.slice(index + 1);

			this.push(line);

			index = this.buff.indexOf(`\n`);
		}
	}

	_transform(chunk, encoding, callback) {
		this.buff += chunk.toString();

		this.trySendLine();

		callback();
	}

	_flush(callback) {
		if (this.buff.length > 0) {
			this.push(this.buff);
		}
		callback();
	}
}

// Parses each line, stores it as a node, and links it into the 'items' set before passing the line on.
class Graph extends stream.Transform {
	constructor() {
		super();

		this.db = new Gun({
			localStorage: false
		});
		this.items = this.db.get('items');
	}

	_transform(chunk, encoding, callback) {
		const json = JSON.parse(chunk.toString());
		const item = this.db.get(json.id);

		item.put(
			{
				id: json.id,
				name: json.name,
				description: json.description
			},
			() => {
				this.items.set(item, () => {
					this.push(chunk);
					callback();
				});
			}
		);
	}
}

// Replaces each item with a running count, redrawn on one terminal line.
class Report extends stream.Transform {
	constructor() {
		super();
		this._count = 0;
	}

	_transform(chunk, encoding, callback) {
		this.push(`count: ${++this._count}\r`);
		callback();
	}
}

const generator = new Generator(5000);
const line = new Line();
const graph = new Graph();
const report = new Report();

// The open database keeps Node alive, so exit once everything has been stored.
report.on('end', () => {
	console.log();
	process.exit();
});
generator.pipe(line).pipe(graph).pipe(report).pipe(process.stdout);
