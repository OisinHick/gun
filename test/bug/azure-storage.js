// lib/azure.js must work as a RAD store. Azure itself is replaced by a container that keeps the blobs
// in memory and has the same methods as the ContainerClient of `@azure/storage-blob` version 12.
// Run with `npx mocha --exit test/bug/azure-storage.js`.
const expect = require('../expect');
const Gun = require('../..');
const Azure = require('../../lib/azure');

function fakeContainer() {
	const blobs = new Map();
	const container = {
		blobs,
		created: 0,
		uploads: 0,
		async createIfNotExists() {
			container.created++;
		},
		getBlockBlobClient(name) {
			return {
				async uploadData(buffer) {
					container.uploads++;
					await new Promise((resolve) => setTimeout(resolve, 5));
					if (container.failUploads) {
						throw new Error('upload refused');
					}
					blobs.set(name, Buffer.from(buffer));
				},
				async downloadToBuffer() {
					if (!blobs.has(name)) {
						throw Object.assign(new Error('The specified blob does not exist.'), {
							statusCode: 404,
							code: 'BlobNotFound'
						});
					}
					return blobs.get(name);
				},
				async deleteIfExists() {
					blobs.delete(name);
				}
			};
		},
		async *listBlobsFlat(options) {
			for (const name of [...blobs.keys()].sort()) {
				if (!options.prefix || name.indexOf(options.prefix) === 0) {
					yield { name };
				}
			}
		}
	};
	return container;
}
const call = (method, ...args) =>
	new Promise((resolve) => method(...args, (error, data) => resolve({ error, data })));
const list = (store) =>
	new Promise((resolve) => {
		const names = [];
		store.list((name, error) => {
			if (name === undefined) {
				return resolve({ names, error });
			}
			names.push(name);
		});
	});

describe('Azure Blob storage', function () {
	this.timeout(20 * 1000);

	it('puts, gets, lists and deletes files', async () => {
		const container = fakeContainer();
		const store = Azure({ rfs: false, azure: { containerClient: container, prefix: '/data/' } });
		container.blobs.set('other/file', Buffer.from('x'));
		container.blobs.set('data/deeper/file', Buffer.from('x'));

		expect((await call(store.get, 'a')).data).to.be(undefined);
		expect((await call(store.put, 'a', 'one')).error).to.not.be.ok();
		expect((await call(store.put, 'b', 'two')).data).to.be('azure');
		expect(container.created).to.be(1);
		expect(container.blobs.get('data/a').toString()).to.be('one');
		expect((await call(store.get, 'a')).data).to.be('one');
		expect((await list(store)).names).to.eql(['a', 'b']);
		expect((await call(store.del, 'a')).error).to.not.be.ok();
		expect((await call(store.get, 'a')).data).to.be(undefined);
		expect((await list(store)).names).to.eql(['b']);
	});

	it('refuses names that leave the folder', async () => {
		const store = Azure({ rfs: false, azure: { containerClient: fakeContainer() } });
		expect((await call(store.put, '../a', 'x')).error).to.be.ok();
		expect((await call(store.get, 'a/b')).error).to.be.ok();
	});

	it('answers a read from a write that is under way, and writes the last value only', async () => {
		const container = fakeContainer();
		const store = Azure({ rfs: false, azure: { containerClient: container } });
		const writes = [call(store.put, 'a', 'one'), call(store.put, 'a', 'two'), call(store.put, 'a', 'three')];
		expect((await call(store.get, 'a')).data).to.be('three');
		await Promise.all(writes);
		expect(container.uploads).to.be(2);
		expect(container.blobs.get('a').toString()).to.be('three');
	});

	it('refuses an account name that is not one of Azure', () => {
		const log = console.log;
		const said = [];
		console.log = (text) => said.push(text);
		let store;
		try {
			store = Azure({ file: 'badname', azure: { accountName: 'evil.example/x', accountKey: 'a2V5' } });
		} finally {
			console.log = log;
		}
		expect(store).to.be(undefined);
		expect(said.join(' ')).to.contain('account name');
	});

	it('reports errors of Azure', async () => {
		const container = fakeContainer();
		const store = Azure({ rfs: false, azure: { containerClient: container } });
		container.failUploads = true;
		expect((await call(store.put, 'a', 'one')).error).to.be.ok();
		container.listBlobsFlat = async function* () {
			throw new Error('list refused');
		};
		const log = Gun.log;
		Gun.log = function () {};
		const listed = await list(store);
		Gun.log = log;
		expect(listed.error).to.be.ok();
	});

	it('keeps the data of a GUN instance, and gives it to the next one', (done) => {
		const container = fakeContainer();
		const options = () => ({
			file: 'radatatest_azure',
			rfs: false,
			localStorage: false,
			axe: false,
			multicast: false,
			azure: { containerClient: container }
		});
		Gun(options())
			.get('azure')
			.get('hello')
			.put('world', (ack) => {
				expect(ack.err).to.not.be.ok();
				expect(container.blobs.size).to.be.above(0);
				Gun(options())
					.get('azure')
					.get('hello')
					.once((data) => {
						expect(data).to.be('world');
						done();
					});
			});
	});
});
