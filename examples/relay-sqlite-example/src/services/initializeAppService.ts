import { ISQLiteService } from '../services/sqliteService';
import { IStorageService } from '../services/storageService';

export interface IInitializeAppService {
  initializeApp(): Promise<boolean>;
}

class InitializeAppService implements IInitializeAppService {
  appInit = false;
  sqliteServ!: ISQLiteService;
  storageServ!: IStorageService;
  platform!: string;
  static platform: string;

  constructor(sqliteService: ISQLiteService, storageService: IStorageService) {
    this.sqliteServ = sqliteService;
    this.storageServ = storageService;
    this.platform = this.sqliteServ.getPlatform();
  }
  async initializeApp(): Promise<boolean> {
    if (!this.appInit) {
      try {
        console.log('Initializing the app');
        if (this.platform === 'web') {
          await this.sqliteServ.initWebStore();
          console.log('Web store initialized');
        }
        await this.storageServ.initializeDatabase();
        console.log('Database initialized');
        this.appInit = true;
        console.log('App initialized');
      } catch (error: any) {
        const msg = error.message ? error.message : error;
        console.error(`initializeAppError.initializeApp: ${msg}`, error);
        throw new Error(`initializeAppError.initializeApp: ${msg}`);
      }
    }
    return this.appInit;
  }
}
export default InitializeAppService;
