// Branch-only: the live Worker's own code against the real Capital.com. Prints prices only.
import { createRequire } from 'node:module';
import worker from '../webapp/cron-worker/src/index.js';
const live = createRequire(import.meta.url)('../webapp/static/js/modules/live-prices.js');
const env = process.env, now = () => Date.now() / 1000;
const ask = async p => { const t = Date.now(), r = await worker.fetch(new Request('https://w' + p), env); return [r.status, await r.json(), Date.now() - t]; };
const E = 'DE40 EU50 UK100 FR40 SP35 NL25 IT40 SW20 HK50 AU200 CN50 SG25 US500 US100 US30 RTY J225 GOLD SILVER COPPER PLATINUM PALLADIUM OIL_CRUDE OIL_BRENT NATURALGAS GASOLINE HEATINGOIL CORN WHEAT SOYBEAN OATS USCOTTON'.split(' ');
const q = '/live?s=' + E.map(e => 'CAPITAL:' + e).join(',');
for (let i = 0; i < 2; i++) {
  const [st, got, ms] = await ask(q);
  console.log('LIVE', st, ms + 'ms', Object.keys(got).length + '/' + E.length, 'missing', E.filter(e => !got['CAPITAL:' + e]).join(), '\n', Object.entries(got).map(([k, [p, t]]) => `${k.slice(8)} ${p} (${Math.round(now() - t)}s)`).join(', '));
  if (!i) await new Promise(r => setTimeout(r, 12000));
}
const [, bars, bms] = await ask('/bars?s=CAPITAL:GOLD,CAPITAL:USCOTTON');
for (const [k, v] of Object.entries(bars)) console.log('BARS', bms + 'ms', k, v.length, new Date(v.at(-1)[0] * 1000).toISOString(), v.at(-1));
for (const [s, tf, len] of [['CAPITAL:GOLD', '1m', 60], ['CAPITAL:GOLD', '2m', 120], ['CAPITAL:USCOTTON', '1m', 60], ['CAPITAL:US500', '1m', 60]]) {
  const [st, body, ms] = await ask(`/hist?s=${s}&i=${tf}`), rows = st === 200 ? live.parseHist(s, body, len) : [];
  console.log('HIST', s, tf, st, ms + 'ms', rows.length, st === 200 ? [new Date(rows[0][0] * 1000).toISOString(), new Date(rows.at(-1)[0] * 1000).toISOString(), rows.at(-1)] : body);
}
