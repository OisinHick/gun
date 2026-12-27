// Entry point of the app. setup.js must come first: SEA looks for `crypto` when it is loaded.
import './src/setup';
import { AppRegistry } from 'react-native';
import App from './src/App';
import { name } from './app.json';

AppRegistry.registerComponent(name, () => App);
