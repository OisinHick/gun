import StorageService from './storageService';

// Storage for GUN: lib/radisk keeps the data in a number of text files, and each file is a row in SQLite.
// Pass it to Gun() as the option `store`.
export function gunStore(storage: StorageService) {
  return {
    put(file: string, data: string, done: (err?: unknown, ok?: number) => void) {
      storage.run('INSERT OR REPLACE INTO gun_nodes (key, value, timestamp) VALUES (?, ?, ?)', [file, data, Date.now()]).then(
        () => done(undefined, 1),
        (err) => done(err),
      );
    },
    get(file: string, done: (err?: unknown, data?: string) => void) {
      storage.query('SELECT value FROM gun_nodes WHERE key = ?', [file]).then(
        (result) => done(undefined, result.values?.[0]?.value),
        (err) => done(err),
      );
    },
  };
}
