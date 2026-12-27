// Webpack configuration for the GUN example: bundles src/app.js and src/index.html into public/.

const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

module.exports = {
	mode: 'development',

	devtool: 'source-map',

	entry: [path.resolve(__dirname, './src/app.js')],

	output: {
		path: path.resolve(__dirname, './public'),
		clean: true,
		filename: './app.js'
	},

	plugins: [
		new HtmlWebpackPlugin({
			filename: './index.html',
			template: './src/index.html',
			minify: false
		})
	]
};
