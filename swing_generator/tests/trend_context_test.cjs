const assert = require('node:assert/strict');
const t = require('../webapp/static/js/modules/trend-context.js');
const gold = { instrument_name: 'GOLD', date: '2026-10-09', close: 4216.299805, ma_500: 3794.025993, trend_direction: 'DOWNTREND', h3_close: 4185.20, h3_ma_500: 4245.18 };
const pound = { instrument_name: 'GBPMXN', date: '2026-10-09', close: 24.311399, ma_500: 24.559292, trend_direction: 'NEUTRAL', h3_close: 24.31, h3_ma_500: 23.49 };
// 3H is the setup timeframe since 2026-12-16 (2H from 2026-12-12, when 1H was
// hidden; 1H since 4H was removed on 2026-11-04). Under node there is no page
// table: SIGNAL_TF is 3H.
assert.equal(t.SIGNAL_TF, '3H');
assert.equal(t.SIGNAL_PREFIX, 'h3_');
const channels = { workflow:{'3H':{GOLD:{direction:'DOWNTREND'},GBPMXN:{direction:'UPTREND'}}}, tf: { D: { GOLD: 'UPTREND', GBPMXN: 'DOWNTREND' }, '4H': { GOLD: 'DOWNTREND', GBPMXN: 'UPTREND' }, '3H': { GOLD: 'DOWNTREND', GBPMXN: 'UPTREND' } } };
assert.equal(t.main(gold), t.UP, 'Main trend follows the completed Daily close against Daily MA500, not an existing ribbon label');
assert.equal(t.main(pound), t.DOWN);
for (const tf of ['D', '3H']) {
  assert(t.matches(gold, channels, {main:t.UP,tf}));
  assert(!t.matches(gold, channels, {main:t.DOWN,tf}));
  assert(t.matches(pound, channels, {main:t.DOWN,tf}));
}
assert.equal(t.context(gold, channels).h1Relation, 'minor');
assert.equal(t.context(pound, channels).h1Relation, 'minor');
assert.equal(t.context(gold, channels).h4Relation, undefined, 'no 4H relation any more');
// A minor swing that began at the Daily 50 counts on 3H (swingDirection).
assert.equal(t.native(gold,'3H',{workflow:{'3H':{GOLD:{direction:'UPTREND',swingDirection:'DOWNTREND'}}}}),t.DOWN);
assert.equal(t.relationship(t.UP,t.UP),'aligned');
assert.equal(t.relationship(t.DOWN,t.DOWN),'aligned');
assert.equal(t.native(gold,'4H',{tf:{D:channels.tf.D}}),t.UNKNOWN,'Missing native data cannot fall back to Daily');
assert.equal(t.relationship(t.UP,t.UNKNOWN),'unknown');
assert.equal(t.main({...gold,close:'',ma_500:100}),t.UNKNOWN);
assert.equal(t.main({...gold,close:100,ma_500:100,established_trend:t.UP}),t.UNKNOWN,'Old ribbon latch is not a confirmed Daily-500 state');
assert.equal(t.main({...gold,close:100,ma_500:100},t.UP),t.UP);
assert.equal(t.main({...gold,close:100,ma_500:100},t.DOWN),t.DOWN);
assert.equal(t.main({...gold,quote:1,forming:{c:1},h1_close:1}),t.UP,'Quotes and forming bars cannot change the confirmed Daily state');
assert.equal(t.distance(105,100),5);
assert.equal(t.distance('',100),null);
assert.equal(t.distance(100,0),null);
assert.equal(t.native(gold,'4H',{tf:{'4H':{GOLD:t.UP}}}),t.UNKNOWN,'Legacy channel classification cannot supply the setup direction');
assert.equal(t.native(gold,'3H',null),t.DOWN,'Completed native 3H values work without channel geometry');
assert.equal(t.native(gold,'1H',channels),t.UNKNOWN,'hidden 1H has no native read');
assert.equal(t.native({...gold,h1_close:1,h1_ma_500:2,h3_close:''},'3H',null),t.UNKNOWN,'3H never borrows the 1H columns');
for (const tf of ['W','M']) assert.equal(t.native(gold,tf,channels),t.UNKNOWN,`${tf} has no native read and never borrows the 3H columns`);
console.log('PASS: Daily main trend, independent chart directions, consistent filters and missing-data handling');
// 2H is a chart only since 2026-12-16: no native read, even with 2H-like columns.
assert.equal(t.native({...gold,h2_close:1,h2_ma_500:2},'2H',null),t.UNKNOWN,'2H has no native read');
