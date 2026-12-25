// React Native setup: import this before 'gun' to provide the globals that GUN and SEA expect.
// This is an ES module for the React Native bundler (Metro); it cannot be loaded with require() in Node.
// Your app must have the 'buffer' and 'text-encoding' packages installed.
import Buffer from 'buffer';
import { TextEncoder, TextDecoder } from 'text-encoding';
global.Buffer = global.Buffer || Buffer.Buffer;
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
