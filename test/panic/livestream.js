// PANIC demo: Alice streams her camera through GUN with QVDev's GunStreamer (loaded from a CDN),
// and the other browsers show it. Alice needs a camera.
// Run with: mocha test/panic/livestream.js

const setup = require('./util/setup')({ relays: 1, browsers: 2 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const others = browsers.excluding(alice);

describe('Broadcast Video', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			$('body').append('<video id="video" width="100%" autoplay></video>');
			window.gun = Gun(test.props.config.relayURL);
		},
		{},
		['GunRecorder', 'GunStreamer', 'GunViewer', 'mediabuffer'].map(
			(name) => 'https://cdn.jsdelivr.net/gh/QVDev/GunStreamer/js/' + name + '.js'
		)
	);

	it('Stream', function () {
		return alice.run(
			function (test) {
				console.log('I AM ALICE');
				test.async();
				const stream = (window.stream = new GunStreamer({
					url: 'https://cdn.jsdelivr.net/gh/QVDev/GunStreamer/js/parser_worker.js',
					gun,
					streamId: 'livestream',
					dbRecord: 'streams'
				}));
				const record = (window.record = new GunRecorder({
					mimeType: 'video/webm; codecs="opus,vp8"',
					cameraOptions: {
						video: { width: 1280, height: 720, facingMode: 'environment', frameRate: 60 },
						audio: false
					},
					video_id: 'video',
					recordInterval: 1000, // how long each chunk?
					onRecordStateChange: function () {
						// a real page would update its play/pause buttons here
					},
					onDataAvailable: function (data) {
						stream.onDataAvailable(data);
					} // pass recorded data to streamer
				}));
				record.startCamera();
				$('#video').on('playing', function () {
					record.record();
					test.done();
				});
				console.log('start recording!');
			},
			{ acks: config.servers }
		);
	});

	it('View', function () {
		return others.run(
			function (test) {
				console.log('I AM A VIEWER!');
				test.async();
				const view = new GunViewer({
					// For audio + video this must be 'video/webm; codecs="opus,vp8"'.
					mimeType: 'video/webm; codecs="vp8"',
					streamerId: 'video',
					debug: true //For debug logs
				});
				$('#video').one('playing', function () {
					test.done();
				});
				gun.get('livestream').on(function (data) {
					view.onStreamerData(data);
				});
			},
			{ acks: config.servers }
		);
	});

	setup.finish();
});
