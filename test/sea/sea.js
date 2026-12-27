// Test suite for SEA, GUN's cryptography and user system: signing, encryption, user accounts, certificates.
// Run with `npm run testsea` (mocha test/sea/sea.js), or in a browser page that already loaded gun.js and sea.js.
// test/sea/nodeauth.js covers login against a relay and must be run separately.
var root;
var Gun;
// Wipe storage left by earlier runs, then load Gun and SEA (already loaded browser builds are reused).
// Each step may fail in one of the environments (Node or browser), so errors are ignored.
(function () {
	let env;
	if (typeof global !== 'undefined') {
		env = global;
	}
	if (typeof window !== 'undefined') {
		env = window;
	}
	root = env.window ? env.window : global;
	try {
		if (env.window && root.localStorage) {
			root.localStorage.clear();
		}
	} catch (e) {}
	if (root.Gun) {
		root.Gun.TESTING = true;
	} else {
		try {
			require('fs').unlinkSync('data.json');
		} catch (e) {}
		try {
			require('../../lib/fsrm')('', 'radatatest');
		} catch (e) {}
		root.Gun = require('../../gun');
		root.Gun.TESTING = true;
		require('../../lib/store');
		require('../../lib/rfs');
	}

	try {
		global.expect = require('../expect');
	} catch (e) {}

	if (!root.Gun.SEA) {
		require('../../sea.js');
	}
})(this);

