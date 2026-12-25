// Entry point that runs the main suite (test/common.js) under Node: `mocha test/abc.js`.
// It publishes `expect` as a global first, because common.js can also be loaded by a browser page.
var expect = (global.expect = require('./expect'));
require('./common');
