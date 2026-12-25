import { GunUser, ISEAPair } from '..';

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
    | { err: string }
) => void;
