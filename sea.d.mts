// Types of sea.mjs, for `import SEA from 'gun/sea'` in ES modules.
import './sea.js'; // adds SEA to the types of GUN
import { ISEA } from './types/sea/ISEA.js';

declare const SEA: ISEA;
export default SEA;
