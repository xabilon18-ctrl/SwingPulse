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
const c = vm.createContext({ namesData, ALSO_IN_GROUP: {} });
vm.runInContext(source.slice(start, end) + '\nthis.matchesSearch = matchesSearch;', c);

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
console.log('search_topics_test: ok');
