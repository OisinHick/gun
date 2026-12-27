// The GUN database of the app, stored on the device in AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Gun from 'gun';
import 'gun/sea';
import 'gun/lib/radix';
import 'gun/lib/radisk';
import 'gun/lib/store';
import asyncStore from 'gun/lib/ras';

// Add the address of a relay to share the data, for example 'https://relay.example.com/gun'. On the Android
// emulator http://10.0.2.2:8765/gun is a relay on your own computer.
const peers = [];

const gun = Gun({ peers, localStorage: false, store: asyncStore({ AsyncStorage }) });

export default gun;
