const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const preferences = require('../webapp/static/js/modules/chart-preferences.js');
const geometry = require('../webapp/static/js/modules/grid-geometry.js');
const source = fs.readFileSync(path.join(__dirname, '../webapp/static/js/app.js'), 'utf8');
const code = source.slice(source.indexOf('  // One equal grid for every chart'), source.indexOf('  // ── Volume strip'));
const storage = new Map();
const context = () => {
  const disk = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const modules = { chartPreferences: preferences, gridGeometry: geometry };
  const c = vm.createContext({
    modules, window: { SwingPulseModules: modules },
    chartPreferences: preferences.create({ storage: disk, key: () => 'test-chart-preferences' }),
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    TF_BY_CODE: { '15m': {}, '1H': {}, '3H': {}, '6H': {}, D: {}, '3D': {}, W: {}, M: {}, Y: {} }, timeframe: '1H',
    tfMeta: () => ({ label: '1H' }),
    assetClassOf: item => item.asset_class,
    ladderIsCurrency: name => name === 'USDX' || name === 'EUR_IDX',
    instrumentByName: name => ({instrument_name:name,asset_class:name==='STOCK'?'Equity':name==='INDEX'?'Index':'Crypto'}),
    reelBarTimes: b => b.t.map(t => Date.parse(t)),
  });
  vm.runInContext(code, c);
  return c;
};
const c = context();
// Session gaps, holidays, missing bars and leap years must not make gaps uneven.
const t = [];
for (let ms = Date.UTC(2023, 0, 1); ms < Date.UTC(2026, 10, 1); ms += 864e5) {
  const d = new Date(ms);
  if (![0, 6].includes(d.getUTCDay()) && d.getUTCDate() !== 15) t.push(d.toISOString());
}
const b = { t };
// A round-the-clock feed (a bar every four hours) for the 1H grid checks
// below. 4H itself was removed permanently on 2026-11-07.
const t24 = [];
for (let ms = Date.UTC(2023, 0, 1); ms < Date.UTC(2026, 10, 1); ms += 4 * 36e5) t24.push(new Date(ms).toISOString());
const b24 = { t: t24 };
for (const [division, parts] of [['M', 12], ['Q', 4], ['H', 2], ['Y', 1]]) {
  assert.equal(c.reelSetGridDivision('1H', division), true);
  const lines = c.reelTimeGrid(b, '1H').filter(l => !l.fixedOnly);
  assert.equal(lines.filter(l => l.year === 2024).length, parts);
  const gap = lines[1].fi - lines[0].fi;
  for (let i = 2; i < lines.length; i++) assert.ok(Math.abs(lines[i].fi - lines[i - 1].fi - gap) < 1e-9, `${division}: equal spacing across year boundaries`);
  const panned = c.reelTimeGrid({ t: t.slice(50, 100), _src: b, _from: 50 }, '1H').filter(l => !l.fixedOnly);
  assert.equal(panned.length, lines.length);
  lines.forEach((l, i) => assert.ok(Math.abs(l.fi - 50 - panned[i].fi) < 1e-9, 'Panning must not move boundaries'));
  assert.ok(lines.some(l => l.future), 'Future divisions are projected');
  // Scrolled back past the oldest bar (a negative window start): the lines
  // already drawn stay where they are and earlier years get their own.
  const before = c.reelTimeGrid({ t: t.slice(0, 50), _src: b, _from: -600 }, '1H').filter(l => !l.fixedOnly);
  lines.forEach(l => assert.ok(before.some(p => Math.abs(l.fi + 600 - p.fi) < 1e-9), 'Scrolling back must not move boundaries'));
  assert.ok(before[0].fi <= 0, `${division}: divisions reach the left edge of the blank before the data`);
  assert.ok(before[0].year < lines[0].year, `${division}: earlier years are divided too`);
}
c.reelSetGridDivision('1H', 'Q');
c.reelSetGridDivision('D', 'H');
const reloaded = context();
assert.equal(reloaded.reelGridDivision('1H').code, 'Q');
assert.equal(reloaded.reelGridDivision('D').code, 'H');
assert.equal(reloaded.reelGridDivision('2H').code, 'M');
assert.equal(reloaded.reelSetGridDivision('1H', 'invalid'), false);
assert.equal(reloaded.reelTimeGrid({ t: [] }, '1H').length, 0);
assert.equal(reloaded.reelTimeGrid({ t: ['invalid', 'invalid'] }, '1H').length, 0);
assert.match(reloaded.reelTimeGridSwitchHtml(), /aria-pressed="true"/);
for (const division of ['M', 'Q', 'H', 'Y']) {
  c.reelSetGridDivision('1H', division);
  const lines = c.reelTimeGrid(b24, '1H');
  const gap = lines[1].fi - lines[0].fi;
  lines.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - lines[i + 1].fi - gap) < 1e-9, '1H grid gaps must be equal on a 24h feed'));
  const years = lines.filter(l => l.annual);
  assert.ok(years.length > 2, 'Yearly reference lines remain across every 1H grid choice on a 24h feed');
}
// 1H bold lines are one YEAR apart (user, 2026-11-01; they were quarters).
for (const tf of ['1H']) {
  for (const code of ['M', 'Q', 'H', 'Y']) {
    c.reelSetGridDivision(tf, code);
    const lines = c.reelTimeGrid(b, tf);
    const refs = lines.filter(l => l.annual);
    assert.ok(refs.length > 2, `1H ${code}: yearly bold lines present`);
    const gap = refs[1].fi - refs[0].fi;
    refs.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - refs[i + 1].fi - gap) < 1e-9, 'Permanent 1H years must be equal'));
    assert.ok(refs.every(l => /^\d{4}$/.test(l.label)), '1H bold lines are labelled by year');
    assert.ok(lines.every(l => !l.quarter && !l.admin), '1H has no bold quarter lines');
  }
}
for (const code of ['M', 'Q', 'H', 'Y']) {
  c.reelSetGridDivision('D', code);
  const refs = c.reelTimeGrid(b, 'D').filter(l => l.admin);
  const gap = refs[1].fi - refs[0].fi;
  refs.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - refs[i + 1].fi - gap) < 1e-9, 'Administration spans must be equal'));
  assert.ok(refs.some(l => l.label === '2025 · Trump II'));
}
assert.equal(c.reelSetGridDivision('1H', 'W'), false);
storage.delete('test-chart-preferences');
storage.set('swingpulse-grid-divisions', JSON.stringify({'1H':'W'}));
assert.equal(context().reelGridDivision('1H').code, 'M', 'Old weekly selections fall back to month');
assert.ok(c.reelTimeGrid(b, '2H').every(l => !l.week && !l.quarter && !l.admin), 'Ordinary years must not be bold');
// Each chart supplies its own market group; one visible stock must not choose
// the grid for neighbouring crypto/index charts or another timeframe.
const stock={asset_class:'Equity'}, index={asset_class:'Index'}, crypto={asset_class:'Crypto'};
c.reelSetGridDivision('1H','M','stocks');
c.reelSetGridDivision('1H','H','indices');
c.reelSetGridDivision('1H','Y','other');
c.reelSetGridDivision('D','Q','stocks');
for(const [item,code,parts] of [[stock,'M',12],[index,'H',2],[crypto,'Y',1]]) {
  const lines=c.reelTimeGrid(b24,'1H',item).filter(l=>!l.fixedOnly);
  assert.equal(lines.filter(l=>l.year===2024).length,parts);
  assert.ok(lines.every(l=>l.division===code));
  const gap=lines[1].fi-lines[0].fi;
  lines.slice(2).forEach((l,i)=>assert.ok(Math.abs(l.fi-lines[i+1].fi-gap)<1e-9));
}
assert.equal(c.reelTimeGrid(b,'D',stock).find(l=>!l.fixedOnly).division,'Q','another timeframe keeps its own grid');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Rates'}),'other');
// Index groups (user, 2026-12-19): each its own grid and swap, reading the
// indices' choice until set.
assert.equal(c.reelGridScope({asset_class:'Index',group:'US Index',instrument_name:'US100'}),'usIndices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'EU Index',instrument_name:'DAX'}),'usIndices','the DAX runs round the clock (Capital.com) and goes with the US');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'CHINA50'}),'usIndices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'SING25'}),'usIndices','SING25 is Capital.com only');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'NQTW'}),'euIndices','exchange hours stay with the EU');
assert.equal(c.reelGridScope({asset_class:'Index',group:'CA Index',instrument_name:'CAN60'}),'euIndices','Canada with the EU indices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'HANGSENG'}),'usIndices','HANGSENG runs round the clock');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'CHINAH'}),'euIndices','Asia on exchange hours with the EU indices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Africa Index',instrument_name:'SA40'}),'euIndices','Africa with the EU indices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Asia Index',instrument_name:'NI225'}),'usIndices','the Nikkei with the US indices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'US Index',instrument_name:'USDX'}),'ccyIndices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'Currency Index',instrument_name:'EUR_IDX'}),'ccyIndices');
assert.equal(c.reelGridScope({asset_class:'Index',group:'XM Index',instrument_name:'AI_INDX'}),'themeIndices');
// Per market (user, 2026-10-21: "Fx, crypto, commodities, stocks and brent as
// energy"): oil never shares a grid or swap with crypto, metals or currencies.
assert.equal(c.reelGridScope({asset_class:'Commodity',group:'Commodity',industry:'Energy',instrument_name:'BRENT'}),'energy');
assert.equal(c.reelGridScope({asset_class:'Commodity',group:'Commodity',industry:'Precious Metals'}),'commodities');
assert.equal(c.reelGridScope(crypto),'crypto');
assert.equal(c.reelGridScope({asset_class:'Currency',group:'Currency'}),'currency');
assert.equal(c.reelGridScope({asset_class:'Equity'}), 'stocks');
c.reelSetGridDivision('1H','Q','energy');
assert.equal(c.reelTimeGrid(b24,'1H',{asset_class:'Commodity',industry:'Energy'}).find(l=>!l.fixedOnly).division,'Q');
assert.equal(c.reelTimeGrid(b24,'1H',crypto).find(l=>!l.fixedOnly).division,'Y','An energy grid leaves crypto on the other-markets grid');
// Session-only 1H and Daily keep the market's choice.
c.reelSetGridDivision('1H', 'Q', 'indices');
assert.equal(c.reelTimeGrid(b, '1H', index).find(l => !l.fixedOnly).division, 'Q');
assert.match(c.reelTimeGridSwitchHtml('STOCK'),/data-grid-scope="stocks"/);
assert.match(c.reelTimeGridSwitchHtml('STOCK'),/data-grid-scope="stocks"/);
assert.match(c.reelTimeGridSwitchHtml('INDEX'),/Time grid · Indices/);
assert.equal(context().reelGridDivision('1H','stocks').code,'M');
assert.equal(context().reelGridDivision('1H','indices').code,'Q');
// Monthly (bars stamped on the 1st), back 2026-10-19:
// divided by administration TERM, every line equal (user: "divided by
// administration and not by year. All must be equal") — no year lines, no bold.
const weeks = [], months = [];
for (let ms = Date.UTC(2006, 0, 2); ms < Date.UTC(2026, 9, 12); ms += 7 * 864e5) weeks.push(new Date(ms).toISOString().slice(0, 10));
for (let y = 2006; y <= 2026; y++) for (let m = 0; m < 12 && (y < 2026 || m < 9); m++) months.push(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10));
for (const [tf, t] of [['M', months]]) {
  assert.equal(c.reelGridDivision(tf).code, 'T', `${tf} opens on the term grid`);
  const lines = c.reelTimeGrid({ t }, tf);
  assert.ok(lines.every(l => l.division === 'T' && !l.admin && !l.annual && !l.quarter && !l.fixedOnly), `${tf}: term lines only, all equal`);
  assert.deepEqual(lines.map(l => l.year).filter(y => y >= 2009 && y <= 2029), [2009, 2013, 2017, 2021, 2025, 2029]);
  assert.deepEqual(lines.filter(l => l.year >= 2009 && l.year <= 2025).map(l => l.label),
    ['2009 · Obama I', '2013 · Obama II', '2017 · Trump I', '2021 · Biden', '2025 · Trump II']);
  const y2025 = lines.find(l => l.year === 2025);
  assert.ok(Math.abs(y2025.fi - t.findIndex(d => d >= '2025-01-01')) < 1, `${tf} 2025 line on its bar`);
  const gap = lines[1].fi - lines[0].fi;
  lines.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - lines[i + 1].fi - gap) < 1e-9, `${tf} terms are equal`));
  lines.slice(1).forEach((l, i) => assert.notEqual(l.par, lines[i].par, `${tf} shading alternates term by term`));
}
// Term is offered on the slow charts only, and Daily keeps its bold terms.
c.timeframe = 'M';
assert.match(c.reelTimeGridSwitchHtml(), /data-division="T"/);
c.timeframe = '1H';
assert.doesNotMatch(c.reelTimeGridSwitchHtml(), /data-division="T"/);
assert.ok(c.reelTimeGrid({ t: weeks }, 'D').some(l => l.admin), 'Daily keeps its term lines');
// Half term (user, 2026-10-28: "add 1/2 a term under time grid"): a line
// every two years from 2025, on the slow charts only, beside Term.
c.timeframe = 'M';
assert.match(c.reelTimeGridSwitchHtml(), /data-division="T2"[^>]*>½T</);
assert.ok(c.reelTimeGridSwitchHtml().indexOf('data-division="T2"') < c.reelTimeGridSwitchHtml().indexOf('data-division="T"'), '½T sits before T');
c.timeframe = '1H';
assert.doesNotMatch(c.reelTimeGridSwitchHtml(), /data-division="T2"/);
for (const [tf, t] of [['M', months], ['D', weeks]]) {
  assert.equal(c.reelSetGridDivision(tf, 'T2'), true);
  assert.equal(c.reelGridDivision(tf).code, 'T2');
  const lines = c.reelTimeGrid({ t }, tf), half = lines.filter(l => !l.fixedOnly);
  assert.ok(half.every(l => l.division === 'T2'), `${tf}: half-term lines`);
  assert.deepEqual(half.map(l => l.year).filter(y => y >= 2013 && y <= 2029), [2013, 2015, 2017, 2019, 2021, 2023, 2025, 2027, 2029]);
  assert.deepEqual(half.filter(l => l.year >= 2021 && l.year <= 2027).map(l => l.label),
    ['2021 · Biden', '2023 · 2nd half', '2025 · Trump II', '2027 · 2nd half']);
  const gap = half[1].fi - half[0].fi;
  half.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - half[i + 1].fi - gap) < 1e-9, `${tf} half terms are equal`));
  half.slice(1).forEach((l, i) => assert.notEqual(l.par, half[i].par, `${tf} shading alternates`));
}
assert.ok(c.reelTimeGrid({ t: weeks }, 'D').some(l => l.admin), 'Daily keeps its bold term lines under half terms');
// Ten and twenty years (user, 2026-10-28: "Add 5 and 10 time grids for months
// only", then "Replace the monthy time grid 5y for Mothly with 20y"): Monthly
// only, after T; ten years on the decades, twenty on 2000/2020/2040. 5Y is gone.
c.timeframe = 'M';
const mHtml = c.reelTimeGridSwitchHtml();
assert.doesNotMatch(mHtml, /data-division="Y5"/, '5Y was replaced');
assert.equal(c.reelSetGridDivision('M', 'Y5'), false, 'Y5 is no longer a choice');
assert.match(mHtml, /data-division="Y10"[^>]*>10Y</);
assert.match(mHtml, /data-division="Y20"[^>]*>20Y</);
assert.ok(mHtml.indexOf('data-division="T"') < mHtml.indexOf('data-division="Y10"')
  && mHtml.indexOf('data-division="Y10"') < mHtml.indexOf('data-division="Y20"'), 'T, 10Y, 20Y in order');
