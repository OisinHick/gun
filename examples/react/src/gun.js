// One GUN instance for the whole app. It connects to /gun on the address of the page, see vite.config.js.

import Gun from 'gun';

export default Gun(location.origin + '/gun');
