// The globals that GUN and SEA expect, which React Native does not have.
import 'gun/lib/mobile'; // Buffer, TextEncoder and TextDecoder
import { install } from 'react-native-quick-crypto';

// Sets global.crypto. SEA needs a getRandomValues() that fills the array before it returns. Polyfills that
// ask a webview for random numbers do that later, and until then every key and salt is made of zeros.
install();
