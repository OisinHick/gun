import {
  GunCallbackUserAuth,
  GunCallbackUserCreate,
  OptionsUserAuth,
  ISEAPair,
  OptionsUserRecall,
  IGunInstanceRoot,
  GunSchema,
} from '..';

export interface IGunUserInstance<
  UNode extends Record<string, GunSchema> = any,
  UNodeInstance extends IGunUserInstance<
    UNode,
    UNodeInstance,
    TNode,
    TNodeInstanceRoot
  > = any,
  TNode extends Record<string, GunSchema> = any,
  TNodeInstanceRoot extends IGunInstanceRoot<TNode, any> = any
> extends IGunInstanceRoot<UNode, UNodeInstance> {
  /** Creates a new user and calls callback upon completion
   * @param alias Username or Alias which can be used to find a user
   * @param password Passphrase that will be extended with PBKDF2
   *  to make it a secure way to login
   * @param callback that is to be called upon creation of the user. Without it, the new user is
   *  logged in
   * @param options `already: true` allows an alias that exists already, `check: false` skips the
   *  checks of alias and password
   */
  create(
    alias: string,
    password: string,
    callback?: GunCallbackUserCreate,
    options?: { already?: boolean; check?: boolean }
  ): UNodeInstance;
  /** Creates a new user from an existing key pair, without a password
   * @param pair Object containing the key pair of the user
   */
  create(
    pair: ISEAPair,
    callback?: GunCallbackUserCreate,
    options?: { already?: boolean; check?: boolean }
  ): UNodeInstance;

  /** Authenticates a user, previously created via User.create
   * @param pair Object containing the key pair of the user
   * @param callback that is to be called upon authentication of the user
   * @param options Options for authentication
   */
  auth(
    pair: ISEAPair,
    callback?: GunCallbackUserAuth,
    options?: OptionsUserAuth
  ): UNodeInstance;
  /** Authenticates a user with a public key and a password
   * @param pair Object with the public key, without the private keys
   */
  auth(
    pair: { pub: string },
    password: string,
    callback?: GunCallbackUserAuth,
    options?: OptionsUserAuth
  ): UNodeInstance;
  /** Authenticates a user, previously created via User.create
   * @param alias Username or Alias which can be used to find a user
   * @param password Passphrase for the user
   * @param callback that is to be called upon authentication of the user
   * @param options Options for authentication
   */
  auth(
    alias: string,
    password: string,
    callback?: GunCallbackUserAuth,
    options?: OptionsUserAuth
  ): UNodeInstance;

  /** To check if you are currently logged in */
  is?: {
    alias: string | ISEAPair;
    /** public key for encryption */
    epub: string;
    /** public key */
    pub: string;
    /** public key for post-quantum encryption, if the pair has one */
    kpub?: string;
  };

  /** Log out currently authenticated user
   * @param options unused
   * @param callback called at once, after the keys are forgotten
   * @returns the chain it was called on
   */
  leave(callback: (ack: { ok: 0 }) => void): UNodeInstance;
  leave(options?: any, callback?: (ack: { ok: 0 }) => void): UNodeInstance;

  /** The key pair of the logged in user; every property is undefined when nobody is logged in */
  pair(): ISEAPair | undefined;

  /**
   * Writes null to all data of the account, then logs out. The public key and the alias stay
   * @deprecated will be moved to a module
   */
  delete(
    alias: string,
    password: string,
    callback?: (ack: { ok: 0; err?: undefined } | { err: string }) => void
  ): Promise<UNodeInstance>;

  /**
   * Resolves with the context of the logged in user, rejects with `{err}` when nobody is logged in
   * @deprecated check `user.is` instead
   */
  alive(): Promise<{ is?: any; sea: ISEAPair; [key: string]: any }>;

  /**
   * Saves a users credentials in sessionStorage of the browser.
   * As long as the tab of your app is not closed the user stays
   * logged in, even through page refreshes and reloads */
  recall(
    options: OptionsUserRecall,
    callback?: GunCallbackUserAuth
  ): UNodeInstance;
}