for (const tf of ['D', '1H']) {
  c.timeframe = tf;
  assert.doesNotMatch(c.reelTimeGridSwitchHtml(), /data-division="Y(?:10|20|40|80|160)"/, `no 10Y-160Y on ${tf}`);
}
// 40, 80 and 160 years: Yearly only (user, 2026-11-29), not Monthly.
assert.doesNotMatch(mHtml, /data-division="Y(?:40|80|160)"/, 'no 40Y/80Y/160Y on Monthly');
{
  const years = []; for (let y = 2001; y <= 2026; y++) years.push(`${y}-01-01`);
  // Data 2001-2026: the first line is the one at or before the data (2000).
  for (const [code, span, want] of [['Y40', 40, [2000, 2040, 2080]], ['Y80', 80, [2000, 2080, 2160]], ['Y160', 160, [2000, 2160, 2320]]]) {
    const lines = geometry.timeGrid({ t: years }, 'Y', { barTimes: x => x.t.map(Date.parse), slots: 400, getDivision: () => ({ code, parts: 1 / span }) });
    assert.deepEqual(lines.map(l => l.year).filter(y => y >= want[0] && y <= want[2]), want, `${code} lines fall on ${want}`);
    assert.equal(lines.find(l => l.year === 2000).label, '2000');
    lines.slice(1).forEach((l, i) => {
      assert.ok(Math.abs(l.fi - lines[i].fi - span) < 1e-9, `${code} parts are equal`);
      assert.notEqual(l.par, lines[i].par, `${code} shading alternates`);
    });
  }
}
for (const [code, want] of [['Y10', [2000, 2010, 2020, 2030, 2040]], ['Y20', [2000, 2020, 2040]]]) {
  assert.equal(c.reelSetGridDivision('M', code), true);
  assert.equal(context().reelGridDivision('M').code, code, `${code} is saved`);
  const lines = c.reelTimeGrid({ t: months }, 'M');
  assert.ok(lines.every(l => l.division === code && !l.fixedOnly && !l.admin), `${code}: its own lines only`);
  assert.deepEqual(lines.map(l => l.year).filter(y => y >= 2000 && y <= 2040), want);
  assert.equal(lines.find(l => l.year === 2020).label, '2020');
  const y2020 = lines.find(l => l.year === 2020);
  assert.ok(Math.abs(y2020.fi - months.indexOf('2020-01-01')) < 1, `${code} 2020 line on its bar`);
  assert.ok(lines.some(l => l.future), `${code}: the next line is projected`);
  const gap = lines[1].fi - lines[0].fi;
  lines.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - lines[i + 1].fi - gap) < 1e-9, `${code} parts are equal`));
  lines.slice(1).forEach((l, i) => assert.notEqual(l.par, lines[i].par, `${code} shading alternates`));
}
// Quarter thirds (2026-11-02): a switch on the Q grid adds two lines per
// quarter at exactly 1/3 and 2/3, unlabelled, outside the shading, and
// changes nothing else.
{
  const q = context();
  q.reelSetGridDivision('1H', 'Q', 'other');
  const before = q.reelTimeGrid(b, '1H');
  assert.equal(before.some(l => l.third), false, 'Thirds are off by default');
  assert.equal(q.chartPreferences.setThirds('1H', true, 'other'), true);
  const after = q.reelTimeGrid(b, '1H');
  const thirds = after.filter(l => l.third), quarters = after.filter(l => !l.fixedOnly);
  assert.deepEqual(after.filter(l => !l.third), before, 'Quarter lines, labels and permanent lines are unchanged');
  assert.equal(thirds.filter(l => l.year === 2024).length, 8, 'Two lines in each of four quarters');
  assert.ok(thirds.every(l => l.fixedOnly && !l.label), 'Thirds carry no label and no shading');
  const step = quarters[1].fi - quarters[0].fi;
  for (const l of thirds) {
    const qi = quarters.find(x => x.year === l.year && x.part === l.part);
    const off = (l.fi - qi.fi) / step;
    assert.ok(Math.abs(off - 1 / 3) < 1e-9 || Math.abs(off - 2 / 3) < 1e-9, 'Thirds split the quarter equally');
  }
  // Remembered across a division change and a reload; shown on Q only.
  q.reelSetGridDivision('1H', 'M', 'other');
  assert.equal(q.reelTimeGrid(b, '1H').some(l => l.third), false, 'No thirds on the Month grid');
  q.reelSetGridDivision('1H', 'Q', 'other');
  assert.equal(context().reelTimeGrid(b, '1H').some(l => l.third), true, 'The switch is saved');
  // Per market: a stock switch leaves the other markets alone.
  q.chartPreferences.setThirds('1H', false, 'other');
  q.reelSetGridDivision('1H', 'Q', 'stocks');
  q.chartPreferences.setThirds('1H', true, 'stocks');
  assert.equal(q.reelTimeGrid(b, '1H', { asset_class: 'Equity' }).some(l => l.third), true);
  assert.equal(q.reelTimeGrid(b, '1H', { asset_class: 'Crypto' }).some(l => l.third), false);
  // The flag survives the sync merge and is dropped when not strictly true.
  const snap = q.chartPreferences.snapshot();
  assert.equal(snap.stockGrids['1H'].thirds, true);
  assert.equal(preferences.clean({ grids: { '1H': { division: 'Q', modifiedAt: 1, thirds: 'yes' } } }).grids['1H'].thirds, undefined);
}
// The time ahead (user, 2026-11-29, Yearly pinched out: "the time ahead is
// not projected ... the shading should also apply"): given the window's width
// in bars, the lines run to its right edge, still equal and still alternating
// their shading; without it, the fixed horizon (2066 for 20Y) as before.
{
  const years = []; for (let y = 2001; y <= 2026; y++) years.push(`${y}-01-01`);
  const yb = { t: years };
  const plain = geometry.timeGrid(yb, 'Y', { barTimes: x => x.t.map(Date.parse), getDivision: () => ({ code: 'Y20', parts: 1 }) });
  assert.equal(Math.max(...plain.map(l => l.year)), 2060, 'no window width: 20Y lines stop at the fixed horizon');
  const wide = geometry.timeGrid(yb, 'Y', { barTimes: x => x.t.map(Date.parse), slots: 1000, getDivision: () => ({ code: 'Y20', parts: 1 }) });
  const last = wide[wide.length - 1];
  assert.ok(last.fi >= 1000 - 20, 'a 1000-slot window has 20Y lines to its right edge: last at ' + last.fi);
  assert.ok(wide.filter(l => l.future).length > 40, '20Y lines over the time ahead: ' + wide.filter(l => l.future).length);
  wide.slice(1).forEach((l, i) => {
    assert.ok(Math.abs(l.fi - wide[i].fi - 20) < 1e-9, '20Y lines stay equal over the time ahead');
    assert.notEqual(l.par, wide[i].par, 'the shading alternates over the time ahead');
  });
  // Other grids too (one line per year here).
  const yearly = geometry.timeGrid(yb, 'Y', { barTimes: x => x.t.map(Date.parse), slots: 300, getDivision: () => ({ code: 'Y', parts: 1 }) });
  assert.ok(yearly[yearly.length - 1].fi >= 300 - 1, 'a 1-year grid reaches the right edge too');
}
console.log('PASS: the time ahead carries lines and shading to the window edge');
console.log('PASS: quarter thirds switch');
// Half-year thirds (user, 2026-12-16: "divide the half time grid into 3 ...
// 2 months, 2 months, 2 months"): the same switch on the H grid, lines at
// exactly 1/3 and 2/3 of each half (months 2 and 4), nothing else changed.
{
  const q = context();
  q.reelSetGridDivision('D', 'H', 'other');
  const before = q.reelTimeGrid(b, 'D');
  assert.equal(before.some(l => l.third), false, 'Half-year thirds are off by default');
  assert.equal(q.chartPreferences.setThirds('D', true, 'other'), true);
  const after = q.reelTimeGrid(b, 'D');
  const thirds = after.filter(l => l.third), halves = after.filter(l => !l.fixedOnly);
  assert.deepEqual(after.filter(l => !l.third), before, 'Half-year lines, labels and permanent lines are unchanged');
  assert.equal(thirds.filter(l => l.year === 2024).length, 4, 'Two lines in each of two halves');
  assert.ok(thirds.every(l => l.fixedOnly && !l.label), 'Thirds carry no label and no shading');
  const step = halves[1].fi - halves[0].fi;
  for (const l of thirds) {
    const hi = halves.find(x => x.year === l.year && x.part === l.part);
    const off = (l.fi - hi.fi) / step;
    assert.ok(Math.abs(off - 1 / 3) < 1e-9 || Math.abs(off - 2 / 3) < 1e-9, 'Thirds split the half-year equally (2 months each)');
  }
  q.reelSetGridDivision('D', 'M', 'other');
  assert.equal(q.reelTimeGrid(b, 'D').some(l => l.third), false, 'No thirds on the Month grid');
  // Year thirds (user, 2026-12-16: "the yearly time grid ... 4, 8, 12"):
  // months 4 and 8 of each year, the year lines and bold term lines unchanged.
  q.reelSetGridDivision('D', 'Y', 'other');
  const yAfter = q.reelTimeGrid(b, 'D');
  q.chartPreferences.setThirds('D', false, 'other');
  const yBefore = q.reelTimeGrid(b, 'D');
  assert.equal(yBefore.some(l => l.third), false, 'Year thirds follow the switch');
  assert.deepEqual(yAfter.filter(l => !l.third), yBefore, 'Year lines, labels and term lines are unchanged');
  const yThirds = yAfter.filter(l => l.third), years = yAfter.filter(l => !l.fixedOnly);
  assert.equal(yThirds.filter(l => l.year === 2024).length, 2, 'Two lines in each year');
  assert.ok(yThirds.every(l => l.fixedOnly && !l.label), 'Thirds carry no label and no shading');
  const yStep = years[1].fi - years[0].fi;
  for (const l of yThirds) {
    const yi = years.find(x => x.year === l.year);
    const off = (l.fi - yi.fi) / yStep;
    assert.ok(Math.abs(off - 1 / 3) < 1e-9 || Math.abs(off - 2 / 3) < 1e-9, 'Thirds split the year equally (4 months each)');
  }
}
console.log('PASS: half-year and year thirds switch');
// Term fourths (2026-11-04, user: "Each term into 4"): a switch on Daily's
// T grid adds a light, unlabelled line on each year inside a term, outside
// the shading; nothing else moves. Daily only.
{
  const q = context();
  const days = [];
  for (let ms = Date.UTC(2016, 0, 1); ms < Date.UTC(2026, 10, 1); ms += 864e5) {
    const d = new Date(ms);
    if (![0, 6].includes(d.getUTCDay())) days.push(d.toISOString().slice(0, 10));
  }
  const bd = { t: days };
  q.reelSetGridDivision('D', 'T', 'other');
  const before = q.reelTimeGrid(bd, 'D');
  assert.equal(before.some(l => l.fourth), false, 'Fourths are off by default');
  assert.equal(q.chartPreferences.setFourths('D', true, 'other'), true);
  const after = q.reelTimeGrid(bd, 'D');
  const fourths = after.filter(l => l.fourth), terms = after.filter(l => !l.fixedOnly);
  assert.deepEqual(after.filter(l => !l.fourth), before, 'Term lines, labels and bold term lines are unchanged');
  assert.deepEqual(fourths.filter(l => l.year >= 2025 && l.year < 2029).map(l => l.year), [2026, 2027, 2028], 'Three lines in the 2025 term, one a year');
  assert.ok(fourths.every(l => l.fixedOnly && !l.label), 'Fourths carry no label and no shading');
  const step = terms[1].fi - terms[0].fi;
  for (const l of fourths) {
    const start = terms.filter(x => x.fi <= l.fi + 1e-9).pop();
    if (!start) continue;
    const off = (l.fi - start.fi) / step;
    assert.ok([0.25, 0.5, 0.75].some(v => Math.abs(off - v) < 1e-9), 'Fourths split the term equally: ' + off);
  }
  // Under another grid, or on another timeframe, no fourths and no switch.
  q.reelSetGridDivision('D', 'Y', 'other');
  assert.equal(q.reelTimeGrid(bd, 'D').some(l => l.fourth), false, 'No fourths on the Year grid');
  q.reelSetGridDivision('D', 'T', 'other');
  assert.equal(context().reelTimeGrid(bd, 'D').some(l => l.fourth), true, 'The switch is saved and survives a division change');
  q.reelSetGridDivision('M', 'T', 'other');
  q.chartPreferences.setFourths('M', true, 'other');
  assert.equal(q.reelTimeGrid(bd, 'M').some(l => l.fourth), false, 'Daily only');
  assert.equal(q.chartPreferences.snapshot().grids['D'].fourths, true);
  assert.equal(preferences.clean({ grids: { D: { division: 'T', modifiedAt: 1, fourths: 'yes' } } }).grids['D'].fourths, undefined);
}
console.log('PASS: term fourths switch');
// 6H starts as a copy of 3H (user, 2026-12-26): each market's grid and split
// switches, once, never over a 6H choice, and the two are apart afterwards.
{
  const store = new Map(), p = preferences.create({ storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, key: () => 'k' });
  p.set('3H', 'Q', 'stocks'); p.setThirds('3H', true, 'stocks'); p.set('3H', 'H', 'crypto'); p.set('6H', 'Y', 'crypto');
  assert.equal(p.copyTf('3H', '6H'), 1);
  assert.equal(p.division('6H', 'stocks').code, 'Q'); assert.equal(p.thirds('6H', 'stocks'), true);
  assert.equal(p.division('6H', 'crypto').code, 'Y', 'a 6H choice is kept');
  p.set('3H', 'M', 'stocks');
  assert.equal(p.division('6H', 'stocks').code, 'Q', 'a later 3H change leaves 6H alone');
  assert.equal(p.copyTf('3H', '6H'), 0);
  const c = context();
  const shape = tf => c.reelTimeGrid(b, tf).map(l => [l.fi, l.label, !!l.annual]);
  assert.deepEqual(shape('6H'), shape('3H'), '6H draws the lines 3H draws');
}
// 3D (user, 2026-12-27: "a term, two terms, 10 years, 20 and 40"): those five
// and nothing else, opening on the term; two terms on no other chart.
{
  storage.clear();
  const c = context();
  const codes = tf => { c.timeframe = tf; return [...c.reelTimeGridSwitchHtml().matchAll(/data-division="(\w+)"/g)].map(m => m[1]); };
  assert.deepEqual(codes('3D'), ['T', 'T8', 'Y10', 'Y20', 'Y40']);
  assert.equal(c.reelGridDivision('3D', 'stocks').code, 'T');
  for (const tf of ['15m', '3H', '6H', 'D', 'M', 'Y']) assert.ok(!codes(tf).includes('T8'), `no two terms on ${tf}`);
  assert.equal(c.reelSetGridDivision('3D', 'T8'), true);
  const long = []; for (let ms = Date.UTC(2013, 0, 1); ms < Date.UTC(2026, 11, 1); ms += 4.2 * 864e5) long.push(new Date(ms).toISOString());
  // Each in four (same day: 1, 2, 2.5, 5 and 10 years), until switched off.
  const perYear = geometry.yearFrame({ t: long }, x => x.t.map(Date.parse)).yearBars;
  for (const [code, years] of [['T', 1], ['T8', 2], ['Y10', 2.5], ['Y20', 5], ['Y40', 10]]) {
    c.reelSetGridDivision('3D', code);
    const all = c.reelTimeGrid({ t: long }, '3D');
    all.slice(1).forEach((l, i) => assert.ok(Math.abs(l.fi - all[i].fi - years * perYear) < 1e-6 || l.fi > 3000 || all[i].fi < -3000, `${code}: a line every ${years} years`));
    assert.equal(all.filter(l => l.partLine).length, 3 * all.filter(l => !l.partLine).length, `${code}: three light lines each`);
  }
  assert.ok(!c.reelTimeGrid({ t: long }, 'M').some(l => l.partLine), 'Monthly terms are not split');
  c.reelSetGridDivision('3D', 'T8');
  assert.equal(c.chartPreferences.setPartSplit('3D', false, 'other'), true);
  const lines = c.reelTimeGrid({ t: long }, '3D');
  assert.ok(!lines.some(l => l.partLine), 'switched off');
  assert.deepEqual(lines.filter(l => l.year >= 2009 && l.year <= 2033).map(l => l.label), ['2009 · Obama I', '2017 · Trump I', '2025 · Trump II', '2033']);
  assert.ok(lines.every(l => !l.admin && !l.annual), 'every line alike, as on Monthly');
  lines.slice(1).forEach((l, i) => assert.notEqual(l.par, lines[i].par, 'two-term shading alternates'));
}
// Nine months (user, 2026-12-16: "add 9 months ... divide 9 months into 3,
// which means 3 months each"; asked: from January 2000, on 3H, Daily and
// Monthly): a line every nine months, and the thirds switch adds light lines
// at months 3 and 6 of each block.
{
  const q = context();
  for (const tf of ['3H', '6H', 'D', 'M']) {
    q.timeframe = tf;
    const html = q.reelTimeGridSwitchHtml();
    assert.match(html, /data-division="M9"[^>]*>9M</, `9M offered on ${tf}`);
    assert.ok(html.indexOf('data-division="H"') < html.indexOf('data-division="M9"')
      && html.indexOf('data-division="M9"') < html.indexOf('data-division="Y"'), '9M sits between H and Y');
  }
  for (const tf of ['1H', 'Y']) {
    q.timeframe = tf;
    assert.doesNotMatch(q.reelTimeGridSwitchHtml(), /data-division="M9"/, `no 9M on ${tf}`);
  }
  assert.equal(q.reelSetGridDivision('D', 'M9', 'other'), true);
  assert.equal(context().reelGridDivision('D').code, 'M9', '9M is saved');
  const lines = q.reelTimeGrid(b, 'D'), nine = lines.filter(l => !l.fixedOnly);
  assert.ok(nine.length > 3 && nine.every(l => l.division === 'M9'), '9M lines only');
  // From Jan 2000 every nine months: ... Jan 2024, Oct 2024, Jul 2025, Apr 2026, Jan 2027.
  const at = nine.map(l => `${l.year}-${l.part}`);
  for (const want of ['2024-0', '2024-9', '2025-6', '2026-3', '2027-0']) assert.ok(at.includes(want), `a 9M line at ${want}: ${at}`);
  assert.equal(nine.find(l => l.year === 2025 && l.part === 6).label, 'Jul 2025');
  assert.ok(nine.every(l => ((((l.year - 2000) * 12 + l.part) % 9) + 9) % 9 === 0), 'every line a multiple of nine months from Jan 2000');
  const gap = nine[1].fi - nine[0].fi;
  nine.slice(2).forEach((l, i) => assert.ok(Math.abs(l.fi - nine[i + 1].fi - gap) < 1e-9, '9M parts are equal'));
  nine.slice(1).forEach((l, i) => assert.notEqual(l.par, nine[i].par, '9M shading alternates'));
  assert.equal(lines.some(l => l.third), false, 'no thirds until the switch is on');
  assert.equal(q.chartPreferences.setThirds('D', true, 'other'), true);
  const split = q.reelTimeGrid(b, 'D'), thirds = split.filter(l => l.third);
  assert.ok(thirds.every(l => l.fixedOnly && !l.label), 'thirds carry no label and no shading');
  assert.deepEqual(split.filter(l => !l.fixedOnly).map(l => l.fi), nine.map(l => l.fi), 'the 9M lines are unchanged by the split');
  // Exactly two in each block, at a third and two thirds of it (3 and 6 months).
  for (let i = 0; i + 1 < nine.length; i++) {
    const inside = thirds.filter(l => l.fi > nine[i].fi + 1e-9 && l.fi < nine[i + 1].fi - 1e-9).map(l => (l.fi - nine[i].fi) / gap);
    assert.equal(inside.length, 2, 'two light lines per nine months');
    assert.ok(Math.abs(inside[0] - 1 / 3) < 1e-9 && Math.abs(inside[1] - 2 / 3) < 1e-9, 'at months 3 and 6: ' + inside);
  }
  assert.equal(q.chartPreferences.snapshot().grids['D'].thirds, true);
  assert.equal(preferences.clean({ grids: { D: { division: 'M9', modifiedAt: 1 } } }).grids['D'].division, 'M9', 'M9 survives a clean');
}
console.log('PASS: nine-month grid from January 2000 with its thirds switch');
console.log('PASS: equal M/Q/H/Y, removed W, permanent equal 1H years and Daily admins, equal Weekly/Monthly terms, half terms, Weekly 10Y and Monthly 10Y/20Y, saved choices and shading');

