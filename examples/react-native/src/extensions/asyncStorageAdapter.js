// Storage adapter: keeps GUN's data in React Native's AsyncStorage, one entry of JSON per node.
// Made for the GUN version in package.json (0.9), whose `put` messages hold a whole graph.
import Gun from 'gun/gun';
import { AsyncStorage } from 'react-native';

const read = (request, db) => {
	const id = request['#'];
	const soul = request.get['#'];
	const field = request.get['.'];

	AsyncStorage.getItem(soul || '', (err, text) => {
		let node = text ? JSON.parse(text) : null;
		if (node && field) {
			// Only this field, with its state. Nothing if the node does not have it.
			node = field in node ? Gun.state.to(node, field) : null;
		}
		db.on('in', { '@': id, put: node ? Gun.graph.node(node) : null, err });
	});
};

const write = (request, db) => {
	const id = request['#'];
	const graph = request.put;
	const entries = Object.keys(graph).map((soul) => [soul, JSON.stringify(graph[soul] || {})]);

	AsyncStorage.multiMerge(entries, (err) => {
		const failed = err && err.length !== 0;
		db.on('in', failed ? { '@': id, err } : { '@': id, ok: true });
	});
};

// Deletes everything. Returns a promise.
const reset = () => AsyncStorage.clear();

export default {
	read,
	write,
	reset
};
