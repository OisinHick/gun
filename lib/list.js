// gun/lib/list.js: gun.list() adds .first() and .last() to a node, to build a linked list.
// Without arguments they return the chain of that end. With an item they save it as the new end,
// link the old end to it (`next` for last, `prev` for first), and return the list.
// The links go one way: items added with last() are found from the oldest on, by `next`, and those added
// with first() by `prev`. An item is not linked to the ones at the other end.
//
// WARNING: not transactional. Two peers that add an item at the same time can lose a link.
var Gun = Gun || require('../gun');

Gun.chain.list = function () {
	// Make sure this is a node: creates it, or merges nothing into an existing one.
	const gun = this.put({});
	gun.last = function (item, callback) {
		return arguments.length ? add('last', 'next', item, callback) : gun.get('last');
	};
	gun.first = function (item, callback) {
		return arguments.length ? add('first', 'prev', item, callback) : gun.get('first');
	};
	function add(end, link, item, callback) {
		const root = gun.back(-1);
		// The item gets its own soul; otherwise it would be merged into the old end.
		const added = Gun.is(item) ? item : root.get(String.random(24)).put(item);
		gun.get(end).once((oldItem) => {
			const oldSoul = oldItem && oldItem._ && oldItem._['#'];
			gun.get(end).put(added, oldSoul ? undefined : callback);
			if (oldSoul) {
				root.get(oldSoul).get(link).put(added, callback);
			}
		});
		return gun;
	}
	return gun;
};