// Day and week grids on 15m (user, 2026-12-22): a day in four, a week in five.
{
  const q = context();
  q.timeframe = '15m';
  assert.equal(q.reelGridDivision('15m').code, 'DY', '15m opens on the day grid');
  const html = q.reelTimeGridSwitchHtml();
  assert.deepEqual([...html.matchAll(/data-division="(\w+)"/g)].map(m => m[1]), ['DY', 'WK', 'M']);
  for (const tf of ['3H', 'D', 'Y']) { q.timeframe = tf; assert.doesNotMatch(q.reelTimeGridSwitchHtml(), /data-division="(DY|WK)"/); }
  q.timeframe = '15m';
  const feed = (day0, days, bars, startMin, open) => {
    const t = [];
    for (let d = 0; d < days; d++) {
      const ms = day0 + d * 864e5;
      if (open(new Date(ms).getUTCDay(), d)) for (let i = 0; i < bars; i++) t.push(new Date(ms + (startMin + i * 15) * 6e4).toISOString());
    }
    return { t };
  };
  // A US stock: 26 bars from 14:30 UTC, weekdays, one holiday (Thu 10 Dec), today half done.
  const us = feed(Date.UTC(2026, 10, 30), 23, 26, 870, (w, d) => w > 0 && w < 6 && d !== 10);
  us.t.length -= 13;
  const g = q.reelTimeGrid(us, '15m', null, us.t.length + 60);
  const main = g.filter(l => !l.fixedOnly), parts = g.filter(l => l.partLine);
  main.filter(l => l.fi >= 0 && l.fi < us.t.length).forEach(l => assert.equal(us.t[l.fi].slice(11, 16), '14:30', 'a day starts on its first bar'));
  main.slice(1).forEach((l, i) => { assert.equal(l.fi - main[i].fi, 26); assert.notEqual(l.par, main[i].par, 'shading alternates, the holiday included'); });
  main.slice(0, -1).forEach(l => assert.deepEqual(parts.filter(p => p.fi > l.fi && p.fi < l.fi + 26).map(p => (p.fi - l.fi) / 26), [0.25, 0.5, 0.75]));
  assert.ok(main.some(l => l.future) && !main.some(l => /Sat|Sun/.test(l.label)), 'days ahead, no weekend: ' + main.map(l => l.label));
  assert.ok(main.some(l => l.label === 'Tue 22 Dec'), main.map(l => l.label).join());
  // Panning moves nothing.
  const pan = q.reelTimeGrid({ t: us.t.slice(100, 200), _src: us, _from: 100 }, '15m', null, 100).filter(l => !l.fixedOnly);
  pan.filter(l => l.fi >= -100).forEach(l => assert.ok(main.some(m => m.fi === l.fi + 100 && m.par === l.par && m.label === l.label)));
  // Week in five: on a five-day market the parts are the days.
  assert.equal(q.reelSetGridDivision('15m', 'WK'), true);
  const full = feed(Date.UTC(2026, 10, 30), 19, 26, 870, w => w > 0 && w < 6);
  const wk = q.reelTimeGrid(full, '15m', null, full.t.length), wm = wk.filter(l => !l.fixedOnly);
  assert.deepEqual(wm.slice(0, 3).map(l => [l.fi, l.label]), [[0, '30 Nov'], [130, '7 Dec'], [260, '14 Dec']]);
  assert.deepEqual(wk.filter(l => l.partLine).slice(0, 4).map(l => l.fi), [26, 52, 78, 104]);
  // Crypto: SAST midnight (22:00 UTC), seven days, in five equal parts.
  const btc = feed(Date.UTC(2026, 11, 1), 21, 96, 0, () => true), cw = q.reelTimeGrid(btc, '15m', null, btc.t.length);
  const cm = cw.filter(l => !l.fixedOnly && l.fi > 0 && l.fi < btc.t.length);
  assert.equal(btc.t[cm[0].fi], '2026-12-06T22:00:00.000Z', 'Monday 00:00 SAST');
  assert.equal(cw.filter(l => l.partLine && l.fi > cm[0].fi && l.fi < cm[1].fi).length, 4);
  // The split switch: off is remembered, across a grid change and a clean.
  assert.equal(q.chartPreferences.setPartSplit('15m', false, 'other'), true);
  assert.equal(q.reelTimeGrid(full, '15m').some(l => l.partLine), false);
  // Each grid has its own switch: the week's is off, the day's and month's stay on.
  for (const code of ['DY', 'M']) { q.reelSetGridDivision('15m', code); assert.equal(q.chartPreferences.split('15m'), true, code + ' keeps its parts'); }
  q.reelSetGridDivision('15m', 'DY');
  assert.equal(q.reelTimeGrid(full, '15m').some(l => l.partLine), true);
  q.chartPreferences.setPartSplit('15m', false, 'other');
  q.reelSetGridDivision('15m', 'WK');
  assert.equal(context().chartPreferences.split('15m'), false, 'the week is still off, after a reload');
  q.chartPreferences.setPartSplit('15m', true, 'other');
  q.reelSetGridDivision('15m', 'DY');
  assert.equal(q.chartPreferences.split('15m'), false, 'and the day keeps its own');
  assert.deepEqual([...preferences.clean(q.chartPreferences.snapshot()).grids['15m'].splitsOff], ['DY']);
  // The first hour's shared switch counts for the grid it was saved with.
  assert.deepEqual(preferences.clean({ grids: { '15m': { division: 'WK', modifiedAt: 1, split: false } } }).grids['15m'].splitsOff, ['WK']);
}
console.log('PASS: 15m day grid in four and week grid in five, SAST, shading alternating');

