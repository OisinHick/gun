import { ISEAPair, Policy } from '.';

/**
 * Security, Encryption, and Authorization system used with GUN
 */
export interface ISEA {
  /** Last known error: a text, or an `Error` of the platform */
  err?: any;

  /**
   * When true, a function that fails rejects its promise and does not run its callback. Otherwise
   *  the callback and the promise get `undefined`
   */
  throw?: boolean;

  /** Settings and helpers that SEA uses itself */
  opt: any;

  /** Cryptographically secure random bytes. The result has `toString('base64' | 'hex' | 'utf8')` */
  random(length: number): any;

  /** The Buffer that SEA uses, mostly compatible with the one of Node.js */
  Buffer: any;

  /** Short id of a public key, in the style of PGPv4: 16 hexadecimal digits */
  keyid(pub: string): Promise<string>;

  /**
   * This gives you a Proof of Work (POW) / Hashing of Data
   *
   * @param data The data to be hashed, work to be performed on
   * @param pair (salt) You can pass pair of keys to use as salt.
   *  Salt will prevent others to pre-compute the work, so using
   *  your public key is not a good idea. If it is not specified, it
   *  will be random, which ruins your chance of ever being able to
   *  re-derive the work deterministically
   * @param callback function to executed upon execution of proof
   * @param options default: `{ name: 'PBKDF2', encode: 'base64' }`. With a `name` that starts with
   *  SHA the result is a plain hash, without salt. `length` is in bits
   * @returns a promise with a string - hash of data if successful,
   *  otherwise - undefined
   */
  work(
    data: any,
    pair?: Partial<ISEAPair> | string | null,
    callback?: ((data: string | undefined) => void) | null,
    options?: {
      name?: 'SHA-256' | 'SHA-384' | 'SHA-512' | 'SHA-1' | 'PBKDF2';
      encode?: 'base64' | 'utf8' | 'hex';
      salt?: any;
      hash?: string | { name: string };
      /** rounds of PBKDF2 */
      iterations?: number;
      length?: number;
    }
  ): Promise<string | undefined>;

  /**
   * This generates a cryptographically secure public/private key pair - be careful not to leak the private keys!
   * Note: API subject to change we may change the parameters to accept data and work, in addition to generation.
   * You will need this for most of SEA's API, see those method's examples.
   * The default cryptographic primitives for the asymmetric keys are ECDSA for signing and ECDH for encryption.
   *
   * @param options `pq: false` leaves out the post-quantum keys. `curve` is the kind of key: `'P-384'`
   * (the default), `'P-256'` (the only kind before 2027), or an algorithm of the platform such as `'Ed25519'`
   */
  pair(
    callback?: ((data: ISEAPair) => void) | null,
    options?: { pq?: boolean; curve?: string }
  ): Promise<ISEAPair>;
  pair(options: { pq?: boolean; curve?: string }): Promise<ISEAPair>;

  /**
   * Adds a signature to a message, for data that you want to
   *  prevent attackers tampering with. The default
   *  cryptographic primitive signs a SHA256 fingerprint of the
   *  data
   *
   * @param data the content that you want to prove is authorized
   * @param pair SEA pair
   * @param options `raw` gives the object `{m: message, s: signature}` instead of text
   * @returns the signed message. When it fails that is `undefined` (see `SEA.err`), which the type
   *  leaves out
   */
  sign(
    data: any,
    pair: { priv: string; pub: string },
    callback: ((signed: any) => void) | null | undefined,
    options: { raw: true | 1; encode?: string }
  ): Promise<{ m: any; s: string }>;
  sign(
    data: any,
    pair: { priv: string; pub: string },
    callback?: ((signed: any) => void) | null,
    options?: { raw?: boolean | 1; encode?: string }
  ): Promise<string>;

