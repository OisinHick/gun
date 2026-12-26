import { GunHookMessagePut, GunUser, IGunOnEvent, ISEAPair } from '..';

export type GunHookCallbackAuth = (
  user: {
    /** ~publicKeyOfUser */
    soul: string;
    /** ~publicKeyOfUser */
    get: string;
    put: GunUser;
    sea: ISEAPair;
  },
  message: GunHookMessagePut,
  event: IGunOnEvent
) => void;