// Month in four on 15m (user, 2026-12-22), on real SAST months.
{
  const q = context();
  q.timeframe = '15m';
  q.chartPreferences.setPartSplit('15m', true, 'other');
  q.reelSetGridDivision('15m', 'M');
  assert.equal(q.reelGridDivision('15m').split, 4);
  assert.equal(q.reelGridDivision('1H').code === 'M' && q.reelGridDivision('1H').split, q.reelGridDivision('1H').code === 'M' ? undefined : false, '15m only');
  for (const [name, start, bars, wk] of [['stock', 870, 26, false], ['crypto', 0, 96, true]]) {
    const t = [];
    for (let ms = Date.UTC(2026, 9, 22); ms <= Date.UTC(2026, 11, 22); ms += 864e5) {
      if (wk || ![0, 6].includes(new Date(ms).getUTCDay())) for (let i = 0; i < bars; i++) t.push(new Date(ms + (start + i * 15) * 6e4).toISOString());
    }
    const g = q.reelTimeGrid({ t }, '15m', null, t.length + 900), main = g.filter(l => !l.fixedOnly);
    const at = m => main.find(l => l.year === 2026 && l.part === m).fi;
    assert.equal(t[at(10)], wk ? '2026-10-31T22:00:00.000Z' : '2026-11-02T14:30:00.000Z', name);
    assert.equal(t[at(11)], wk ? '2026-11-30T22:00:00.000Z' : '2026-12-01T14:30:00.000Z', name);
    const nov = at(11) - at(10);
    assert.deepEqual(g.filter(l => l.partLine && l.fi > at(10) && l.fi < at(11)).map(l => (l.fi - at(10)) / nov), [0.25, 0.5, 0.75]);
    main.slice(1).forEach((l, i) => { assert.notEqual(l.par, main[i].par); assert.equal(g.filter(p => p.partLine && p.fi > main[i].fi && p.fi < l.fi).length, 3); });
    const jan = main.find(l => l.part === 0);
    assert.ok(jan.future && jan.annual && jan.label === 'Jan 2027');
    assert.ok(Math.abs((jan.fi - at(11)) / nov - (wk ? 31 / 30 : 23 / 21)) < 0.08, name + ' December length: ' + (jan.fi - at(11)) / nov);
    const pan = q.reelTimeGrid({ t: t.slice(200, 300), _src: { t }, _from: 200 }, '15m', null, 100).filter(l => !l.fixedOnly);
    pan.forEach(l => { const m = main.find(x => x.ord === l.ord); if (m) assert.ok(Math.abs(m.fi - 200 - l.fi) < 1e-9); });
  }
  q.chartPreferences.setPartSplit('15m', false, 'other');
  assert.equal(q.reelTimeGrid({ t: ['2026-11-02T14:30:00Z', '2026-12-02T14:30:00Z'] }, '15m').some(l => l.partLine), false);
}
console.log('PASS: 15m month grid in four on real months');
