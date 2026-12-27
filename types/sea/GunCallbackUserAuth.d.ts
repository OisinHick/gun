import { GunUser, ISEAPair } from '..';

/** With `change`, `ack` is the answer to saving the new password instead: `{ok}` or `{err}` */
export type GunCallbackUserAuth = (
  ack:
    | {
        ack?: number;
        /** ~publicKeyOfUser */
        soul: string;
        /** ~publicKeyOfUser */
        get: string;
        put: GunUser;
        sea: ISEAPair;
        err?: undefined;
      }
    | { err: string; /** another create() or auth() is still busy */ wait?: true }
) => void;
