import { IPolicy } from '.';

/** Paths that may be written, or `{read, write}`. Read permission is stored, but not enforced yet */
export type Policy = WritePolicy | { read?: WritePolicy; write?: WritePolicy };
type WritePolicy = string | IPolicy | (string | IPolicy)[];
