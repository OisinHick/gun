// The demo app, with the crypto polyfill that SEA needs.

import React, { Component } from 'react';
import { View } from 'react-native';

import { Demo } from './Demo';

import PolyFillCrypto from './PolyFillCrypto';

export class App extends Component {
	render() {
		return (
			<View>
				<PolyFillCrypto />
				<Demo />
			</View>
		);
	}
}
