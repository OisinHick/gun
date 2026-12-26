// Types of index.mjs, for `import GUN from 'gun'` in ES modules.
export * from './types/gun/index.js';
export * from './types/sea/index.js';

import './index.js'; // the global types
import { IGun } from './types/gun/index.js';

declare const Gun: IGun;
export default Gun;
