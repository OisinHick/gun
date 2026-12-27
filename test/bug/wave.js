// lib/wave.js with a stand-in for Tone.js and a clock of its own. All of these fail on the code before.
// Run with `npx mocha --exit test/bug/wave.js`.
const expect = require('../expect');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../../lib/wave.js'), 'utf8');

describe('wave.js', () => {
	const LOADING = 500; // milliseconds for the sounds of an instrument
	let window;
	let timers;
	let now;
	let notes; // [note, seconds]
	let errors;

	class Sound {
		constructor() {
			this.pan = {};
			this.frequency = { linearRampTo() {} };
		}
		connect() {}
		toMaster() {}
		set() {}
		triggerAttackRelease(note, seconds) {
			notes.push([note, seconds]);
		}
	}
	class Sampler extends Sound {
		constructor(files, { onload }) {
			super();
			window.setTimeout(onload, LOADING);
		}
	}
	// Run the timers of the next `ms` milliseconds.
	function wait(ms) {
		const end = now + ms;
		for (;;) {
			timers.sort((a, b) => a.time - b.time);
			if (!timers.length || timers[0].time > end) {
				now = end;
				return;
			}
			const timer = timers.shift();
			now = timer.time;
			timer.run();
		}
	}
	beforeEach(() => {
		timers = [];
		now = 0;
		notes = [];
		errors = [];
		let script;
		const container = { appendChild: (element) => (script = element) };
		window = {
			Tone: { Filter: Sound, Distortion: Sound, Panner: Sound, Sampler },
			console: { log() {}, error: (error) => errors.push(error) },
			document: { createElement: () => ({}), head: container },
			setTimeout(run, ms) {
				const timer = { run, time: now + (+ms || 0) };
				timers.push(timer);
				return timer;
			},
			clearTimeout: (timer) => (timers = timers.filter((other) => other !== timer))
		};
		window.window = window;
		vm.runInNewContext(source, window);
		script.onload();
	});
	const names = () => notes.map(([note]) => note).join(' ');

	it('holds a note for each = after it, and not for those after the next note', () => {
		wait(1000);
		window.wave('z=xc==').long(1).play();
		wait(9000);
		expect(notes).to.eql([
			['C3', 2],
			['D#3', 1],
			['F3', 3]
		]);
	});
	it('repeats a group as often as it says', () => {
		wait(1000);
		window.wave('z*1 x*2 (zx)*3').play();
		wait(9000);
		expect(names()).to.be('C3 D#3 D#3 C3 D#3 C3 D#3 C3 D#3');
	});
	it('plays what is asked for while the first instrument loads', () => {
		wait(100);
		window.wave(':piano:zx').play();
		wait(300);
		window.wave(':piano:xc').play();
		wait(9000);
		expect(names()).to.be('D#3 F3');
	});
	it('stops the old text when another one starts within a beat', () => {
		wait(1000);
		window.wave('zzzzzz').long(1).play();
		wait(1500);
		notes = [];
		window.music.stop();
		window.wave('xxx').long(1).play();
		wait(9000);
		expect(names()).to.be('D#3 D#3 D#3');
	});
	it('does not apply a preset where it is defined', () => {
		wait(1000);
		window.music.play('{"name": "low", "root": "C2"}\nzz\n\n:low:z');
		wait(9000);
		expect(names()).to.be('C3 C3 C2');
	});
	it('goes on with the other tracks after a setting that is not valid', () => {
		wait(1000);
		window.music.play('{"instrument": "none"}\nzz');
		wait(9000);
		expect(names()).to.be('C3 C3');
		expect(errors).to.have.length(2); // when it is prepared, and when it plays
	});
});
