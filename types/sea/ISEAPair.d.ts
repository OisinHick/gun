export interface ISEAPair {
  /** private key for encryption */
  epriv: string;
  /** public key for encryption */
  epub: string;
  /** private key */
  priv: string;
  /** public key */
  pub: string;
  /** public key for post-quantum encryption, only with `lib/pq.js` */
  kpub?: string;
  /** private key for post-quantum encryption, only with `lib/pq.js` */
  kpriv?: string;
}