(function () {
	Gun = root.Gun;
	const SEA = Gun.SEA;
	if (!SEA) {
		return;
	}

	describe('SEA', function () {
		let user;
		this.timeout(1000 * 9);

		// Rebuilds the record older SEA versions prepared for signing: soul, key, parsed value and state.
		const prep = async function (data, key, node, soul) {
			return { '#': soul, '.': key, ':': await SEA.opt.parse(data), '>': Gun.state.is(node, key) };
		};
		// Promise wrapper around the callback style SEA.opt.pack.
		const pack = function (data, key, node, soul) {
			return new Promise((resolve) => {
				SEA.opt.pack(
					data,
					(packed) => {
						resolve(packed);
					},
					key,
					node,
					soul
				);
			});
		};
		describe('Utility', () => {
			it('deleting old SEA tests (may take long time)', (done) => {
				done(); // Mocha doesn't print test until after its done, so show this first.
			});
			it('deleted', function (done) {
				this.timeout(60 * 1000);
				if (!Gun.window) {
					return done();
				}
				indexedDB.deleteDatabase('radatatest').onsuccess = function () {
					done();
				};
			});
			it('quickstart', (done) => {
				SEA.pair((pair) => {
					SEA.encrypt('hello self', pair, (encrypted) => {
						SEA.sign(encrypted, pair, (signed) => {
							SEA.verify(signed, pair.pub, (verified) => {
								SEA.decrypt(verified, pair, (decrypted) => {
									expect(decrypted).to.be('hello self');
									SEA.work(decrypted, pair, (proof) => {
										SEA.work('hello self', pair, (check) => {
											expect(proof).to.be(check);
											SEA.pair((alice) => {
												SEA.pair((bob) => {
													SEA.secret(bob.epub, alice, (sharedKey) => {
														SEA.encrypt('shared data', sharedKey, (encrypted) => {
															SEA.secret(alice.epub, bob, (sharedKey) => {
																SEA.decrypt(encrypted, sharedKey, (decrypted) => {
																	expect(decrypted).to.be('shared data');
																	done();
																});
															});
														});
													});
												});
											});
										});
									});
								});
							});
						});
					});
				});
			});

			it('quickwrong', (done) => {
				SEA.pair((alice) => {
					SEA.pair((bob) => {
						SEA.sign('asdf', alice, (signed) => {
							SEA.verify(signed, bob.pub, (verified) => {
								expect(verified).to.be(undefined);
								SEA.verify(signed.slice(0, 20) + signed.slice(21), alice.pub, (verified) => {
									expect(verified).to.be(undefined);
									SEA.encrypt('secret', alice, (encrypted) => {
										SEA.decrypt(encrypted, bob, (decrypted) => {
											expect(decrypted).to.be(undefined);
											SEA.decrypt(encrypted.slice(0, 20) + encrypted.slice(21), alice, (decrypted) => {
												expect(decrypted).to.be(undefined);
												done();
											});
										});
									});
								});
							});
						});
					});
				});
			});

			// Sign and verify must round-trip every supported data type.
			it('types', (done) => {
				SEA.pair((pair) => {
					SEA.sign(null, pair, (signed) => {
						SEA.verify(signed, pair, (verified) => {
							expect(null).to.be(verified);
							SEA.sign(true, pair, (signed) => {
								SEA.verify(signed, pair, (verified) => {
									expect(true).to.be(verified);
									SEA.sign(false, pair, (signed) => {
										SEA.verify(signed, pair, (verified) => {
											expect(false).to.be(verified);
											SEA.sign(0, pair, (signed) => {
												SEA.verify(signed, pair, (verified) => {
													expect(0).to.be(verified);
													SEA.sign(1, pair, (signed) => {
														SEA.verify(signed, pair, (verified) => {
															expect(1).to.be(verified);
															SEA.sign(1.01, pair, (signed) => {
																SEA.verify(signed, pair, (verified) => {
																	expect(1.01).to.be(verified);
																	SEA.sign('', pair, (signed) => {
																		SEA.verify(signed, pair, (verified) => {
																			expect('').to.be(verified);
																			SEA.sign('a', pair, (signed) => {
																				SEA.verify(signed, pair, (verified) => {
																					expect('a').to.be(verified);
																					SEA.sign([], pair, (signed) => {
																						SEA.verify(signed, pair, (verified) => {
																							expect([]).to.eql(verified);
																							SEA.sign([1], pair, (signed) => {
																								SEA.verify(signed, pair, (verified) => {
																									expect([1]).to.eql(verified);
																									SEA.sign({}, pair, (signed) => {
																										SEA.verify(signed, pair, (verified) => {
																											expect({}).to.eql(verified);
																											SEA.sign({ a: 1 }, pair, (signed) => {
																												SEA.verify(signed, pair, (verified) => {
																													expect({ a: 1 }).to.eql(verified);
																													SEA.sign(
																														JSON.stringify({ a: 1 }),
																														pair,
																														(signed) => {
																															SEA.verify(signed, pair, (verified) => {
																																expect({ a: 1 }).to.eql(verified);
																																done();
																															});
																														}
																													);
																												});
																											});
																										});
																									});
																								});
																							});
																						});
																					});
																				});
																			});
																		});
																	});
																});
															});
														});
													});
												});
											});
										});
									});
								});
							});
						});
					});
				});
			});

			// Encrypt and decrypt must round-trip every supported data type.
			it('atypes', (done) => {
				SEA.pair((pair) => {
					SEA.encrypt(null, pair, (encrypted) => {
						SEA.decrypt(encrypted, pair, (decrypted) => {
							expect(null).to.be(decrypted);
							SEA.encrypt(true, pair, (encrypted) => {
								SEA.decrypt(encrypted, pair, (decrypted) => {
									expect(true).to.be(decrypted);
									SEA.encrypt(false, pair, (encrypted) => {
										SEA.decrypt(encrypted, pair, (decrypted) => {
											expect(false).to.be(decrypted);
											SEA.encrypt(0, pair, (encrypted) => {
												SEA.decrypt(encrypted, pair, (decrypted) => {
													expect(0).to.be(decrypted);
													SEA.encrypt(1, pair, (encrypted) => {
														SEA.decrypt(encrypted, pair, (decrypted) => {
															expect(1).to.be(decrypted);
															SEA.encrypt(1.01, pair, (encrypted) => {
																SEA.decrypt(encrypted, pair, (decrypted) => {
																	expect(1.01).to.be(decrypted);
																	SEA.encrypt('', pair, (encrypted) => {
																		SEA.decrypt(encrypted, pair, (decrypted) => {
																			expect('').to.be(decrypted);
																			SEA.encrypt('a', pair, (encrypted) => {
																				SEA.decrypt(encrypted, pair, (decrypted) => {
																					expect('a').to.be(decrypted);
																					SEA.encrypt([], pair, (encrypted) => {
																						SEA.decrypt(encrypted, pair, (decrypted) => {
																							expect([]).to.eql(decrypted);
																							SEA.encrypt([1], pair, (encrypted) => {
																								SEA.decrypt(encrypted, pair, (decrypted) => {
																									expect([1]).to.eql(decrypted);
																									SEA.encrypt({}, pair, (encrypted) => {
																										SEA.decrypt(encrypted, pair, (decrypted) => {
																											expect({}).to.eql(decrypted);
																											SEA.encrypt({ a: 1 }, pair, (encrypted) => {
																												SEA.decrypt(encrypted, pair, (decrypted) => {
																													expect({ a: 1 }).to.eql(decrypted);
																													SEA.encrypt(
																														JSON.stringify({ a: 1 }),
																														pair,
																														(encrypted) => {
																															SEA.decrypt(encrypted, pair, (decrypted) => {
																																expect({ a: 1 }).to.eql(decrypted);
																																done();
																															});
																														}
																													);
																												});
																											});
																										});
																									});
																								});
																							});
																						});
																					});
																				});
																			});
																		});
																	});
																});
															});
														});
													});
												});
											});
										});
									});
								});
							});
						});
					});
				});
			});

			it('decrypt skipParse preserves string payloads', async () => {
				const pair = await SEA.pair();
				const values = ['[hello there]', '{"a":1}', 'true', '1', '[]'];

				for (let i = 0; i < values.length; i++) {
					const encrypted = await SEA.encrypt(values[i], pair);
					const decrypted = await SEA.decrypt(encrypted, pair, null, { skipParse: true });
					expect(decrypted).to.be(values[i]);
				}
			});

			// A user record created by an old SEA release must still be able to log in.
			it('legacy', (done) => {
				(async function () {
					const password = 'test123';
					// record created with https://cdn.jsdelivr.net/npm/gun@0.9.99999/sea.js
					const oldUser = JSON.parse(
						atob(
							'eyJfIjp7IiMiOiJ+TkJhdDdKeUk0REw1ZDlPMEZNbWVFN0RacVZRZUVPblhKcldycDVUUGlyMC5PckV6WVIwc3h0NHRtV0tiajFQdHRaeW1HUmdyc1FVVDNHaTk1UE9vMUdBIiwiPiI6eyJwdWIiOjEsImFsaWFzIjoxLCJlcHViIjoxLCJhdXRoIjoxfX0sInB1YiI6Ik5CYXQ3SnlJNERMNWQ5TzBGTW1lRTdEWnFWUWVFT25YSnJXcnA1VFBpcjAuT3JFellSMHN4dDR0bVdLYmoxUHR0WnltR1JncnNRVVQzR2k5NVBPbzFHQSIsImFsaWFzIjoiU0VBe1wibVwiOlwiXFxcImJvYlxcXCJcIixcInNcIjpcIt4uXFx1MDAwNCpbcECT/sxe83eYe/M+bmBF+q5dQr7eYELndMJkXFx1MDAwYlxcbtFu6HNWUKh6XFxyfrWqwcRcXHUwMDE1e3BMv2poWlxcYktcXHUwMDEzZ5H/Z5VcIn0iLCJlcHViIjoiU0VBe1wibVwiOlwiXFxcIkdJUGY2dl8zeV9DZUpQMWtFZkt2OWpmZ3QwT2ZGeDRycHBKS01wSE9MLVEuTmM2dElDUlpwbGwxMG45V2NsRzhXNC1tdDFXZnI2cmh3c0JyN1pRTlduY1xcXCJcIixcInNcIjpcIlxcdTAwMTZcXHUwMDAwzVxcdTAwMGahrvVcXHUwMDBm9y77iP1V3IhkWOajKMxcXHUwMDEy/VxcdTAwMDHN+VxcbozxNWRcXHUwMDA1Zej5XFx1MDAwMpSOXFx1MDAwNny4IclB+lxcdTAwMWTgoXnR8S1OyuZcXHUwMDAx9PqwXFxiXFx1MDAwMFF3XCJ9IiwiYXV0aCI6IlNFQXtcIm1cIjpcIntcXFwiZWtcXFwiOlxcXCJTRUF7XFxcXFxcXCJjdFxcXFxcXFwiOlxcXFxcXFwiXFxcXFxcXFx1MDAwMGvAI6W0L03DwFxcXFxcXFxcdTAwMDZcXFxcXFxcXHUwMDA0ZibqQdE0XFxcXFxcXFx1MDAxY4VvtTZcXFxcXFxcXG7xXfBcXFxcXFxcXHUwMDAzo5xcXFxcXFxcXHUwMDE3XFxcXFxcXFx1MDAwMf9PXFxcXFxcXFx1MDAxMJhnXFxcXFxcXFx1MDAwNccti2pifouBhtu7qcw4/mPs1SHS4uyBTo1RTuReXFxcXFxcXFx1MDAxMK9W4clcXFxcXFxcXHUwMDBmYt1oSIRcXFxcXFxcXHUwMDE4PF5gxoRS2UYtV/1LwHn1SlxcXFxcXFxcXFxcXFxcXFyYuFU3cUVf09/AXFxcXFxcXFx1MDAwZlxcXFxcXFxcdTAwMDRQN8RlXFxcXFxcXFx1MDAwNlxcXFxcXFxcdTAwMGXM4G3fXFxcXFxcXFx1MDAxZt+eRoV9XFxcXFxcXCIsXFxcXFxcXCJpdlxcXFxcXFwiOlxcXFxcXFwiVU5Lv+Zko1xcXFxcXFxcdTAwMDOt1ET2JHhcXFxcXFxcXHUwMDE1/1xcXFxcXFwiLFxcXFxcXFwic1xcXFxcXFwiOlxcXFxcXFwiz0VOO9GwaJlcXFxcXFxcIn1cXFwiLFxcXCJzXFxcIjpcXFwiZ0F4TFJpa2dEakIzbXJDNGpucUFRak5NNEZXemF0a1Eyb2xDR2Z5TTc2amg3azNEUzAyRlp1MEV1eWg2RGFITlxcXCJ9XCIsXCJzXCI6XCKze+BcXHUwMDBilPlcXHUwMDA2z1srodVcXHUwMDA0P1xcXCJcXFwib2rndUadtqJcXHUwMDE2bFtf0PSvJNdcXHUwMDE2Y71nnlxcdTAwMWOZXFx1MDAwN1xcdTAwMTlcXHUwMDE36NZcXHUwMDA0Uk7DQK/y/oixrIr1XFx1MDAxZnVcXHUwMDE3oCBhXCJ9In0='
						)
					);
					const expectedKeys = {
						pub: 'NBat7JyI4DL5d9O0FMmeE7DZqVQeEOnXJrWrp5TPir0.OrEzYR0sxt4tmWKbj1PttZymGRgrsQUT3Gi95POo1GA',
						epub: 'GIPf6v_3y_CeJP1kEfKv9jfgt0OfFx4rppJKMpHOL-Q.Nc6tICRZpll10n9WclG8W4-mt1Wfr6rhwsBr7ZQNWnc',
						priv: 'leIA-BOFLECsOOdT_B8B0s1Ii0VHZZGlHz8q_dK-xLs',
						epriv: '1BTJpYdwSLesrtuB7pYQdsrFHsxKSJ-d9PXt2qp6NyQ'
					};
					// The signature of this record is of the text "[object Object]", so it proves nothing and is
					// refused. The login checks instead that the keys in it belong to the account.
					expect(await SEA.verify(oldUser.auth, oldUser.pub)).to.be(undefined);
					const auth = await SEA.verify(oldUser.auth, false);
					const proof = await SEA.work(password, auth.s, null, { encode: 'utf8' });
					const decryptedKeys = await SEA.decrypt(auth.ek, proof, null);
					expect(decryptedKeys.priv).to.be(expectedKeys.priv);
					expect(decryptedKeys.epriv).to.be(expectedKeys.epriv);

					const gun = Gun({ super: true });
					let soul = oldUser._['#'];
					const graph = {};
					gun._.graph[soul] = graph[soul] = oldUser;
					let alias = await SEA.verify(oldUser.alias, false);
					expect(alias).to.be('bob');
					alias = Gun.state.ify({}, soul, 1, { '#': soul }, (soul = '~@' + alias));
					graph[soul] = alias;
					gun._.graph[soul] = alias;
					const user = gun.user();
					user.auth('bob', 'test123', (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
				})();
			});

			// Same, for the later record format whose signed messages are [soul, key, value, state] arrays.
			it('legacy []', (done) => {
				(async function () {
					const password = 'test123';
					// record created with https://cdn.jsdelivr.net/npm/gun@0.9.99999/sea.js
					const oldUser = JSON.parse(
						atob(
							'eyJfIjp7IiMiOiJ+VThkS0dySFJhX01sMFZ1YlR5OUZBYTlQS1ZlYlh0eTFjS05zWWxnYjduNC5QeVd5cUVVb0ZpYVduUElOV0Nad0xBbzFobjN1MldPWTU3SzZHZnpsNjhVIiwiPiI6eyJwdWIiOjE1NDY5MDI1MDQ5NzksImFsaWFzIjoxNTQ2OTAyNTA0OTc5LCJlcHViIjoxNTQ2OTAyNTA0OTc5LCJhdXRoIjoxNTQ2OTAyNTA0OTc5fX0sInB1YiI6IlU4ZEtHckhSYV9NbDBWdWJUeTlGQWE5UEtWZWJYdHkxY0tOc1lsZ2I3bjQuUHlXeXFFVW9GaWFXblBJTldDWndMQW8xaG4zdTJXT1k1N0s2R2Z6bDY4VSIsImFsaWFzIjoiU0VBe1wibVwiOltcIn5VOGRLR3JIUmFfTWwwVnViVHk5RkFhOVBLVmViWHR5MWNLTnNZbGdiN240LlB5V3lxRVVvRmlhV25QSU5XQ1p3TEFvMWhuM3UyV09ZNTdLNkdmemw2OFVcIixcImFsaWFzXCIsXCJhbGljZVwiLDE1NDY5MDI1MDQ5NzldLFwic1wiOlwienpuaGtIZjhZdFpZM2lGd3FVd0lJUldMTjhZMmlHbmNkcnVTaStGNDNmU1BLYWpSZlI0VzhXVHM4bElSMDBndGJmTWJxS0NjQkpGN3VNSkdGRC9WV2c9PVwifSIsImVwdWIiOiJTRUF7XCJtXCI6W1wiflU4ZEtHckhSYV9NbDBWdWJUeTlGQWE5UEtWZWJYdHkxY0tOc1lsZ2I3bjQuUHlXeXFFVW9GaWFXblBJTldDWndMQW8xaG4zdTJXT1k1N0s2R2Z6bDY4VVwiLFwiZXB1YlwiLFwiRkRzM1VvNTNFZEp6eFNocEpDaVctRGZPQ3lUS0M2U3cxeS1PZVJxam5ZRS5xVGdyYTlFQk1maEpNdVlMVmNaejRZYklLRm85enNBMHpMcV82dEVPMHI0XCIsMTU0NjkwMjUwNDk3OV0sXCJzXCI6XCJPZzRVVjY4OTluSjE4dC9ybWVnV0lkdnNqN01KaEpFc29ranZYQmdteVVRUXVNVjFTdnh4cXJqOFoyV1o2Q25XSkZnTlVDbEVYYWxuMURjUFE3M1R6UT09XCJ9IiwiYXV0aCI6IlNFQXtcIm1cIjpbXCJ+VThkS0dySFJhX01sMFZ1YlR5OUZBYTlQS1ZlYlh0eTFjS05zWWxnYjduNC5QeVd5cUVVb0ZpYVduUElOV0Nad0xBbzFobjN1MldPWTU3SzZHZnpsNjhVXCIsXCJhdXRoXCIsXCJ7XFxcImVrXFxcIjpcXFwiU0VBe1xcXFxcXFwiY3RcXFxcXFxcIjpcXFxcXFxcIi94ZnNPdVNkQUtrNkJiR00zbUV6MnVlSjI3Y0tJNThYMEtUL1FsaExSZXpWcjRkNzVZb2M5QlZNRjkzejl4QXI4N080S2FDNjJUWGVoeERQN0FFa2V4N1paaEpYL2hsVm9kK1FIcVFaaUZMK2lVQzFvL2hpUEJGWElBZmtINGRrcklGOFdqcEVaU3NIVmRSOVRhY2ZzbTB3aHN5NGJXN1ZLSEUySGc9PVxcXFxcXFwiLFxcXFxcXFwiaXZcXFxcXFxcIjpcXFxcXFxcIjhWekduTStEc1lTUktIU3Z4cSszTGc9PVxcXFxcXFwiLFxcXFxcXFwic1xcXFxcXFwiOlxcXFxcXFwibVVSSlJ4TzUvdXM9XFxcXFxcXCJ9XFxcIixcXFwic1xcXCI6XFxcImE1SlA3VFpuVE9jYjEwMGJOejlscEU4dnpqcUE3TWl0NHcwN3pjQTdIOFV0bml1WnVHSmdpZnNNQlFNSGdRdE5cXFwifVwiLDE1NDY5MDI1MDQ5NzldLFwic1wiOlwiSGFzMytJaHFEZTYyN016cElXZVE1cVFrZ2NOMlk3WHRpNGw0TFU3T2JyaktxSlBnSllrVWE2bk9YdlRmQkFzV1BPVzVnemh4Q2RPVGNFQm5icWlpWXc9PVwifSJ9'
						)
					);
					const expectedKeys = {
						pub: 'U8dKGrHRa_Ml0VubTy9FAa9PKVebXty1cKNsYlgb7n4.PyWyqEUoFiaWnPINWCZwLAo1hn3u2WOY57K6Gfzl68U',
						epub: 'FDs3Uo53EdJzxShpJCiW-DfOCyTKC6Sw1y-OeRqjnYE.qTgra9EBMfhJMuYLVcZz4YbIKFo9zsA0zLq_6tEO0r4',
						priv: 'jMy7WfcldJ4esZEijAj4LTb99smtY_H0yKJLemJl2HI',
						epriv: '1DszMh-85pGTPLYtRunG-Q-xB78AE4k07PPkbedYYwk'
					};

					const gun = Gun({ super: true });
					let soul = oldUser._['#'];
					const graph = {};
					gun._.graph[soul] = graph[soul] = oldUser;
					let alias = SEA.opt.unpack(await SEA.verify(oldUser.alias, false), 'alias', oldUser);
					expect(alias).to.be('alice');
					alias = Gun.state.ify({}, soul, 1, { '#': soul }, (soul = '~@' + alias));
					gun._.graph[soul] = graph[soul] = alias;
					const user = gun.user();
					user.auth('alice', password, (ack) => {
						expect(ack.err).to.not.be.ok();
						Object.keys(expectedKeys).forEach((name) => {
							expect(user._.sea[name]).to.be(expectedKeys[name]);
						});
						done();
					});
				})();
			});

			it('JSON escape', (done) => {
				(async function () {
					const plain = 'hello world';
					const json = JSON.stringify({ hello: 'world' });

					const plainNode = Gun.state.ify({}, 'key', 1, plain, 'soul');
					const jsonNode = Gun.state.ify({}, 'key', 1, json, 'soul');
					let prepared = await prep(plain, 'key', plainNode, 'soul');
					expect(prepared[':']).to.be('hello world');
					prepared = await prep(json, 'key', jsonNode, 'soul');
					expect(prepared[':'].hello).to.be('world');
					prepared = SEA.opt.unpack(prepared);
					expect(prepared.hello).to.be('world');
					done();
				})();
			});

			// Signing data that is already signed by the same pair must return it unchanged; another pair must sign it anew.
			it('double sign', (done) => {
				(async function () {
					const pair = await SEA.pair();
					let signature = await SEA.sign('hello world', pair);
					let signedAgain = await SEA.sign(signature, pair);
					expect(signedAgain).to.be(signature);

					let json = JSON.stringify({ hello: 'world' });
					let node = Gun.state.ify({}, 'key', 1, json, 'soul');
					signature = await SEA.sign(await prep(json, 'key', node, 'soul'), pair, null, {
						raw: 1,
						check: await pack(json, 'key', node, 'soul')
					});
					signedAgain = await SEA.sign(await prep(signature, 'key', node, 'soul'), pair, null, {
						raw: 1,
						check: await pack(signature, 'key', node, 'soul')
					});
					expect(signedAgain).to.be.eql(signature);

					json = JSON.stringify({ hello: 'world' });
					node = Gun.state.ify({}, 'key', 1, json, 'soul');
					let bob = await SEA.pair();
					signature = await SEA.sign(await prep(json, 'key', node, 'soul'), bob, null, {
						raw: 1,
						check: await pack(json, 'key', node, 'soul')
					});
					signedAgain = await SEA.sign(await prep(signature, 'key', node, 'soul'), pair, null, {
						raw: 1,
						check: await pack(signature, 'key', node, 'soul')
					});
					expect(signedAgain).to.not.be.eql(signature);

					json = JSON.stringify({ hello: 'world' });
					bob = await SEA.pair();
					signature = await SEA.sign(json, bob);
					signedAgain = await SEA.sign(signature, pair);
					expect(signedAgain).to.not.be.eql(signature);
					done();
				})();
			});
		});

		describe('User', () => {
			let gun = Gun();

			it('test', (done) => {
				let soul;
				const gun = Gun();
				user = gun.user();

				SEA.pair((pair) => {
					user.is = user._.sea = pair;
					soul = 'test~' + pair.pub;
					gun.get(soul).put({ yo: 'hi' }, async () => {
						const data = await SEA.opt.parse(gun._.graph[soul].yo);
						expect(data[':']).to.be('hi');
						expect(data['~']).to.be.ok();
						gun
							.get(soul)
							.get('yo')
							.once((value) => {
								expect(value).to.be('hi');
								user.leave();
								done();
							});
					});
				});
			});

			it('is instantiable', (done) => {
				user.leave();
				user = gun.user();
				expect(user.is).to.not.be.ok();
				expect(user.create).to.be.a('function');
				done();
			});

			it('register users', (done) => {
				user.create('carl', 'testing123', (ack) => {
					expect(ack.err).to.not.be.ok();
					done();
				});
			});

			it('login users', (done) => {
				user.auth('carl', 'testing123', (ack) => {
					expect(ack.err).to.not.be.ok();
					done();
				});
			});

			describe('auth retry bounds', () => {
				[
					{ name: 'default', retries: undefined },
					{ name: 'zero', retries: 0 },
					{ name: 'one', retries: 1 },
					{ name: 'negative', retries: -1 },
					{ name: 'fractional', retries: 0.5 },
					{ name: 'infinite', retries: Infinity }
				].forEach((test) => {
					it('finishes for ' + test.name + ' retries', function (done) {
						this.timeout(5000);
						const retryGun = Gun({ file: false });
						retryGun.user().auth(
							'missing-' + test.name,
							'testing123',
							(ack) => {
								expect(ack.err).to.be.ok();
								done();
							},
							{ retries: test.retries }
						);
					});
				});
			});

			it('logout, login via {pub}', (done) => {
				const pub = user.is.pub;
				user.leave();
				user.auth({ pub }, 'testing123', (ack) => {
					expect(ack.err).to.not.be.ok();
					done();
				});
			});

			it('save data', (done) => {
				user
					.get('a')
					.get('b')
					.put(0, (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
			});
			it('read data', (done) => {
				user
					.get('a')
					.get('b')
					.once((data) => {
						expect(data).to.be(0);
						done();
					});
			});

			it('save json', (done) => {
				user
					.get('a')
					.get('c')
					.put(JSON.stringify({ hello: 'world' }), (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
			});

			it('read json', (done) => {
				user
					.get('a')
					.get('c')
					.once((data) => {
						expect(data).to.be(JSON.stringify({ hello: 'world' }));
						done();
					});
			});

			it('save & read encrypt', (done) => {
				SEA.encrypt('hi', user._.sea, (data) => {
					const encrypted = data.slice();
					user
						.get('a')
						.get('d')
						.put(data, (ack) => {
							expect(ack.err).to.not.be.ok();
							setTimeout(() => {
								user
									.get('a')
									.get('d')
									.once((data) => {
										expect(data).to.be(encrypted);
										done();
									});
							});
						});
				});
			});

			it('refresh login', function (done) {
				this.timeout(9000);
				setTimeout(() => {
					gun = Gun();
					user = gun.user();
					user.auth('carl', 'testing123', (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
				}, 800);
			});

			it('gun put JSON', (done) => {
				gun
					.get('x')
					.get('y')
					.put(JSON.stringify({ hello: 'world' }), (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
			});

			it('gun get JSON', (done) => {
				gun
					.get('x')
					.get('y')
					.once((data) => {
						expect(data).to.be(JSON.stringify({ hello: 'world' }));
						done();
					});
			});

			it('set user ref should be found', (done) => {
				const gun = Gun();
				const user = gun.user();
				const msg = { what: 'hello world' };
				user.create('zach', 'password');
				gun.on('auth', () => {
					const ref = user.get('who').get('all').set(msg);
					user.get('who').get('said').set(ref);
					user
						.get('who')
						.get('said')
						.map()
						.once((data) => {
							expect(data.what).to.be.ok();
							done();
						});
				});
			});

			// Replacing the parent of a set with a stub node must not leak the old item's `what` field.
			it('set user ref null override', function foo(done) {
				this.timeout(9000);
				const gun = Gun();
				const user = gun.user();
				const msg = { what: 'hello world' };
				user.create('xavier', 'password');
				gun.on('auth', () => {
					let stub;
					let ref;
					if (done.a) {
						return;
					}
					done.a = 1;
					ref = user.get('who').get('all').set(msg, linkStub);
					stub = user.get('stub').put({});
					function linkStub() {
						user.get('who').put(stub, overwriteItem);
						function overwriteItem() {
							const itemKey = ref._.has || ref._.soul;
							user.get('who').get('all').get(itemKey).put({ boom: 'ah' }, checkItem);
							function checkItem() {
								user
									.get('who')
									.get('all')
									.map()
									.once((data) => {
										expect(data).to.be.ok();
										expect(data.what).to.not.be.ok();
										done();
									});
							}
						}
					}
				});
			});

			it("User's nodes must be signed when on user scope!", function (done) {
				/// https://github.com/amark/gun/issues/850
				/// https://github.com/amark/gun/issues/616
				this.timeout(9000);
				const gun = Gun();
				const user = gun.user();
				user.create('xavier2', 'password2');
				gun.on('auth', () => {
					user
						.get('testauthed')
						.get('arumf')
						.set({ this: 'is', an: { obj2: 'again2' } }, () => {
							const notsigned = [];
							Object.keys(gun._.graph).forEach((soul) => {
								// ignore '~pubkey' and '~@alias'
								if (soul[0] === '~' || soul.indexOf('~', 1) !== -1) {
									return;
								}
								notsigned.push(soul);
							});
							expect(notsigned.length).to.be(0); // every soul must contain the public key of the user
							done();
						});
				});
			});

			// Nodes in a user's graph must get souls derived from their path: ~pub/key/key/...
			describe('predictable souls', () => {
				const alice = {
					pub: 'sT1s6lOaUgia5Aiy_Qg_Z4ubCCVFDyGVJsi-i0VmKJI.UTmwQrcKxkHfw0lFK2bkVDaYbd4_2T1Gj-MONFMostM',
					priv: 'HUmmMsaphGuOsUHAGGg9HHrYOA5FCrsueY6QexE79AE',
					epub: 'MIPYx3rdRJbJSvtan0ruwIjMYaB5W7t42MJ4U1Y2jsk.HFNKa-LoIp5MPI-KFXZhvANjhAxL8dzgXWzLVhewtuk',
					epriv: '7X9rN1NxDYi9jtNU7daIA33__KYEIw3bN5amI-Rc5sw'
				};
				it("user's", (done) => {
					const gun = Gun();
					gun.on('auth', () => {
						gun
							.user()
							.get('z')
							.get('y')
							.get('x')
							.put({ c: { b: { a: 1 } } }, () => {
								setTimeout(() => {
									if (done.c) {
										return;
									}
									done.c = 1;
									const graph = gun._.graph;
									const soulPrefix = '~' + alice.pub + '/';
									expect(graph[soulPrefix + 'z']).to.be.ok();
									expect(graph[soulPrefix + 'z/y']).to.be.ok();
									expect(graph[soulPrefix + 'z/y/x']).to.be.ok();
									expect(graph[soulPrefix + 'z/y/x/c']).to.be.ok();
									expect(graph[soulPrefix + 'z/y/x/c/b']).to.be.ok();
									done();
								}, 200);
							});
					});
					gun.user().auth(alice);
				});

				it('user mix', (done) => {
					const gun = Gun();
					gun.on('auth', async () => {
						if (done.a) {
							return;
						}
						done.a = 1;
						let ackCount = 0;
						const onAck = function () {
							check(++ackCount);
						};
						const ref = gun.user().get('zasdf').put({ a: 9 }, onAck);
						const chain = gun.user().get('zfdsa').get('y').get('x').get('c').put(ref, onAck);
						chain.get('foo').get('bar').put('yay', onAck);
						ref.get('foo').get('ah').put(1, onAck);
						function check() {
							if (ackCount !== 4) {
								return;
							}
							setTimeout(() => {
								if (done.c) {
									return;
								}
								done.c = 1;
								const graph = gun._.graph;
								const userSoul = '~' + alice.pub;
								expect(Object.keys(graph[userSoul]).sort()).to.be.eql(['_', 'zasdf', 'zfdsa'].sort());
								expect(Object.keys(graph[userSoul + '/zasdf']).sort()).to.be.eql(['_', 'a', 'foo'].sort());
								expect(Object.keys(graph[userSoul + '/zasdf/foo']).sort()).to.be.eql(
									['_', 'bar', 'ah'].sort()
								);
								expect(Object.keys(graph[userSoul + '/zfdsa']).sort()).to.be.eql(['_', 'y'].sort());
								expect(Object.keys(graph[userSoul + '/zfdsa/y']).sort()).to.be.eql(['_', 'x'].sort());
								expect(Object.keys(graph[userSoul + '/zfdsa/y/x']).sort()).to.be.eql(['_', 'c'].sort());
								expect(graph[userSoul + '/zfdsa'].y.indexOf('/zfdsa/y"') > 0).to.be.ok();
								expect(graph[userSoul + '/zfdsa/y'].x.indexOf('/zfdsa/y/x"') > 0).to.be.ok();
								expect(graph[userSoul + '/zfdsa/y/x'].c.indexOf('/zasdf"') > 0).to.be.ok();
								done();
							}, 100);
						}
					});
					gun.user().auth(alice);
				});

				it('user thread', (done) => {
					// this does not fully replicate the issue it was written for
					const gun = Gun();
					gun.on('auth', async () => {
						if (done.a) {
							return;
						}
						done.a = 1;
						const thread = gun.user().get('pchat').get('their.pub');
						const encrypted = await SEA.encrypt('hi', 'secret');
						const msg = { msg: encrypted };
						thread.get('2020').put(msg, () => {
							if (done.c) {
								return;
							}
							done.c = 1;
							const graph = gun._.graph;
							const soulPrefix = '~' + alice.pub + '/';
							expect(Object.keys(graph[soulPrefix + 'pchat/their.pub/2020']).sort()).to.be.eql(
								['_', 'msg'].sort()
							);
							expect(graph[soulPrefix + '2020']).to.not.be.ok();
							done();
						});
					});
					gun.user().auth(alice);
				});
			});
		});

		describe('CERTIFY', () => {
			const gun = Gun();
			const user = gun.user();

			it('Certify: Simple', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const bob = await SEA.pair();
					const dave = await SEA.pair();
					const cert = await SEA.certify(bob, { '*': 'private' }, alice);

					user.leave();
					user.auth(bob, () => {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('private')
							.get('asdf')
							.get('qwerty')
							.put(
								data,
								() => {
									// Bob reads
									gun
										.get('~' + alice.pub)
										.get('private')
										.get('asdf')
										.get('qwerty')
										.once((readData) => {
											expect(readData).to.be(data);
											user.leave();
											// everyone reads
											gun
												.get('~' + alice.pub)
												.get('private')
												.get('asdf')
												.get('qwerty')
												.once((readData) => {
													expect(readData).to.be(data);
													user.auth(dave, () => {
														// Dave reads
														gun
															.get('~' + alice.pub)
															.get('private')
															.get('asdf')
															.get('qwerty')
															.once((readData) => {
																expect(readData).to.be(data);
																user.leave();
																done();
															});
													});
												});
										});
								},
								{ opt: { cert } }
							);
					});
				})();
			});

			it('Certify: Attack', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const bob = await SEA.pair();
					const cert = await SEA.certify(bob, { '*': 'private' }, alice);

					user.leave();
					user.auth(bob, () => {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('wrongway')
							.get('asdf')
							.get('qwerty')
							.put(
								data,
								(ack) => {
									expect(ack.err).to.be.ok();
									user.leave();
									done();
								},
								{ opt: { cert } }
							);
					});
				})();
			});

			it('Certify: Public inbox', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const bob = await SEA.pair();
					const cert = await SEA.certify(
						'*',
						[
							{ '*': 'test', '+': '*' },
							{ '*': 'inbox', '+': '*' }
						],
						alice
					);
					user.leave();
					user.auth(bob, () => {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('inbox')
							.get(user.is.pub)
							.put(
								data,
								(ack) => {
									expect(ack.err).to.not.be.ok();
									user.leave();
									done();
								},
								{ opt: { cert } }
							);
					});
				})();
			});

			it('Certify: Expiry', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const bob = await SEA.pair();
					const cert = await SEA.certify(bob, { '*': 'private' }, alice, null, {
						expiry: Gun.state() - 100 // expired 100 milliseconds ago
					});

					user.leave();
					user.auth(bob, () => {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('private')
							.get('asdf')
							.get('qwerty')
							.put(
								data,
								(ack) => {
									expect(ack.err).to.be.ok();
									user.leave();
									done();
								},
								{ opt: { cert } }
							);
					});
				})();
			});

			it('Certify: Path or Key must contain Certificant Pub', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const bob = await SEA.pair();
					const cert = await SEA.certify(bob, { '*': 'private', '+': '*' }, alice);

					user.leave();
					user.auth(bob, () => {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('private')
							.get('wrongway')
							.put(
								data,
								(ack) => {
									expect(ack.err).to.be.ok();
									gun
										.get('~' + alice.pub)
										.get('private')
										.get(bob.pub)
										.get('today')
										.put(
											data,
											(ack) => {
												expect(ack.err).to.not.be.ok();
												gun
													.get('~' + alice.pub)
													.get('private')
													.get(bob.pub)
													.get('today')
													.once((readData) => {
														expect(readData).to.be(data);
														user.leave();
														done();
													});
											},
											{ opt: { cert } }
										);
								},
								{ opt: { cert } }
							);
					});
				})();
			});

			it('Certify: Advanced - Block', (done) => {
				(async function () {
					const alice = await SEA.pair();
					const dave = await SEA.pair();
					const bob = await SEA.pair();
					const cert = await SEA.certify(bob, { '*': 'private' }, alice, null, {
						expiry: Gun.state() + 5000, // expires in 5 seconds
						block: 'block' // path to block in Alice's graph
					});

					// Alice points her block to Dave's graph
					await user.auth(alice);
					if (user.is) {
						await user.get('block').put({ '#': '~' + dave.pub + '/block' });
						await user.leave();
					}

					// Dave logins, he adds Bob to his block, which is connected to the certificate that Alice issued for Bob
					await user.auth(dave);
					if (user.is) {
						await user.get('block').get(bob.pub).put(true);
						await user.leave();
					}

					// Bob logins and tries to hack Alice
					await user.auth(bob);
					if (user.is) {
						const data = Gun.state().toString(36);
						gun
							.get('~' + alice.pub)
							.get('private')
							.get('asdf')
							.get('qwerty')
							.put(
								data,
								(ack) => {
									expect(ack.err).to.be.ok();
									user.leave();
									done();
								},
								{ opt: { cert } }
							);
					}
				})();
			});
		});

		describe('Frozen', () => {
			it('Across spaces', (done) => {
				// Data under a '#' soul is content addressed: anybody may add it, but only under its own hash.
				const gun = Gun();
				const user = gun.user();

				user.create('alice/as', 'password', async (ack) => {
					expect(ack.err).to.not.be.ok();
					const data = 'hello world';
					const hash = await SEA.work(data, null, null, { name: 'SHA-256' });
					const users = gun.get('#users');
					users.get('not the hash').put('forged', (ack) => {
						expect(ack.err).to.be.ok();
						users.get(hash).put(data, (ack) => {
							expect(ack.err).to.not.be.ok();
							users.map().once((value, key) => {
								expect(key).to.be(hash);
								expect(value).to.be(data);
								done();
							});
						});
					});
				});
			});
		});
	});
})();