  /**
   * Do you want to allow others to write to parts of your own
   *  organization's graph without sharing your keypair with
   *  them? Then this feature is for you! With SEA.certify, you
   *  can create a cryptographically signed Certificate that
   *  gives other people write permission. A Certificate
   *  describes WHO has the right to write to your graph, WHERE
   *  they can write, and (pending security review) until WHEN.
   *  The Certificate should not be encrypted because it must be
   *  plain text so that it is interpretable by any and every
   *  peer and machine in the network, so every peer enforces
   *  the same security rules, whether it is a browser, phone,
   *  IoT device, or relay
   *
   * @see https://gun.eco/docs/SEA.certify
   *
   * @param who Who the certificate is for. These are the people you allow to
   *  write to your own graph
   * @param policy The rules of the Certificate
   * @param authority Certificate Authority or Certificate Issuer.
   *  This is your key pair
   * @param callback A callback function that runs with the Certificate, or
   *  with undefined if it could not be created (see `SEA.err`)
   * @returns the Certificate. When it fails that is `undefined`, which the type leaves out
   */
  certify(
    who: '*' | string | { pub: string } | (string | { pub: string })[],
    policy: Policy,
    authority: { priv: string; pub: string },
    callback?: ((certificate: string | undefined) => void) | null,
    options?: {
      /**
       * A timestamp (ie. `Date.now() + 10000` or `Gun.state() + 10000`)
       * to set the Certificate to expire in the future
       *
       * If `options.expiry` IS NOT SET, the Certificate is valid PERMANENTLY, and this is
       *  dangerous! The same goes for 0. Text must be a number, not a date
       */
      expiry?: number | string;
      /**
       * Path in your own graph, or soul, of a list of people that may not use the Certificate any more:
       *  the keys are their public keys, and the value `true` or `1` blocks. The list has to exist
       */
      block?: string | { read?: string | { '#': string }; write?: string | { '#': string } };
      /** give the Certificate as an object instead of text */
      raw?: boolean | 1;
    }
  ): Promise<string>;

  /**
   * Gets the data if and only if the message can be verified
   *  as coming from the person you expect
   *
   * @param message what comes from `.sign`, as text or as an object
   * @param pair from `.pair` or its public key text (`pair.pub`)
   *  `false` reads the data WITHOUT checking the signature
   * @returns the data if and only if the message can be
   *  verified as coming from the person you expect, otherwise `undefined`
   */
  verify<T extends unknown = any>(
    message: any,
    pair: string | { pub: string } | false,
    callback?: ((data: T | undefined) => void) | null,
    options?: { raw?: boolean | 1; encode?: string }
  ): Promise<T | undefined>;

  /**
   * Takes some data that you want to keep secret and encrypts
   *  it so nobody else can read it
   *
   * @param data the content that you want to encrypt
   * @param pair from `.pair` to use as a cypher to encrypt with
   */
  encrypt(
    data: any,
    pair: { epriv: string },
    callback?: ((encrypted: any) => void) | null,
    options?: { raw?: boolean | 1; encode?: string }
  ): Promise<string>;

  /**
   * Takes some data that you want to keep secret and encrypts
   *  it so nobody else can read it
   *
   * @param data the content that you want to encrypt
   * @param passphrase the passphrase you want to use as a cypher to encrypt with
   */
  encrypt(
    data: any,
    passphrase: string,
    callback?: ((encrypted: any) => void) | null,
    options?: { raw?: boolean | 1; encode?: string }
  ): Promise<string>;

  /**
   * Read the secret data, if and only if you are allowed to
   *
   * @param message what comes from `.encrypt`, as text or as an object
   * @param pair from `.pair` to decypher the message
   */
  decrypt<T extends unknown = any>(
    message: any,
    pair: { epriv: string },
    callback?: ((data: T | undefined) => void) | null,
    options?: { skipParse?: boolean; encode?: string }
  ): Promise<T | undefined>;

  /**
   * Read the secret data, if and only if you are allowed to
   *
   * @param message what comes from `.encrypt`, as text or as an object
   * @param passphrase the passphrase to decypher the message
   */
  decrypt<T extends unknown = any>(
    message: any,
    passphrase: string,
    callback?: ((data: T | undefined) => void) | null,
    options?: { skipParse?: boolean; encode?: string }
  ): Promise<T | undefined>;

  /**
   * Derive shared secret from other's pub and my epub/epriv
   *
   * @param key other's public encryption key
   * @param pair encryption key pair from `.pair`
   * @param callback A callback function that runs after a secret is created
   */
  secret(
    key: string | { epub: string },
    pair: { epriv: string; epub: string },
    callback?: ((secret: string | undefined) => void) | null
  ): Promise<string | undefined>;
}
