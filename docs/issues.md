# Open issues of amark/gun

All 273 issues that were open in [amark/gun](https://github.com/amark/gun/issues) on 27 December 2026 were checked against the code of this fork, most of them by running a test.

| Result | Issues |
|---|---|
| Fixed now | 21 |
| Documented | 8 |
| To decide | 1 |
| Known limit | 3 |
| Not reproduced | 9 |
| Works | 164 |
| Feature request | 44 |
| Not about this code | 23 |

## Fixed now

Real bugs that were fixed because of this check.

| Issue | Title | Result |
|---|---|---|
| [1330](https://github.com/amark/gun/issues/1330) | If you put data in a key with one gun instance, then change that data on another gun instance, the first instance will be unable to read the change | Two tabs no longer overwrite each other in localStorage. |
| [1315](https://github.com/amark/gun/issues/1315) | Bugs with "map([cb])" and following once / on | `map(callback)` gives items that are already loaded. |
| [1314](https://github.com/amark/gun/issues/1314) | Unable to remove listener created by .map() function | `off()` stops `map().once()`. |
| [1267](https://github.com/amark/gun/issues/1267) | LEX with Content-Addressing in user's graph | Content-addressed data in a user graph reaches other peers: the hash is compared with the signed value. |
| [1133](https://github.com/amark/gun/issues/1133) | ack.err is sometimes an empty object on a put() | Peers get a short text, and the relay logs the whole error. |
| [1011](https://github.com/amark/gun/issues/1011) | Reverse ordering doesn't work | `-` also works for data in memory. |
| [976](https://github.com/amark/gun/issues/976) | Confusing error when writing to other user's graph | When an own write to the graph of someone else is refused, the log says why. |
| [953](https://github.com/amark/gun/issues/953) | Gun in browser is losing events when watching a timeGraph node | `gun.time()` goes on when the minute or hour changes. Was a fault of this fork. |
| [912](https://github.com/amark/gun/issues/912) | user.create should be async, and it return { err: undefined } when user exist now | `await user.create()` and `await user.auth()` give the account, or undefined if that failed. |
| [804](https://github.com/amark/gun/issues/804) | SEA decrypts string as number | Text such as '4e2', '1.0' or a long id stays text, also when it was stored before. Text that looks exactly like JSON, such as '400' or 'true', still becomes a number or boolean; `skipParse` gives the text. |
| [780](https://github.com/amark/gun/issues/780) | With large(ish) dataset, map() only returns object stubs | Long lists are written without reading all items again, and `once().map()` no longer gives the list itself. |
| [692](https://github.com/amark/gun/issues/692) | Testing outside of browser | `Gun()` works with a global `window` in Node. |
| [685](https://github.com/amark/gun/issues/685) | Calling .off() directly after .once() results in incomplete data | `once(cb).off()` calls back, also from disk or a relay. |
| [541](https://github.com/amark/gun/issues/541) | .off() unsubscribes completely for session | Reads, writes and other listeners go on after `off()`. |
| [515](https://github.com/amark/gun/issues/515) | open() silent on scalar => {}, errors on scalar => {smth} | `open()` shows an object that replaces a plain value. |
| [418](https://github.com/amark/gun/issues/418) | Opening two local html files sequentially yields loss of data. (Bug with localStorage?) | `on()`, `load()` and `open()` see the other fields in localStorage. |
| [371](https://github.com/amark/gun/issues/371) | sync client data to empty server | A relay that comes back without its data gets the writes again from clients that listen to them. |
| [364](https://github.com/amark/gun/issues/364) | Deleting data causes the saving to no longer work on the same path | Same as 515. |
| [293](https://github.com/amark/gun/issues/293) | 0.5 .off causes read errors | Same as 541. |
| [278](https://github.com/amark/gun/issues/278) | 0.5: `.get` returns undefined if soul cursor is falsy | `get({})` logs a warning, and `once()` answers. |
| [70](https://github.com/amark/gun/issues/70) | Documentation | `peers` as an object connects. The wiki says what `back(0)` does. |

## Documented

GUN works as intended, but this was not written down.

| Issue | Title | Result |
|---|---|---|
| [1411](https://github.com/amark/gun/issues/1411) | webrtc room should not default to hash/path | WebRTC page of the wiki: `rtc.room`. |
| [993](https://github.com/amark/gun/issues/993) | RAD not working as expected | RAD page: use `map()` with LEX. |
| [849](https://github.com/amark/gun/issues/849) | RAD: No way to deterministically know when all read callbacks have completed | Radisk page: `info.more`. |
| [841](https://github.com/amark/gun/issues/841) | query rad:lex return all or one graph | RAD page: `%` counts bytes, not items. |
| [745](https://github.com/amark/gun/issues/745) | Saving Data as a Sub-Object under a Text/Primitive Value has Poorly Defined Behavior | API page: `put` over a plain value. |
| [696](https://github.com/amark/gun/issues/696) | How to force remote, or check remote is working? | API page: `hi` and `bye`. |
| [517](https://github.com/amark/gun/issues/517) | map() skips new entry if entry is an empty object | API page: `put({})` gives no event. |
| [421](https://github.com/amark/gun/issues/421) | Bugs with .put ack callbacks and .on events not firing | Same as 517. |

## To decide

For the owner.

| Issue | Title | Result |
|---|---|---|
| [1162](https://github.com/amark/gun/issues/1162) | Who to contact for security issues | `SECURITY.md` needs an address or form for reports. |

## Known limit

Real, and left as it is.

| Issue | Title | Result |
|---|---|---|
| [1346](https://github.com/amark/gun/issues/1346) | load() issue | `load()` answers after the default wait, which can be too early for a lot of data. Pass a longer `wait`. The wiki says so. |
| [997](https://github.com/amark/gun/issues/997) | Slow callbacks with no peers on a temporary Gun instance | GUN waits for a peer that may still connect. It cannot answer sooner by itself: it does not know which storage and network plugins there are, and would report writes as failed that they save. The option `lack` makes the wait shorter: with `lack: 200` the answer comes after 0.2 s. |
| [592](https://github.com/amark/gun/issues/592) | gun unable to handle writes in FOR / WHILE loops | Improved. The loop of the report (100,000 reads and writes at once) finishes with the default settings of Node, with about 3 GB of memory; with a limit of 3 GB or less it runs out. Plain writes in a loop kept far too much in memory, which is fixed. Write very large amounts in parts. |

## Not reproduced

Could not be tested here, or the issue does not say enough.

| Issue | Title | Result |
|---|---|---|
| [1297](https://github.com/amark/gun/issues/1297) | radix thowing error | The error text is only in a picture. |
| [1287](https://github.com/amark/gun/issues/1287) | Write data is slow on Android and IOS | Needs a phone. |
| [1230](https://github.com/amark/gun/issues/1230) | Data getting manipulated itself | No steps in the issue; nothing was lost in 15 rounds. |
| [1138](https://github.com/amark/gun/issues/1138) | React Native - iOS 15.0 | Needs iOS 15. The error is in another package, react-native-webview-crypto. |
| [1063](https://github.com/amark/gun/issues/1063) | A key is permanently broken | Needs the broken data folder. |
| [892](https://github.com/amark/gun/issues/892) | SEA.work(string, undefined, undefined, {name:'SHA-256'}) broken on Safari | Needs Safari. Right in Node, Chromium and Firefox. |
| [834](https://github.com/amark/gun/issues/834) | WebRTC createDataChannel() doesn't work on Safari | Needs Safari. Works in Chromium. |
| [620](https://github.com/amark/gun/issues/620) | GUN crashed in middle of IA demo ! | No stack trace. The error in its log no longer stops the process. |
| [618](https://github.com/amark/gun/issues/618) | Safari crashes when validating incoming SEA data. | Needs Safari. |

## Works

The reported fault is not there with the current code, or the documentation explains it now. Many were fixed earlier in this fork or in amark/gun.

| Issue | Title |
|---|---|
| [1401](https://github.com/amark/gun/issues/1401) | string length limit of 9135? unclear why .on does not fire |
| [1398](https://github.com/amark/gun/issues/1398) | Warning: No localStorage exists to persist data to! |
| [1378](https://github.com/amark/gun/issues/1378) | put events while offline never get synced |
| [1362](https://github.com/amark/gun/issues/1362) | [BUG] mapping values in gun.user does not work properly |
| [1360](https://github.com/amark/gun/issues/1360) | [BUG] Error when importing 'gun/lib/time.js' in nodejs |
| [1359](https://github.com/amark/gun/issues/1359) | Referencing nodes that hold only primitive values |
| [1352](https://github.com/amark/gun/issues/1352) | Gun not working with next.js 14.0.4 |
| [1350](https://github.com/amark/gun/issues/1350) | Once dosen't trigger most of the time, when messages are authenticated to an user. |
| [1338](https://github.com/amark/gun/issues/1338) | Silent Failure on Incorrect Certificate and Delayed put |
| [1329](https://github.com/amark/gun/issues/1329) | [RAD] I'm completely lost... |
| [1326](https://github.com/amark/gun/issues/1326) | [Doc] how can one find the root node of a given user? |
| [1320](https://github.com/amark/gun/issues/1320) | [Bug?] wrong key path in error message |
| [1319](https://github.com/amark/gun/issues/1319) | [Question] setting an empty object does not trigger any event handlers? |
| [1316](https://github.com/amark/gun/issues/1316) | If Gun will lose connection with super-peer, IT WILL NEVER RECONNECT! |
| [1301](https://github.com/amark/gun/issues/1301) | Put silently fails when SEA certificate uses an array |
| [1298](https://github.com/amark/gun/issues/1298) | GunHookCallbackAuth has the wrong type in Typescript def |
| [1294](https://github.com/amark/gun/issues/1294) | `put` ignores all nested variables if one of them is an empty object |
| [1291](https://github.com/amark/gun/issues/1291) | Gun ignores '/' at the end of soul policy |
| [1289](https://github.com/amark/gun/issues/1289) | setTimeout.each is not a function |
| [1279](https://github.com/amark/gun/issues/1279) | Dynamically Loading GUN Async Causes JSON/YSON Parse Errors |
| [1262](https://github.com/amark/gun/issues/1262) | Heroku 1-clicker problems with syncing user graph data |
| [1259](https://github.com/amark/gun/issues/1259) | Support for LEX's request chaining |
| [1253](https://github.com/amark/gun/issues/1253) | SEA.verify not accepting json signed by old versions |
| [1242](https://github.com/amark/gun/issues/1242) | gun.once in gun.on can an infinit loop on certain conditions |
| [1225](https://github.com/amark/gun/issues/1225) | callback on .set() doesn't fire |
| [1221](https://github.com/amark/gun/issues/1221) | Typescript: Ack.err not typed correctly |
| [1215](https://github.com/amark/gun/issues/1215) | Example basic/private.html error: Uncaught TypeError: Cannot read properties of undefined (reading 'User') |
| [1212](https://github.com/amark/gun/issues/1212) | replace .val to .once in jsbin of the docs/Graphs |
| [1209](https://github.com/amark/gun/issues/1209) | Buffer is not defined in ison.js when using Vite build tool |
| [1203](https://github.com/amark/gun/issues/1203) | Nodejs: gun.user().put(data) with escape character causes "Unverified data" |
| [1192](https://github.com/amark/gun/issues/1192) | .then() and promise crashing out |
| [1185](https://github.com/amark/gun/issues/1185) | [Bug] Authentication: Username alias issue |
| [1172](https://github.com/amark/gun/issues/1172) | When gun storage is disable gun doesnt trigger on events. |
| [1168](https://github.com/amark/gun/issues/1168) | Bug? When trying to send from nodejs client |
| [1165](https://github.com/amark/gun/issues/1165) | .put() from nodejs does not propagate data to all peers |
| [1152](https://github.com/amark/gun/issues/1152) | Specify absolute path in file parameter raise a stats error |
| [1150](https://github.com/amark/gun/issues/1150) | Gun Failed Silently When Doing Put |
| [1148](https://github.com/amark/gun/issues/1148) | String.random() is not secure |
| [1144](https://github.com/amark/gun/issues/1144) | SEA Certify does not work when more than 1 pub is supplied |
| [1143](https://github.com/amark/gun/issues/1143) | SEA Certificate with Blacklist make put silently fail, and callback not called |
| [1119](https://github.com/amark/gun/issues/1119) | strange behavior of gun.user().recall() |
| [1114](https://github.com/amark/gun/issues/1114) | Issue setting values in nested nodes in a Svelte Typescript project |
| [1103](https://github.com/amark/gun/issues/1103) | DAM JSON parse error SyntaxError: JSON Parse error: Unexpected identifier "object" |
| [1093](https://github.com/amark/gun/issues/1093) | Gun mutates cert object |
| [1090](https://github.com/amark/gun/issues/1090) | map().open() only returning one value |
| [1089](https://github.com/amark/gun/issues/1089) | No data replication between peers in same computer |
| [1082](https://github.com/amark/gun/issues/1082) | Setting options.uuid in constructor throws Error: Invalid graph! |
| [1070](https://github.com/amark/gun/issues/1070) | put() ack on deep path returns ENAMETOOLONG err from relay peer |
| [1068](https://github.com/amark/gun/issues/1068) | gun.user().get(a).get(b).get(c).put(d) occasionally fails |
| [1059](https://github.com/amark/gun/issues/1059) | [Bug][npm install] Instalation of gun fails using npm |
| [1056](https://github.com/amark/gun/issues/1056) | gun client sends unexpected get for full node |
| [1053](https://github.com/amark/gun/issues/1053) | Gun stops broadcasting data |
| [1051](https://github.com/amark/gun/issues/1051) | .get() chain broken with Lexical Query |
| [1048](https://github.com/amark/gun/issues/1048) | gun.put(data, cb, opt) should not mutate opt |
| [1042](https://github.com/amark/gun/issues/1042) | relay peers causing message hell |
| [1039](https://github.com/amark/gun/issues/1039) | gun.user().create(alias,pass,cb) doesn't call cb when connected to a peer |
| [1038](https://github.com/amark/gun/issues/1038) | user-registration issue with multiple connections |
| [1027](https://github.com/amark/gun/issues/1027) | Localstorage and radisk initial to false does not work |
| [1016](https://github.com/amark/gun/issues/1016) | DOMException: Failed to execute 'setItem' on 'Storage': Setting the value of 'gap/gun/' exceeded the quota. |
| [995](https://github.com/amark/gun/issues/995) | Error: ENOTDIR: not a directory, scandir 'gundata/data.json' .. |
| [988](https://github.com/amark/gun/issues/988) | nullified node causes once to never resolve on getting children |
| [987](https://github.com/amark/gun/issues/987) | empty object put breaks SEA |
| [986](https://github.com/amark/gun/issues/986) | critical: gun isnt backward compatible since in 520 |
| [983](https://github.com/amark/gun/issues/983) | critical: Using gun as client on server side(node) doesnt write data if axe is true |
| [981](https://github.com/amark/gun/issues/981) | Typescript: Type 'string' is not assignable to type 'never' |
| [975](https://github.com/amark/gun/issues/975) | "Disk count not same as ram count." |
| [974](https://github.com/amark/gun/issues/974) | `gun.get('key').put(data).then()` does not return a promise |
| [973](https://github.com/amark/gun/issues/973) | Relay peer crash breaks all browser clients until they refresh the page |
| [972](https://github.com/amark/gun/issues/972) | new Gun({ file: './data.json' }); creates a folder instead of single JSON file |
| [969](https://github.com/amark/gun/issues/969) | `npm install @types/gun` does not work |
| [963](https://github.com/amark/gun/issues/963) | user.auth returns an error in the ack |
| [958](https://github.com/amark/gun/issues/958) | [BUG] can't put to user namespace after user.create() |
| [955](https://github.com/amark/gun/issues/955) | Store document fails sometimes when one peer is churning in the network |
| [954](https://github.com/amark/gun/issues/954) | Deleting (setting Null) is not working properly |
| [952](https://github.com/amark/gun/issues/952) | Error messages when subscribing to timeGraph node with OLD number more than events stored |
| [951](https://github.com/amark/gun/issues/951) | First SEA Login stalls if connection to relay peer is unreliable, laggy or busy (?) |
| [947](https://github.com/amark/gun/issues/947) | user.create and user.auth return "user is already being created or authenticated" when trying to create more than one user |
| [944](https://github.com/amark/gun/issues/944) | Weird user login bug |
| [943](https://github.com/amark/gun/issues/943) | Now / Vercel API changed: Deprecate docs |
| [941](https://github.com/amark/gun/issues/941) | Chained 'deep' put not working if localStorage disabled & peer listed on data that can't be found |
| [940](https://github.com/amark/gun/issues/940) | @jabis NodeJS with Browser Peers doing a Put won't ++ack from enough peers |
| [938](https://github.com/amark/gun/issues/938) | Content Hashed Table lose data after refresh |
| [937](https://github.com/amark/gun/issues/937) | Returning a Gun node from an async function (async/await or Promise) has a weird behavior |
| [931](https://github.com/amark/gun/issues/931) | Auth hangs in latest |
| [928](https://github.com/amark/gun/issues/928) | put()ing an object with a gunObject as a property fails with "Error: Invalid graph! 'alice...' soul not same." |
| [917](https://github.com/amark/gun/issues/917) | Initial map().on() not triggering when put called with object |
| [913](https://github.com/amark/gun/issues/913) | React Tutorial using depreciated lifecycle methods |
| [910](https://github.com/amark/gun/issues/910) | user.auth callback getting called with an empty object on bad password |
| [909](https://github.com/amark/gun/issues/909) | Uncaught (and non propagated) error inside user.auth when SEA.throw is TRUE |
| [900](https://github.com/amark/gun/issues/900) | Things to add to user.auth(alias, pass, cb, opt) |
| [896](https://github.com/amark/gun/issues/896) | `load()` hangs when attempting to load a non-existent key |
| [893](https://github.com/amark/gun/issues/893) | Cannot subscribe to a node in another user's space before it's created |
| [890](https://github.com/amark/gun/issues/890) | [request] a little better webpack support avoid warn |
| [880](https://github.com/amark/gun/issues/880) | Path traversal vulnerability in http-external-ws.js |
| [869](https://github.com/amark/gun/issues/869) | AXE: ack ok 1s sent to axed peers |
| [855](https://github.com/amark/gun/issues/855) | Critical: Gun respond with empty SEA node on first query |
| [852](https://github.com/amark/gun/issues/852) | UUID Ordering |
| [848](https://github.com/amark/gun/issues/848) | Bug: manually signing messages on user sub-nodes |
| [847](https://github.com/amark/gun/issues/847) | not able to create an user while connected to a non-persistence super-peer |
| [844](https://github.com/amark/gun/issues/844) | gun get returns result only on second query |
| [839](https://github.com/amark/gun/issues/839) | using GUN user() with RAD seems to break .on(...) as it behaves like .once(...) |
| [831](https://github.com/amark/gun/issues/831) | Varying behavior for then() when not including then library |
| [828](https://github.com/amark/gun/issues/828) | JWK undefined in SEA? |
| [827](https://github.com/amark/gun/issues/827) | bye() is not working in latest version. |
| [805](https://github.com/amark/gun/issues/805) | consecutive .once stalling issue |
| [797](https://github.com/amark/gun/issues/797) | HTTP and HAPI examples broken |
| [783](https://github.com/amark/gun/issues/783) | gun.get('foo').get('bar').put(sea key) store sea key bug |
| [767](https://github.com/amark/gun/issues/767) | Invalid value at error |
| [757](https://github.com/amark/gun/issues/757) | Gun client fails, if one of multiple servers unavailable |
| [755](https://github.com/amark/gun/issues/755) | can't user().delete() |
| [754](https://github.com/amark/gun/issues/754) | RAD pagination |
| [748](https://github.com/amark/gun/issues/748) | Saving Empty Object to User Node disables login |
| [743](https://github.com/amark/gun/issues/743) | Webpack/Babel/etc. not respecting GUN's `browser` field: "request of a dependency is an expression" |
| [725](https://github.com/amark/gun/issues/725) | Race condition - on user.leave if authenticated with pair |
| [719](https://github.com/amark/gun/issues/719) | user.get('a').get('a').put([User object]) fails with "Invalid value at ..." |
| [711](https://github.com/amark/gun/issues/711) | .put wrongly treats a String value in a .get chain as Object -> silent loss of data |
| [709](https://github.com/amark/gun/issues/709) | Data inconsistent |
| [690](https://github.com/amark/gun/issues/690) | Using super-peer instead of local doesn't store sets? |
| [687](https://github.com/amark/gun/issues/687) | Networked NACK on deep put |
| [686](https://github.com/amark/gun/issues/686) | Cannot put string 'null' as value in put. SEA error thrown |
| [683](https://github.com/amark/gun/issues/683) | user.get('newkey').get('newkey').put({}) causes an error |
| [681](https://github.com/amark/gun/issues/681) | .once not triggering consistently when Gun is used inside a ServiceWorker |
| [672](https://github.com/amark/gun/issues/672) | SEA Key data returns differently |
| [663](https://github.com/amark/gun/issues/663) | gun.map.on not called |
| [655](https://github.com/amark/gun/issues/655) | about sea login |
| [651](https://github.com/amark/gun/issues/651) | SEA User Create/Login Failure May Cause Stack Overflow |
| [638](https://github.com/amark/gun/issues/638) | Timegraph Extension Buggy |
| [635](https://github.com/amark/gun/issues/635) | I miss callback that will notify me when the authentication failed |
| [633](https://github.com/amark/gun/issues/633) | Offline sync |
| [613](https://github.com/amark/gun/issues/613) | Data Integrity Issue, Server - Client Interaction |
| [605](https://github.com/amark/gun/issues/605) | Authenticated user's .set() fails |
| [551](https://github.com/amark/gun/issues/551) | Federation does not happen through common peer |
| [535](https://github.com/amark/gun/issues/535) | Intermittent Issues with adding new peers via this.gun.opt({peers: []}) |
| [524](https://github.com/amark/gun/issues/524) | Simple example with map() returns lots of results when should return one |
| [522](https://github.com/amark/gun/issues/522) | References for nested objects seem broken |
| [516](https://github.com/amark/gun/issues/516) | `map().open()` gets nodes mixed up |
| [499](https://github.com/amark/gun/issues/499) | updating peers should force resync |
| [490](https://github.com/amark/gun/issues/490) | SEA breaks `set` |
| [481](https://github.com/amark/gun/issues/481) | Put after Multiple chained get's don't work with Server |
| [475](https://github.com/amark/gun/issues/475) | Gun.on(cb,true) on multiple levels not working as expected |
| [468](https://github.com/amark/gun/issues/468) | When using SEA, when I fail one auth attempt, it will fail subsequent attempts even if correct |
| [455](https://github.com/amark/gun/issues/455) | Can't get results using memdisk |
| [454](https://github.com/amark/gun/issues/454) | Method .map().val(cb) returns duplicates |
| [453](https://github.com/amark/gun/issues/453) | Put callback is not called if null passed |
| [433](https://github.com/amark/gun/issues/433) | How to revert malicious write to .set() |
| [428](https://github.com/amark/gun/issues/428) | There is no server side document |
| [426](https://github.com/amark/gun/issues/426) | .put not saving/changing anything in a difficult edge case |
| [408](https://github.com/amark/gun/issues/408) | Gun.js server-side client |
| [406](https://github.com/amark/gun/issues/406) | Gun 0.8.3 val doesn't fire on initial add |
| [404](https://github.com/amark/gun/issues/404) | Is it possible to remove an item from a set? (gun.unset?) |
| [399](https://github.com/amark/gun/issues/399) | Possible bug with localStorage. |
| [392](https://github.com/amark/gun/issues/392) | I have to refresh one browser to trigger all browser to update |
| [383](https://github.com/amark/gun/issues/383) | Possible issue with gun.set() |
| [381](https://github.com/amark/gun/issues/381) | No sync if peer is added after initialisation |
| [370](https://github.com/amark/gun/issues/370) | TypeError: Cannot read property '#' of null |
| [359](https://github.com/amark/gun/issues/359) | Connecting after mapping fails to get initial data |
| [357](https://github.com/amark/gun/issues/357) | infinite recursive file loading |
| [356](https://github.com/amark/gun/issues/356) | `map` blocking a write? |
| [353](https://github.com/amark/gun/issues/353) | Nodes get overwritten |
| [329](https://github.com/amark/gun/issues/329) | No callback on second put when putting more than 3 layers |
| [322](https://github.com/amark/gun/issues/322) | modify returned node in callback leaks thru ( Workaround ) |
| [316](https://github.com/amark/gun/issues/316) | Inline/Nested gun references crash `put` in Objects/Documents |
| [259](https://github.com/amark/gun/issues/259) | Initiate Data Handshake on Reconnect |
| [121](https://github.com/amark/gun/issues/121) | map().put() |

## Feature request

Asks for something new.

| Issue | Title |
|---|---|
| [1437](https://github.com/amark/gun/issues/1437) | Proposal: community-driven roadmap for GUN developer experience and reliability |
| [1428](https://github.com/amark/gun/issues/1428) | SEA capability additions — PRs #1424, #1425, #1426 (please approve workflow runs) |
| [1410](https://github.com/amark/gun/issues/1410) | cloudflare workers |
| [1409](https://github.com/amark/gun/issues/1409) | Update react |
| [1406](https://github.com/amark/gun/issues/1406) | List the highest priority outstanding issues |
| [1405](https://github.com/amark/gun/issues/1405) | Add a Google Gemini API key as a github repo secret |
| [1370](https://github.com/amark/gun/issues/1370) | AI Maintenance Effort & Pipeline: Issue Resolution, PRs, Documentation, Ports |
| [1354](https://github.com/amark/gun/issues/1354) | Gun reports all documents always not only changed ones |
| [1335](https://github.com/amark/gun/issues/1335) | [Bug] _ev.off() disables the entire .map() listener, rather than the individual item |
| [1311](https://github.com/amark/gun/issues/1311) | How to avoid fake account flooding? How to rate limit against spam? |
| [1280](https://github.com/amark/gun/issues/1280) | Would not be better if the Todo app tutorial used vanilla JavaScript? |
| [1246](https://github.com/amark/gun/issues/1246) | Need Gun({super:false}) in node to make cutomizable relay storage |
| [1236](https://github.com/amark/gun/issues/1236) | UNBULD process & npm prepare script |
| [1216](https://github.com/amark/gun/issues/1216) | Do not mutating global variables |
| [1176](https://github.com/amark/gun/issues/1176) | Pls add error codes |
| [1174](https://github.com/amark/gun/issues/1174) | Documentation Update |
| [1164](https://github.com/amark/gun/issues/1164) | Proposal: New Plugin & Module System |
| [1158](https://github.com/amark/gun/issues/1158) | AWS Neptune Integration |
| [1145](https://github.com/amark/gun/issues/1145) | message cannot be permanently deleted |
| [1132](https://github.com/amark/gun/issues/1132) | SEA Hardware Support: ONLYKEY |
| [1003](https://github.com/amark/gun/issues/1003) | LevelDB adapter |
| [1002](https://github.com/amark/gun/issues/1002) | Harder radisk panic test |
| [992](https://github.com/amark/gun/issues/992) | WebCrypto does not work on `http` & SEA redirects to `https` automatically |
| [982](https://github.com/amark/gun/issues/982) | Can gun be used with Deno |
| [967](https://github.com/amark/gun/issues/967) | [DISCUSS] All errors should contain standard error code |
| [945](https://github.com/amark/gun/issues/945) | Accounts Logged in with Keys May Not have standard alias/epub/etc. properties |
| [933](https://github.com/amark/gun/issues/933) | Why not add a "deleted" marker ? |
| [932](https://github.com/amark/gun/issues/932) | Multicast should republish / subscribe on network change |
| [919](https://github.com/amark/gun/issues/919) | Peer reconnect is unnecessarily agressive |
| [895](https://github.com/amark/gun/issues/895) | How do you implement graph queries like openCypher or Gremlin on GunJS? |
| [881](https://github.com/amark/gun/issues/881) | Arbitrary file read vulnerability under GUN root directory |
| [829](https://github.com/amark/gun/issues/829) | Destroy and/or reset Gun() instance |
| [776](https://github.com/amark/gun/issues/776) | Map doesn't return if node empty |
| [774](https://github.com/amark/gun/issues/774) | Items in set() not unique. |
| [773](https://github.com/amark/gun/issues/773) | Using set() creates disconnected nodes. |
| [673](https://github.com/amark/gun/issues/673) | Can't replace data by setting fields to null, GUN merges the new object |
| [652](https://github.com/amark/gun/issues/652) | about get data in local |
| [612](https://github.com/amark/gun/issues/612) | recall only remembers login for same tab. |
| [514](https://github.com/amark/gun/issues/514) | deleted/overwritten sub-object magically restored sometimes |
| [382](https://github.com/amark/gun/issues/382) | Converting Object to Arrays |
| [321](https://github.com/amark/gun/issues/321) | ACL, Authentication, Security, Permissions, Authorization, etc. |
| [317](https://github.com/amark/gun/issues/317) | `put(0)` does not trigger `map().on(cb)` ( when using file.js) |
| [96](https://github.com/amark/gun/issues/96) | Graph Query Traversal Tests |
| [68](https://github.com/amark/gun/issues/68) | Expiry |

## Not about this code

Questions, discussions, websites and other projects.

| Issue | Title |
|---|---|
| [1379](https://github.com/amark/gun/issues/1379) | Website docs side bar doesnt close |
| [1345](https://github.com/amark/gun/issues/1345) | Can not access docs |
| [1339](https://github.com/amark/gun/issues/1339) | How to deploy gun server by Docker? |
| [1332](https://github.com/amark/gun/issues/1332) | Unable to use Array.push inside once() |
| [1260](https://github.com/amark/gun/issues/1260) | with localstorage: true ,doesn't work on VPS |
| [1238](https://github.com/amark/gun/issues/1238) | Can literally anyone just put anything to any server? |
| [1234](https://github.com/amark/gun/issues/1234) | how extract data from map function without register the tree to local stroge? |
| [1171](https://github.com/amark/gun/issues/1171) | Website is not epileptic compliant |
| [1146](https://github.com/amark/gun/issues/1146) | MARK IS GONE TILL OCT 11th -> If chat can't help, tag it here for me to review when back |
| [1079](https://github.com/amark/gun/issues/1079) | WCAG 2.3.1 |
| [1060](https://github.com/amark/gun/issues/1060) | [Question/Concern] React Native Warning: No localStorage exists to persist data to! |
| [1037](https://github.com/amark/gun/issues/1037) | How to traverse path until it's end |
| [979](https://github.com/amark/gun/issues/979) | Clicking links do not scroll to appropriate section in FAQ |
| [978](https://github.com/amark/gun/issues/978) | Code duplication: there are 3 distinct copies of the SEA.verify method |
| [959](https://github.com/amark/gun/issues/959) | Update community Docs to get more engagement |
| [872](https://github.com/amark/gun/issues/872) | My GUN server connect is not stable |
| [871](https://github.com/amark/gun/issues/871) | Custom Package: unique gun instance |
| [863](https://github.com/amark/gun/issues/863) | Please document s3 storage performance benchmark |
| [823](https://github.com/amark/gun/issues/823) | connect peers using websocket server |
| [775](https://github.com/amark/gun/issues/775) | Gun.node.is() always returns false |
| [607](https://github.com/amark/gun/issues/607) | Gun in cordova app |
| [597](https://github.com/amark/gun/issues/597) | Introduction is unclear |
| [456](https://github.com/amark/gun/issues/456) | How to delete a node completely? |
