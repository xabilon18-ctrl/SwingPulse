const assert = require('node:assert/strict');
const pt = require('../webapp/static/js/modules/position-tool.js');
const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// Sizes and quote currencies.
assert.equal(pt.spec('EURAUD', 'Currency').q, 'AUD');
assert.equal(pt.spec('EURAUD', 'Currency').min, 1000);
assert.equal(pt.spec('USDJPY', 'Currency').pip, 0.01);
assert.equal(pt.spec('GOLD', 'Commodity').unit, 'oz');
assert.equal(pt.spec('ETHUSD', 'Crypto').min, 0.02);
assert.equal(pt.spec('ZAR_IDX', 'Currency').q, null);
assert.equal(pt.quoteCcy('AGL', 'JSE'), null);

// Rand rates: direct, inverse and through USD.
const prices = { USDZAR: 17.4, AUDUSD: 0.66, USDCHF: 0.84, EURZAR: 20.1, ZARJPY: 8.5 };
const px = n => prices[n] ?? null;
close(pt.zarRate('USD', px).v, 17.4);
close(pt.zarRate('AUD', px).v, 0.66 * 17.4);
close(pt.zarRate('CHF', px).v, 17.4 / 0.84);
close(pt.zarRate('EUR', px).v, 20.1);
close(pt.zarRate('JPY', px).v, 1 / 8.5, 1e-6);
assert.equal(pt.zarRate('ZAR', px).v, 1);
assert.equal(pt.zarRate('NOK', px), null);

// Swap charges: Mon 30 Nov 2026 + 2 nights = 2; Wed 11 Nov + 1 night = 3; crypto every night.
assert.equal(pt.charges(new Date(2026, 10, 30), 2, 'fx'), 2);
assert.equal(pt.charges(new Date(2026, 10, 11), 1, 'fx'), 3);
assert.equal(pt.charges(new Date(2026, 10, 28), 7, 'fx'), 7);
assert.equal(pt.charges(new Date(2026, 10, 28), 7, 'daily'), 7);

// The user's EURAUD sell, checked against XM: 6.41 AUD at 11.526 = R73.88.
const sp = pt.spec('EURAUD', 'Currency');
const base = { name: 'EURAUD', p: 1.64505, tp: 1.63864, sl: 1.65105, amt: 1000, bal: 278.40, risk: 2, hold: 0 };
let r = pt.evaluate(base, sp, 11.526, 1.63857, new Date(2026, 11, 2));
assert.equal(r.dir, 'sell');
assert.ok(r.stopOk);
close(r.profitZ, 73.88);
close(r.lossZ, 69.16);
close(r.nowZ, 74.69);
close(r.pctBal, 24.84);
close(r.winBE, 48.35);
assert.equal(r.sized, 0, '2% of R278.40 allows only 80 EUR at a 60-pip stop, below one 100-unit step');

// Pyramid: the worst stage stays the first trade; profit at target grows.
r = pt.evaluate({ ...base, adds: [{ p: 1.64249, amt: 1000, sl: 1.64505 }, { p: 1.64095, amt: 1000, sl: 1.64249 }] }, sp, 11.526, null, new Date(2026, 11, 2));
close(r.stages[1].z, -29.51);
close(r.stages[2].z, 11.76);
close(r.profitZ, 144.88);
close(r.lossZ, 69.16);
assert.deepEqual(r.issues, []);

// A widened stop after adding is flagged, and so is the bigger stage loss.
r = pt.evaluate({ ...base, adds: [{ p: 1.64249, amt: 1000, sl: 1.65200 }] }, sp, 11.526, null, new Date(2026, 11, 2));
assert.ok(r.issues.some(s => /further away/.test(s)));
assert.ok(r.issues.some(s => /more than the first trade/.test(s)));

// Swaps: 30 days of the EURAUD sell from Wed 2 Dec = 32 charges x R0.145.
r = pt.evaluate({ ...base, hold: 30, opened: '2026-12-02' }, sp, 11.526, null, new Date(2026, 11, 2));
assert.equal(r.nights, 32);
close(r.swapZ, 4.64);

// Wrong-side stop.
r = pt.evaluate({ ...base, sl: 1.64000 }, sp, 11.526, null, new Date(2026, 11, 2));
assert.equal(r.stopOk, false);
assert.ok(r.issues[0].includes('wrong side'));
console.log('position tool: ok');
