import { BehaviorSubject } from 'rxjs';
import { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { ISQLiteService } from './sqliteService';
import { IDbVersionService } from './dbVersionService';

export interface IStorageService {
  initializeDatabase(): Promise<void>;

  query(sql: string, params?: any[]): Promise<any>;
  run(sql: string, params?: any[]): Promise<any>;
  execute(sql: string): Promise<any>;
}

class StorageService implements IStorageService {
  versionUpgrades = [
    {
      toVersion: 1,
      statements: [
        `CREATE TABLE IF NOT EXISTS network_peers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT UNIQUE,
          is_enabled INTEGER DEFAULT 0,
          note TEXT DEFAULT ''
        );`,

        `CREATE TABLE IF NOT EXISTS gun_nodes (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL,
          timestamp INTEGER DEFAULT (strftime('%s', 'now'))
        );`,
      ],
    },
  ];

  loadToVersion = 1;
  db!: SQLiteDBConnection;
  database: string = 'gundb';
  sqliteServ!: ISQLiteService;
  dbVerServ!: IDbVersionService;
  isInitCompleted = new BehaviorSubject(false);
  platform!: string;
  private isInitialized = false;

  constructor(sqliteService: ISQLiteService, dbVersionService: IDbVersionService) {
    this.sqliteServ = sqliteService;
    this.dbVerServ = dbVersionService;
    this.platform = sqliteService.getPlatform();
  }

  async initializeDatabase(): Promise<void> {
    if (this.isInitialized) {
      console.log('Database is already initialized');
      return;
    }

    try {
      console.log('Initializing database:', this.database);
      await this.sqliteServ.addUpgradeStatement({
        database: this.database,
        upgrade: this.versionUpgrades,
      });
      console.log('Upgrade statements added');

      this.db = await this.sqliteServ.openDatabase(this.database, this.loadToVersion, false);
      console.log('Database opened, target version:', this.loadToVersion);

      const currentVersionResult = await this.db.getVersion();
      const currentVersion: number = currentVersionResult.version ?? 0;
      console.log('Current database version:', currentVersion);

      for (const upgrade of this.versionUpgrades) {
        console.log(`Upgrading to version ${upgrade.toVersion}`);
        for (const stmt of upgrade.statements) {
          try {
            await this.db.execute(stmt);
            console.log('Statement done:', stmt);
          } catch (err) {
            console.error('Statement failed:', stmt, err);
            throw err;
          }
        }
      }
      this.dbVerServ.setDbVersion(this.database, this.loadToVersion);
      console.log('Database version set to:', this.loadToVersion);

      if (this.platform === 'web') {
        try {
          await this.sqliteServ.saveToStore(this.database);
          console.log('Database saved to the web store');
        } catch (err) {
          console.warn('Could not save to the web store (not fatal):', err);
        }
      }

      const tablesAfter = await this.db.query("SELECT name FROM sqlite_master WHERE type='table'");
      console.log('Tables:', tablesAfter.values);
      this.isInitCompleted.next(true);
      this.isInitialized = true;
      console.log('SQLite database initialized');
    } catch (error: any) {
      console.error(`storageService.initializeDatabase: ${error.message || error}`, error);
      throw new Error(`storageService.initializeDatabase: ${error.message || error}`);
    }
  }
  async query(sql: string, params: any[] = []): Promise<any> {
    try {
      return await this.db.query(sql, params);
    } catch (err) {
      console.error(`Query ${sql} failed:`, err);
      throw err;
    }
  }

  // One at a time: SQLite cannot start a transaction while another one is open.
  private lastRun: Promise<any> = Promise.resolve();

  async run(sql: string, params: any[] = []): Promise<any> {
    const result = this.lastRun.then(async () => {
      const changes = await this.db.run(sql, params);
      if (this.platform === 'web') {
        await this.sqliteServ.saveToStore(this.database); // the web version only lives in memory
      }
      return changes;
    });
    this.lastRun = result.catch(() => {});
    try {
      return await result;
    } catch (err) {
      console.error(`Statement ${sql} failed:`, err);
      throw err;
    }
  }

  async execute(sql: string): Promise<any> {
    try {
      return await this.db.execute(sql);
    } catch (err) {
      console.error(`Statement ${sql} failed:`, err);
      throw err;
    }
  }
}

export default StorageService;
