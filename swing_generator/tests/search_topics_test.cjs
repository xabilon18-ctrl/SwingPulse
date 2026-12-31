// Topic searches (2026-12-30): "gold" and "South Africa" list what a row is
// linked to, read from Instruments.txt, never the letters (GOLDman Sachs).
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../webapp/static/js/app.js'), 'utf8');
const start = source.indexOf('  const SEARCH_ALIASES');
const end = source.indexOf('  // ── Signal code helpers', start);
assert.ok(start > 0 && end > start, 'the search matcher is in app.js');
const namesData = { GS: 'Goldman Sachs Group, Inc.', NGPLT: 'NewGold Platinum ETF', NGPLD: 'NewGold Palladium ETF', SO: 'Southern Company' };
const POWER_INDUSTRIES = new Set(['Utilities - Regulated Electric', 'Utilities - Independent Power Producers', 'Utilities - Diversified']);
const c = vm.createContext({ namesData, ALSO_IN_GROUP: {}, POWER_INDUSTRIES });
vm.runInContext(source.slice(start, end) + '\nthis.matchesSearch = matchesSearch; this.words = SEARCH_WORDS;', c);

const rows = fs.readFileSync(path.join(__dirname, '../../Instruments.txt'), 'utf8').split('\n')
  .filter(l => /^\d+\s*\|/.test(l)).map(l => l.split('|').map(x => x.trim()))
  .map(([, , instrument_name, group, sector, industry]) => ({ instrument_name, group, sector, industry }));
const find = q => rows.filter(d => c.matchesSearch(d, q)).map(d => d.instrument_name).sort();

const gold = ['ABX', 'AEM', 'ANG', 'ARI', 'DRD', 'ETFGLD', 'FRES', 'GFI', 'GLD_ZA', 'GOLD', 'HAR', 'NEM', 'PAN', 'SSW', 'WPM'];
for (const q of ['gold', 'Gold', ' gold ', 'gold shares', 'gold stocks']) assert.deepEqual(find(q), gold, q);
assert.deepEqual(find('goldman'), ['GS'], 'Goldman is still found by name');

const za = find('South Africa');
for (const q of ['south african', 'South African shares', 'south  african stocks', 'south afr', 'sa shares', 'JSE', 'jse shares']) assert.deepEqual(find(q), za, q);
const jse = rows.filter(d => d.group === 'JSE').map(d => d.instrument_name);
assert.ok(jse.length >= 45 && jse.every(n => za.includes(n)), 'every JSE row');
assert.deepEqual(za.filter(n => !jse.includes(n)), ['EURZAR', 'GBPZAR', 'SA40', 'USDZAR', 'ZARJPY', 'ZAR_IDX'].sort());
assert.deepEqual(find('southern'), ['SO'], 'a longer word is an ordinary search');

// Everyday words for an industry (user, 2026-12-31: "when I say pharmaceuticals").
const by = test => rows.filter(test).map(d => d.instrument_name).sort();
const drugs = by(d => /^Drug Manufacturers/.test(d.industry)), biotech = by(d => d.industry === 'Biotechnology');
for (const q of ['pharmaceuticals', 'Pharma', 'pharmaceutical stocks', 'drug makers']) assert.deepEqual(find(q), drugs, q);
for (const q of ['biotech', 'Biotechnology', 'biotech shares']) assert.deepEqual(find(q), biotech, q);
assert.ok(['PFE', 'LLY', 'NOVN'].every(n => drugs.includes(n)) && ['AMGN', 'BIIB', 'VRTX', 'GILD', 'XBI', 'IBB'].every(n => biotech.includes(n)));
const etfs = ['AI_INDX', 'BCHAIN_NFT', 'ETFGLD', 'EV_INDX', 'FAANGS_10', 'GLD_ZA', 'IBB', 'NGPLD', 'NGPLT', 'XBI'];
for (const q of ['ETF', 'etfs', 'exchange traded funds']) assert.deepEqual(find(q), etfs, q);
assert.deepEqual(find('biotech etf'), ['IBB', 'XBI']);
assert.ok(drugs.every(n => find('pharmac').includes(n)), 'already while it is typed');
assert.deepEqual(find('electricity'), find('power'));
const energy = find('energy');
assert.ok(['WTI', 'CVX', 'DUK', 'CEG', ...find('power')].every(n => energy.includes(n)), 'energy: ' + energy.join(' '));
assert.ok(!find('tech').some(n => biotech.includes(n)) && find('tech').includes('MSFT'), 'tech is not biotech');
for (const { words } of c.words) for (const w of words) assert.ok(find(w).length, `"${w}" finds nothing`);
// Any label typed whole finds every stock that has it, and a ticker finds itself.
for (const k of ['industry', 'sector']) for (const v of new Set(rows.filter(d => d.sector !== 'Crypto').map(d => d[k]))) {
  const got = new Set(find(v));
  assert.deepEqual(by(d => d[k] === v && !got.has(d.instrument_name)), [], `${k} ${v}`);
}
assert.deepEqual(by(d => !c.matchesSearch(d, d.instrument_name)), []);
console.log('search_topics_test: ok');
