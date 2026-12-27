// gun/lib/wave.js: plays music from text (examples/wave.html, examples/docs.html).
//
// Browser-only, loaded with a <script> tag. It loads Tone.js and the sounds of the instruments from
// the internet, and plays what was asked for in the meantime when they are there. Defines two globals:
//
//   wave(text)     returns a sheet with .play() and .stop(), and settings that can be chained:
//                  blur(0 to 1), itch(0 to 1), pace(beats per minute), long(seconds per beat),
//                  vary(detune in cents), loud(decibels), balance(-1 left to 1 right)
//   music          music.play(text) and music.stop()
//
// The text has sections, separated by an empty line, that play one after the other. The lines of a
// section are tracks that play at the same time, one character for each beat:
//
//   a to z         a note: the rows of a QWERTY keyboard, the top row is the highest
//   [adg]          a chord
//   .              a rest
//   =              holds the note before it
//   *3             plays what is before it, up to a space, '(' or another '*', 3 times
//   # text         a comment, up to the end of the line
//   :name value:   a setting (see SETTINGS), such as :pace 200: or :scale minor:
//   :name:         a preset, such as :piano: or :minor: (see PRESETS)
//   {JSON}         several settings, {"pace": 200, "blur": 0.5}. With a "name" it defines a preset;
//                  a setting that is "*" gets the value, as in {"name": "soft", "blur": "*"} :soft 1:
//   & at the end of a line (the first one only) joins it with the next line
//
// Other characters mean nothing.
//
// Based on Music Makers: https://github.com/jussiry/musicmakers
(function () {
	const TONE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/tone/13.8.9/Tone.js';
	const SAMPLES_URL = 'https://nbrosowsky.github.io/tonejs-instruments/samples/';
	const MAX_LOWPASS = 10000; // Hz
	const MIN_LOWPASS = 200;
	const MAX_DISTORTION = 3;

	function has(object, key) {
		return Object.prototype.hasOwnProperty.call(object, key);
	}

	// NOTES

	const OCTAVE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
	// 'C0' to 'B8', a half step apart.
	const NOTES = [];
	for (let octave = 0; octave <= 8; octave++) {
		OCTAVE.forEach((name) => NOTES.push(name + octave));
	}
	// Half steps from each note of the scale to the next one, starting at the root.
	const SCALES = {
		pentatonic: [0, 3, 2, 2, 3],
		major: [0, 2, 2, 1, 2, 2, 2],
		minor: [0, 2, 1, 2, 2, 1, 2]
	};

	// INSTRUMENTS

	// Either `create`, or recorded samples: `notes` is the list of recorded notes, or their number from
	// `startNote` on, each `step` half steps apart, except those in `missing`.
	// One file that does not exist keeps the whole instrument from playing.
	const INSTRUMENTS = {
		'bass-electric': { startNote: 'C#2', notes: 8, step: 3 },
		cello: { startNote: 'C2', notes: 11, step: 2, missing: ['F#2', 'C4'] },
		'drum-electric': { create: createDrum },
		'guitar-acoustic': {
			startNote: 'D1',
			notes: 26,
			step: 2,
			missing: 'D1 E1 F#1 G#1 A#1 C2 E4 F#4 G#4 A#4 C5 D5 E5'.split(' ')
		},
		'guitar-electric': { startNote: 'F#2', notes: 15, step: 3 },
		piano: { startNote: 'A1', notes: 30, step: 2 },
		'synth-simple': { create: createSynth },
		xylophone: { notes: ['G4', 'C5', 'G5', 'C6', 'G6', 'C7'] }
	};

	// These return {instrument, output}: `output` is the end of its own chain of effects.
	function createDrum() {
		const distortion = new Tone.Distortion({ distortion: 0.1, oversample: '4x' });
		const reverb = new Tone.Freeverb(0.75, 1000);
		const gain = new Tone.Gain(0.5);
		const compressor = new Tone.Compressor({
			ratio: 12,
			threshold: -24,
			release: 0.05,
			attack: 0.003,
			knee: 1
		});
		const drum = new Tone.MembraneSynth({
			pitchDecay: 0.05,
			octaves: 4,
			envelope: {
				attack: 0.01,
				decay: 0.74,
				sustain: 0.71,
				release: 0.05,
				attackCurve: 'exponential'
			}
		});
		drum.chain(gain, distortion, reverb, compressor);
		return { instrument: drum, output: compressor };
	}
	function createSynth() {
		const synth = new Tone.PolySynth(12, Tone.Synth, {
			oscillator: { type: 'sine' },
			envelope: { attack: 0.005, decay: 0.1, sustain: 0.3, release: 1 }
		});
		return { instrument: synth, output: synth };
	}
	function createSampler(name) {
		const files = {};
		recordedNotes(INSTRUMENTS[name]).forEach((note) => {
			files[note] = note.replace('#', 's') + '.[mp3|ogg]';
		});
		set('instrumentsLoading', state.instrumentsLoading + 1);
		const sampler = new Tone.Sampler(files, {
			release: 1,
			baseUrl: SAMPLES_URL + name + '/',
			onload: () => set('instrumentsLoading', state.instrumentsLoading - 1)
		});
		return { instrument: sampler, output: sampler };
	}
	function recordedNotes({ startNote, notes, step, missing = [] }) {
		if (Array.isArray(notes)) {
			return notes;
		}
		const first = NOTES.indexOf(startNote);
		return NOTES.filter((note, index) => {
			const steps = index - first;
			return steps >= 0 && steps < notes * step && steps % step === 0 && !missing.includes(note);
		});
	}

	// STATE

	const SETTINGS = {
		itch: 0, // distortion
		blur: 0, // 1 leaves only the low frequencies
		instrument: 'guitar-electric',
		bpm: 400, // follows pace
		pace: 400, // beats per minute
		beatDelay: 150, // milliseconds per beat, follows bpm
		scale: 'pentatonic',
		root: 'C3', // the lowest note
		balance: 0, // -1 left to 1 right
		detune: 0, // cents
		volume: 0 // decibels
	};
	const state = Object.assign(
		{
			playing: false,
			sheet: '', // the text to play
			// true: a silent run through the sheet, which loads its instruments. 'done': waiting for them.
			preprocessing: undefined,
			instrumentsLoading: 0,
			pipeReady: false, // Tone.js is loaded, and the effects exist
			keyboardInd: 0 // index in KEYBOARDS
		},
		SETTINGS
	);
	const isValid = {
		scale: (value) => has(SCALES, value),
		instrument: (value) => has(INSTRUMENTS, value),
		root: (value) => NOTES.includes(value)
	};
	// What has to happen, in this order, when a value changes.
	const onChange = {
		itch: [updateFilters],
		blur: [updateFilters],
		balance: [updateBalance],
		pace: [() => set('bpm', state.pace)],
		bpm: [() => set('beatDelay', (1 / state.bpm) * 60 * 1000)],
		volume: [updateInstruments],
		detune: [updateInstruments],
		instrument: [prepareInstrument],
		pipeReady: [prepareInstrument, playWaiting],
		playing: [startPlaying],
		preprocessing: [playPrepared],
		instrumentsLoading: [playPrepared]
	};
	const changing = new Set();

	function set(name, value) {
		if (isValid[name] && !isValid[name](value)) {
			throw Error(`Illegal value (${name}: ${value})`);
		}
		if (state[name] === value) {
			return;
		}
		if (changing.has(name)) {
			throw Error(`Infinite loop: ${name} changes itself`);
		}
		state[name] = value;
		changing.add(name);
		try {
			(onChange[name] || []).forEach((update) => update());
		} finally {
			changing.delete(name);
		}
	}
	function setAll(settings) {
		Object.keys(settings).forEach((name) => set(name, settings[name]));
	}

	// SOUND

	// All instruments -> panner -> distortion -> lowpass -> speakers.
	let panner;
	let distortion;
	let lowpass;
	const players = {}; // instrument name -> its instances; each plays one note at a time

	function createPipe() {
		lowpass = new Tone.Filter(lowpassFrequency(), 'lowpass', -12);
		distortion = new Tone.Distortion(MAX_DISTORTION * state.itch);
		panner = new Tone.Panner();
		panner.connect(distortion);
		distortion.connect(lowpass);
		lowpass.toMaster();
		set('pipeReady', true);
	}
	function lowpassFrequency() {
		return MAX_LOWPASS - state.blur * (MAX_LOWPASS - MIN_LOWPASS);
	}
	function updateFilters() {
		if (lowpass) {
			distortion.distortion = MAX_DISTORTION * state.itch;
			lowpass.frequency.linearRampTo(lowpassFrequency(), 0);
		}
	}
	function updateBalance() {
		if (panner) {
			panner.pan.value = state.balance;
		}
	}
	function updateInstruments() {
		Object.keys(players).forEach((name) => players[name].forEach(tune));
	}
	function tune(instrument) {
		if (instrument.detune != null) {
			instrument.set('detune', state.detune);
		}
		if (instrument.volume != null) {
			instrument.set('volume', state.volume);
		}
	}
	function createInstrument(name) {
		const { create } = INSTRUMENTS[name];
		const { instrument, output } = create ? create() : createSampler(name);
		output.connect(panner);
		return instrument;
	}
	// Load the current instrument, if it is new.
	function prepareInstrument() {
		const name = state.instrument;
		if (state.pipeReady && !players[name]) {
			players[name] = [createInstrument(name)];
		}
	}
	// Another instance of an instrument. Samplers share their sounds.
	function addPlayer(name) {
		const first = players[name][0];
		const player = INSTRUMENTS[name].create
			? createInstrument(name)
			: Object.assign(Object.create(Object.getPrototypeOf(first)), first, { isPlaying: false });
		tune(player);
		players[name].push(player);
		return player;
	}

	// Play notes at the same time, for `beats` beats.
	function playNotes(notes, beats) {
		const name = state.instrument;
		const free = players[name].filter((player) => !player.isPlaying);
		while (free.length < notes.length) {
			free.push(addPlayer(name));
		}
		notes.forEach((note, index) => {
			const player = free[index];
			player.isPlaying = true;
			try {
				player.triggerAttackRelease(note, (beats * state.beatDelay) / 1000);
			} catch (error) {
				error.message = `Error in playing note ${note}, '${name}' probably not loaded yet`;
				console.error(error);
			}
			setTimeout(() => {
				player.isPlaying = false;
			});
		});
	}

	// KEYBOARD

	// Characters to notes. KEYBOARDS[state.keyboardInd] gives the half steps above the root.
	const KEYBOARDS = [qwerty, abc];
	const QWERTY_ROWS = ['zxcvbnm', 'asdfghjkl', 'qwertyuiop']; // an octave apart

	function noteOf(char) {
		const steps = KEYBOARDS[state.keyboardInd](char.toLowerCase());
		if (steps === undefined) {
			return;
		}
		const root = NOTES.indexOf(state.root);
		let index = root + steps;
		// Not higher than the instrument can play. NaN, for one without `step`, means no limit.
		const { notes, step } = INSTRUMENTS[state.instrument];
		const highest = root + notes * step;
		while (index > highest) {
			index -= 2 * OCTAVE.length;
		}
		return NOTES[index];
	}
	function qwerty(char) {
		const row = QWERTY_ROWS.findIndex((keys) => keys.includes(char));
		if (row >= 0) {
			return OCTAVE.length * row + scaleSteps(QWERTY_ROWS[row].indexOf(char));
		}
	}
	function abc(char) {
		if (char >= 'a' && char <= 'z') {
			return scaleSteps(char.charCodeAt(0) - 'a'.charCodeAt(0));
		}
	}
	// Half steps from the root to a note of the scale; 0 is the root.
	function scaleSteps(position) {
		const scale = SCALES[state.scale];
		const inOctave = scale.slice(0, (position % scale.length) + 1).reduce((sum, step) => sum + step);
		return OCTAVE.length * Math.floor(position / scale.length) + inOctave;
	}

	// PRESETS

	const PRESETS = {
		bass: { instrument: 'bass-electric' },
		cello: { instrument: 'cello' },
		guitar: { instrument: 'guitar-acoustic' },
		eguitar: { instrument: 'guitar-electric' },
		piano: { instrument: 'piano' },
		synth: { instrument: 'synth-simple' },
		xylophone: { instrument: 'xylophone' },
		pentatonic: { scale: 'pentatonic' },
		major: { scale: 'major' },
		minor: { scale: 'minor' }
	};
	let presets = new Map(); // of the current sheet
	const templates = new Map(); // presets with a "*"; these stay

	function resetPresets() {
		presets = new Map(Object.keys(PRESETS).map((name) => [name, PRESETS[name]]));
	}
	function wildcardOf(settings) {
		return Object.keys(settings).find((name) => settings[name] === '*');
	}
	function definePreset(name, settings) {
		(wildcardOf(settings) ? templates : presets).set(name, settings);
	}
	// Apply `:name:` or `:name value:`. Returns false if that is not possible.
	function usePreset(name, value) {
		let settings;
		if (value === undefined) {
			settings = presets.get(name);
		} else if (has(SETTINGS, name)) {
			settings = { [name]: value };
		} else if (templates.has(name)) {
			settings = Object.assign({}, templates.get(name));
			settings[wildcardOf(settings)] = isNaN(parseInt(value)) ? value : parseFloat(value);
		}
		if (!settings) {
			return false;
		}
		try {
			setAll(settings);
			return true;
		} catch (error) {
			return false; // a value that is not valid: the rest of the track is skipped
		}
	}

	// PARSER

	// '\u00a0' is a space that does not break.
	const GROUP_STARTS = ['(', ' ', '\u00a0', '*'];
	const SILENT = '.=}';

	// Returns a list of sections, each a list of tracks.
	function splitSections(text) {
		return String(text || '')
			.replace('&\n', '')
			.split(/\n{2,}/)
			.map((section) => section.split('\n').filter((track) => track))
			.filter((tracks) => tracks.length);
	}

	// Plays one beat of the song, and then the rest. `positions` has for each track of the section its
	// {index}, and once it has them: config (the settings of the track), skip (the rest means nothing),
	// repeat (how many times are left) and repeatStart.
	function playSong(song, sectionIndex, positions) {
		if (!state.playing) {
			return;
		}
		const tracks = song[sectionIndex];
		if (!tracks) {
			if (!state.preprocessing) {
				set('playing', false);
			}
			return;
		}
		positions = positions || tracks.map(() => ({ index: 0 }));
		const beat = { chord: null, played: false }; // shared by the tracks
		tracks.forEach((track, index) => {
			if (positions[index].config) {
				setAll(positions[index].config);
			} else {
				playTrack(track, positions[index], beat);
			}
		});
		if (!beat.played) {
			playSong(song, sectionIndex + 1);
		} else if (state.preprocessing) {
			playSong(song, sectionIndex, positions);
		} else {
			nextStep = setTimeout(() => playSong(song, sectionIndex, positions), state.beatDelay);
		}
	}

	// Reads a track up to the next note, chord or rest, and plays that.
	function playTrack(track, position, beat) {
		const char = track[position.index];
		if (!char || position.skip) {
			return;
		}
		if (char === '{') {
			readConfig(track, position);
			return;
		}
		if (char === '#') {
			position.skip = true;
			return;
		}
		if (char === ':') {
			if (!readPreset(track, position)) {
				position.skip = true;
			}
		} else if (char === '*') {
			readRepeat(track, position);
		} else {
			position.index++;
			const notes = readNotes(char, beat);
			if (notes) {
				if (!state.preprocessing) {
					playNotes(notes, countBeats(track, position.index));
				}
				beat.played = true;
				return;
			}
			if (SILENT.includes(char)) {
				beat.played = true;
				return;
			}
		}
		playTrack(track, position, beat);
	}

	// The notes to play now, if any. Those between brackets are collected in beat.chord.
	function readNotes(char, beat) {
		if (char === '[') {
			beat.chord = [];
			return;
		}
		if (char === ']') {
			const { chord } = beat;
			beat.chord = null;
			return chord && chord.length ? chord : undefined;
		}
		const note = noteOf(char);
		if (note && beat.chord) {
			beat.chord.push(note);
			return;
		}
		return note && [note];
	}

	// How many beats a note lasts; `index` is that of the character after it.
	function countBeats(track, index) {
		return 1 + /^=*/.exec(track.slice(index))[0].length;
	}

	// {JSON}: settings that are applied again at each beat, or the definition of a preset.
	function readConfig(track, position) {
		const end = track.indexOf('}', position.index);
		try {
			position.config = JSON.parse(track.slice(position.index, end < 0 ? undefined : end + 1));
			const { name } = position.config;
			if (name == null) {
				setAll(position.config);
			} else {
				delete position.config.name;
				definePreset(name, position.config);
				position.config = {}; // it applies where it is used, not here
			}
		} catch (error) {
			position.config = undefined;
			position.skip = true;
			console.error(error);
		}
	}

	// :name: or :name value:
	function readPreset(track, position) {
		const end = track.indexOf(':', position.index + 1);
		if (end < 0) {
			return false;
		}
		const [name, value] = track.slice(position.index + 1, end).split(' ');
		if (!usePreset(name, value)) {
			return false;
		}
		position.index = end + 1;
		return true;
	}

	// *3: go back to the start of the group until it has been played 3 times.
	function readRepeat(track, position) {
		if (position.repeat === undefined) {
			const times = parseInt(track.slice(position.index + 1));
			if (!(times > 1)) {
				position.index++; // not a number, or it has been played often enough
				return;
			}
			const before = track.slice(0, position.index);
			position.repeat = times - 1; // it has been played once already
			position.repeatStart = Math.max(...GROUP_STARTS.map((char) => before.lastIndexOf(char))) + 1;
			position.index = position.repeatStart;
			return;
		}
		position.repeat--;
		if (position.repeat > 0) {
			position.index = position.repeatStart;
		} else {
			position.repeat = undefined;
			position.index++;
		}
	}

	// PLAYER

	const waiting = []; // what to play when Tone.js is there
	let nextStep; // timer

	function play(text) {
		if (!state.pipeReady) {
			waiting.push(text);
			return;
		}
		state.sheet = text;
		if (state.playing && state.preprocessing) {
			startPlaying(); // the old text has not been heard yet: play this one in its place
		} else {
			set('playing', true);
		}
	}
	function stop() {
		set('playing', false);
	}
	function playWaiting() {
		setAll(SETTINGS);
		play(waiting.join('\n\n'));
	}
	// First run through the sheet without sound, to load its instruments.
	function startPlaying() {
		if (!state.playing) {
			return;
		}
		resetPresets();
		clearTimeout(nextStep); // of a text that was stopped a moment ago
		set('preprocessing', true);
		nextStep = setTimeout(() => {
			playSong(splitSections(state.sheet), 0);
			set('preprocessing', 'done');
		});
	}
	function playPrepared() {
		if (state.preprocessing === 'done' && state.instrumentsLoading === 0) {
			state.preprocessing = false;
			setAll(SETTINGS);
			playSong(splitSections(state.sheet), 0);
		}
	}

	resetPresets();
	const script = document.createElement('script');
	script.onload = createPipe;
	script.onerror = () => console.error('wave.js could not load ' + TONE_URL);
	script.src = TONE_URL;
	document.head.appendChild(script);

	// GLOBALS

	// Every setting is put before the text, so that it is there again each time it plays.
	const sheetMethods = {
		play() {
			play(this.sheet);
			return this;
		},
		stop() {
			stop();
			return this;
		},
		blur: setting('blur'),
		itch: setting('itch'),
		pace: setting('pace'),
		vary: setting('detune'),
		loud: setting('volume'),
		balance: setting('balance'),
		long(seconds) {
			return addSetting(this, 'beatDelay', seconds * 1000);
		}
	};
	function setting(name) {
		return function (value) {
			return addSetting(this, name, value);
		};
	}
	function addSetting(sheet, name, value) {
		sheet.sheet = `:${name} ${value}:` + sheet.sheet;
		return sheet;
	}
	window.wave = function (text) {
		setAll(SETTINGS);
		return Object.assign(Object.create(sheetMethods), { sheet: text });
	};
	window.music = { play, stop };
})();
