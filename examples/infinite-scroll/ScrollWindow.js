// ScrollWindow: a moving window over a large, sorted GUN table, for infinite scrolling.
// Browser-only, loaded with a <script> tag; needs lexical search (range queries) in GUN.
//
// new ScrollWindow(gunNode, {size, stickTo, startAt, onChange})
//   size      number of items to keep (default 20)
//   stickTo   'top' follows the highest keys (default), 'bottom' the lowest
//   startAt   key to start at, instead of one of the ends
//   onChange  called with the items, sorted by key, after each change
// Methods: up(count), down(count), top(), bottom(), getElements().

const DEFAULT_OPTIONS = {
	size: 20,
	stickTo: 'top'
};

class ScrollWindow {
	constructor(gunNode, options = {}) {
		this.opts = Object.assign({}, DEFAULT_OPTIONS, options);
		this.elements = new Map();
		this.node = gunNode;
		this.center = this.opts.startAt;
		this.updateSubscriptions();
	}

	// Drop the old subscriptions and subscribe to the keys around `center`, or from one end.
	updateSubscriptions() {
		if (this.upSubscription) {
			this.upSubscription.off();
		}
		if (this.downSubscription) {
			this.downSubscription.off();
		}

		const subscribe = (params) => {
			this.node
				.get({ '.': params })
				.map()
				.on((value, key, message, event) => {
					if (params['-']) {
						this.downSubscription = event;
					} else {
						this.upSubscription = event;
					}
					this._addElement(key, value);
				});
		};

		if (this.center) {
			subscribe({ '>': this.center, '<': '\uffff' });
			subscribe({ '<': this.center, '>': '', '-': true });
		} else {
			subscribe({ '<': '\uffff', '>': '', '-': this.opts.stickTo === 'top' });
		}
	}

	_getSortedKeys() {
		this.sortedKeys = this.sortedKeys || [...this.elements.keys()].sort();
		return this.sortedKeys;
	}

	// Move the center by `count` items (default: half a window) and return its key.
	_upOrDown(count, up) {
		this.opts.stickTo = null;
		const keys = this._getSortedKeys();
		count = count || keys.length / 2;
		count = up ? count : -count;
		const half = Math.floor(keys.length / 2);
		const newMiddleIndex = Math.max(Math.min(half + count, keys.length - 1), 0);
		if (this.center !== keys[newMiddleIndex]) {
			this.center = keys[newMiddleIndex];
			this.updateSubscriptions();
		}
		return this.center;
	}

	up(count) {
		return this._upOrDown(count, true);
	}

	down(count) {
		return this._upOrDown(count, false);
	}

	// Go to one end and follow it.
	_topOrBottom(top) {
		this.opts.stickTo = top ? 'top' : 'bottom';
		this.center = null;
		this.updateSubscriptions();
	}

	top() {
		this._topOrBottom(true);
	}

	bottom() {
		this._topOrBottom(false);
	}

	// Add a new item if it belongs in the window, dropping one at the other end when it is full.
	_addElement(key, value) {
		if (!value || this.elements.has(key)) {
			return;
		}
		const add = () => {
			this.elements.set(key, value);
			this.sortedKeys = [...this.elements.keys()].sort();
			const sortedElements = this.sortedKeys.map((key) => this.elements.get(key));
			if (this.opts.onChange) {
				this.opts.onChange(sortedElements);
			}
		};
		const keys = this._getSortedKeys();
		if (keys.length < this.opts.size) {
			add();
		} else if (this.opts.stickTo === 'top' && key > keys[0]) {
			this.elements.delete(keys[0]);
			add();
		} else if (this.opts.stickTo === 'bottom' && key < keys[keys.length - 1]) {
			this.elements.delete(keys[keys.length - 1]);
			add();
		} else if (this.center) {
			if (keys.indexOf(this.center) < keys.length / 2) {
				if (key < keys[keys.length - 1]) {
					this.elements.delete(keys[keys.length - 1]);
					add();
				}
			} else if (key > keys[0]) {
				delete this.elements.delete(keys[0]);
				add();
			}
		}
	}

	getElements() {
		return this.elements;
	}
}
