// Debugging aid that records GUN messages as text lines in a sequence-diagram syntax ("FROM->TO: ...").
// Idea by @rogowski. Loaded by a script tag in test/trace.html; defines the global `Trace`:
//   Trace.traces      the recorded lines
//   Trace.log(event, msg)  record one step
//   Trace.clean(value)     shorten a value for display

var Trace = function () {};
Trace.traces = [];
// Records a step from the previously logged event to `eventName`. `msg` is the GUN wire message, if any.
// The first call only remembers its event name, since an arrow needs two ends.
// Messages carrying `dam` (mesh protocol) are drawn to or from the 'GUN' participant.
// BUG: an array `msg` throws, because `keys` is read before it is assigned.
Trace.log = function (eventName, msg) {
	let keys;
	if (!msg) {
	}
	if (!Trace.loglastev) {
		Trace.loglastev = eventName || 'GET';
		return;
	}
	Trace.log.i = Trace.log.i ? ++Trace.log.i : 1;

	const idLabel = !msg || !msg['#'] ? '' : ('#' + msg['#']).slice(0, 4) + '';
	const damLabel = !msg || !msg.dam ? '' : 'dam:' + msg.dam;
	const replyLabel = !msg || !msg['@'] ? '' : ('@' + msg['@']).slice(0, 4) + '';
	const lSLabel = !msg || !msg.lS ? '' : 'lS:' + msg.lS;
	const peerIdLabel = !msg || !msg.id ? '' : 'id:' + msg.id;
	const ramLabel = !msg || !msg.ram ? '' : 'ram:' + msg.ram;
	const getLabel = !msg || !msg.get ? '' : ('get:' + Trace.clean(msg.get)).slice(0, 15) + '';
	const putLabel = !(typeof msg === 'object' && 'put' in msg)
		? ''
		: ('put:' + Trace.clean(msg && msg.put ? msg.put : '')).slice(0, 30) + '...';

	const loggedAt = Date.now();
	Trace.loglastevdt = Date.now();

	keys = Array.isArray(msg)
		? keys.sort().join(',')
		: typeof msg === 'object'
			? Object.keys(msg).sort().join(',')
			: 'this';

	if (damLabel) {
		if (msg['#']) {
			eventName = 'GUN';
		} else {
			Trace.loglastev = 'GUN';
		}
		Trace.traces.push(
			`${Trace.loglastev}->${eventName}: (${Trace.log.i})  {${keys}} ${getLabel} ${putLabel} ${idLabel} ${damLabel} ${ramLabel} ${peerIdLabel} ${replyLabel} ${lSLabel}`
		);
	} else {
		Trace.traces.push(
			Trace.loglastev + '->' + eventName + ': ' + Trace.log.i + ') ' + idLabel + ' ' + replyLabel
		);
	}

	Trace.loglastev = eventName;
	Trace.loglastevdt = loggedAt;
};
// Compact display form of a value: JSON without quotes and braces, at most 20 characters.
Trace.clean = function (value) {
	return JSON.stringify(typeof value === 'undefined' ? 'undef' : value || null)
		.replace(/"|\{|\}+/g, '')
		.slice(0, 20)
		.trim();
};
