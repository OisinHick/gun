// ScrollWindow: a moving window over a large, sorted GUN table, for infinite scrolling.
// It remembers every item it has received, because they can arrive in any order.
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
		this.items = new Map(); // all items received so far
		this.sortedKeys = []; // their keys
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
					// map() also reports the fields of an item when they change; those are not items.
					if (message.$._.back === this.node._) {
						this._setItem(key, value);
					}
				});
		};

		if (this.center) {
			subscribe({ '>': this.center, '<': '\uffff' });
			subscribe({ '<': this.center, '>': '', '-': true });
		} else {
			subscribe({ '<': '\uffff', '>': '', '-': this.opts.stickTo === 'top' });
		}
	}

	// Index of `key` in sortedKeys, or where it belongs.
	_indexOf(key) {
		let low = 0;
		let high = this.sortedKeys.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.sortedKeys[middle] < key) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		return low;
	}

	// Index of the first item in the window.
	_getStart() {
		const last = Math.max(this.sortedKeys.length - this.opts.size, 0);
		if (this.opts.stickTo === 'top') {
			return last;
		}
		if (this.opts.stickTo === 'bottom' || !this.center) {
			return 0;
		}
		return Math.min(Math.max(this._indexOf(this.center) - Math.floor(this.opts.size / 2), 0), last);
	}

	_getKeys() {
		const start = this._getStart();
		return this.sortedKeys.slice(start, start + this.opts.size);
	}

	// Move the center by `count` items (default: half a window) and return its key.
	_upOrDown(count, up) {
		const half = Math.floor(this.opts.size / 2);
		const middle = this._getStart() + half;
		const index = middle + (up ? 1 : -1) * (count || half);
		this.opts.stickTo = null;
		const center = this.sortedKeys[Math.max(Math.min(index, this.sortedKeys.length - 1), 0)];
		if (this.center !== center) {
			this.center = center;
			this.updateSubscriptions();
			this._changed();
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
		this._changed();
	}

	top() {
		this._topOrBottom(true);
	}

	bottom() {
		this._topOrBottom(false);
	}

	// Add, replace or (null) remove an item. Reports a change only when it is in the window.
	_setItem(key, value) {
		const isKnown = this.items.has(key);
		if (isKnown ? this.items.get(key) === value : !value) {
			return;
		}
		const wasShown = isKnown && this._getKeys().includes(key);
		if (!value) {
			this.items.delete(key);
			this.sortedKeys.splice(this._indexOf(key), 1);
		} else {
			this.items.set(key, value);
			if (!isKnown) {
				this.sortedKeys.splice(this._indexOf(key), 0, key);
			}
		}
		if (wasShown || this._getKeys().includes(key)) {
			this._changed();
		}
	}

	_changed() {
		if (this.opts.onChange) {
			this.opts.onChange([...this.getElements().values()]);
		}
	}

	// The items in the window, sorted by key.
	getElements() {
		return new Map(this._getKeys().map((key) => [key, this.items.get(key)]));
	}
}
