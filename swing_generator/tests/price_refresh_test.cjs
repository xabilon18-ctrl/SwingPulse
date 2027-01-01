const assert = require('node:assert/strict');
const live = require('../webapp/static/js/modules/live-prices.js');
const client = require('../webapp/static/js/modules/data-client.js');
(async () => {
  let response={}, failures=0, updates=0;
  const controller=live.create({url:'https://example.test/live',getQuotes:()=>({q:{Bitcoin:{y:'BTC-USD'}}}),getVisibleNames:()=>['Bitcoin'],isActive:()=>true,onUpdate:()=>updates++,onUnavailable:()=>failures++,timeoutMs:5,fetcher:async(_,options)=>{
    if(response==='timeout')return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
    return {ok:response!=='http-error',json:async()=>response};
  }});
  await controller.poll();assert.equal(controller.lastReceivedAt,0);assert.equal(failures,1);
  response='http-error';await controller.poll();assert.equal(controller.lastReceivedAt,0);
  response={'BTC-USD':[123,1000]};await controller.poll();assert.equal(controller.quotes.Bitcoin.p,123);assert.equal(updates,1);
  response={'BTC-USD':[50,900]};await controller.poll();assert.equal(controller.quotes.Bitcoin.p,123,'Older quote must not replace a newer print');
  response='timeout';await controller.poll();assert.equal(controller.busy,false,'Timeout releases polling lock');
  // Crypto from its exchange, the relay for the rest and for what the exchange
  // did not give (2026-12-28).
  {
    let binance400=false,relayDown=false,exchangeDown=false,asked=[],failed=0;
    const names={BTC:'COINBASE:BTCUSD',SOL:'BINANCE:SOLUSDT',GONE:'BINANCE:GONEUSDT',AAPL:'AAPL'};
    const c=live.create({url:'https://relay.test/live',getQuotes:()=>({q:Object.fromEntries(Object.entries(names).map(([n,y])=>[n,{y}]))}),getVisibleNames:()=>Object.keys(names),isActive:()=>true,onUpdate:()=>{},onUnavailable:()=>failed++,fetcher:async u=>{
      const host=new URL(u).hostname;asked.push(u=decodeURIComponent(u));
      const ok=j=>({ok:true,status:200,json:async()=>j}),no=status=>({ok:false,status});
      if(host==='relay.test'){if(relayDown)return no(500);const s=u.split('?s=')[1].split(',');return ok(Object.fromEntries(s.filter(x=>x!=='BINANCE:GONEUSDT').map(x=>[x,[7,3e9]])));}
      if(exchangeDown)return no(429);
      if(host==='api.exchange.coinbase.com')return ok({price:'50',time:'2026-12-28T04:00:00Z'});
      if(u.includes('symbols='))return binance400?no(400):ok([{symbol:'SOLUSDT',price:'60'}]);
      return u.endsWith('SOLUSDT')?ok({symbol:'SOLUSDT',price:'61'}):no(400);
    }});
    assert.equal(await c.poll(),true);
    assert.deepEqual([c.quotes.BTC.p,c.quotes.SOL.p,c.quotes.AAPL.p,c.quotes.GONE],[50,60,7,undefined]);
    assert.ok(asked.includes('https://relay.test/live?s=AAPL')&&asked.includes('https://relay.test/live?s=BINANCE:GONEUSDT'),'the relay is asked for the rest and for what is missing');
    binance400=true;await c.poll();assert.equal(c.quotes.SOL.p,61,'one delisted pair does not take the others with it');
    asked=[];await c.poll();assert.ok(asked.some(u=>u.endsWith('symbols=["SOLUSDT"]')),'and is not asked for again');
    relayDown=true;assert.equal(await c.poll(),false);assert.equal(failed,1,'relay down: the poll says so');
    relayDown=false;exchangeDown=true;await c.poll();assert.equal(c.quotes.BTC.p,7,'exchange down: the relay answers');
  }
  const oldFetch=global.fetch;
  try {
    global.fetch=(_,options)=>new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
    await assert.rejects(client.request('https://example.test/data',{},5));
    global.fetch=async()=>({ok:false,status:503});assert.equal(await client.fetchJson('https://example.test/data',null),null);
  }finally{global.fetch=oldFetch;}
  // Capital.com's bars (2026-12-31): the middle of bid and ask, pages joined, cotton in cents.
{
  const { parseHist } = require('../webapp/static/js/modules/live-prices.js'), side = v => ({ bid: v - 0.5, ask: v + 0.5 });
  const row = (at, v) => ({ snapshotTimeUTC: at, openPrice: side(v), highPrice: side(v + 2), lowPrice: side(v - 2), closePrice: side(v + 1) });
  const pages = [{ prices: [row('2026-12-31T05:01:00', 11)] }, { prices: [row('2026-12-31T05:00:00', 10)] }], t0 = Date.parse('2026-12-31T05:00:00Z') / 1000;
  require('node:assert/strict').deepEqual(parseHist('CAPITAL:GOLD', pages, 60), [[t0, 10, 12, 8, 11], [t0 + 60, 11, 13, 9, 12]]);
  require('node:assert/strict').deepEqual(parseHist('CAPITAL:USCOTTON', pages, 120), [[t0, 1000, 1300, 800, 1200]]);
}
// A 2m chart holds four days, SAST (user, 2027-01-01): the newest and the three
// trading days before it; the oldest goes when a new one begins.
{
  const { daysStart, daysReady, chartFrom, histBundle, exchangeUrls } = live, at = s => Date.parse(s) / 1000;
  const bars = (...spans) => spans.flatMap(([a, b]) => { const out = []; for (let t = at(a); t < at(b); t += 120) out.push([t, 1, 1, 1, 1]); return out; });
  const first = rows => new Date(rows[daysStart(rows)][0] * 1000).toISOString().slice(0, 16);
  const all = bars(['2026-07-01T00:00Z', '2026-07-09T22:04Z']);
  assert.equal(first(all), '2026-07-06T22:00', 'two bars into 10 July SAST: 7 to 10 July');
  assert.equal(first(all.slice(0, -2)), '2026-07-05T22:00', 'four minutes earlier: 6 to 9 July');
  const b = histBundle(all, 120);
  assert.ok(b.t[0] === '2026-07-06 22:00' && b.m[2].every(v => v === 1), 'MA500 runs across all four days');
  // Currencies in summer: open Sunday 21:00 UTC, 23:00 SAST, an hour that is no day.
  const fx = bars(['2026-07-06T00:00Z', '2026-07-10T21:00Z'], ['2026-07-12T21:00Z', '2026-07-14T10:00Z']);
  assert.equal(first(fx), '2026-07-08T22:00', 'Thursday, Friday, Monday, Tuesday');
  const crypto = bars(['2026-07-06T00:00Z', '2026-07-14T10:00Z']);
  assert.equal(first(crypto), '2026-07-10T22:00', 'a full Sunday is a day');
  assert.ok(daysReady(fx) && !daysReady(fx.slice(-1200)), 'more is asked for until four days and the MA500 before them are there');
  const kept = bars(['2026-07-14T00:00Z', '2026-07-14T10:00Z']), newer = bars(['2026-07-14T09:20Z', '2026-07-14T11:00Z']);
  assert.deepEqual(live.joinRows(kept, newer), bars(['2026-07-14T00:00Z', '2026-07-14T11:00Z']), 'kept bars and the newer ones, none twice');
  assert.equal(live.joinRows(kept, newer.map(r => [r[0], 2, 2, 2, 2])), null, 'another level: afresh');
  assert.equal(live.joinRows(kept, bars(['2026-07-14T12:00Z', '2026-07-14T13:00Z'])), null, 'a hole between them: afresh');
  const now = at('2026-07-14T10:00Z'), urls = exchangeUrls('COINBASE:BTCUSD', '2m', chartFrom(now), now, 30);
  assert.ok(Date.parse(decodeURIComponent(urls.at(-1).match(/start=([^&]+)/)[1])) / 1000 <= at('2026-07-10T22:00Z') - 6e4 && urls.length < 30, 'pages reach back far enough');
  assert.equal(histBundle(bars(['2026-07-06T07:00Z', '2026-07-06T08:00Z'], ['2026-07-07T07:00Z', '2026-07-07T08:00Z'], ['2026-07-08T07:00Z', '2026-07-08T08:00Z'], ['2026-07-09T07:00Z', '2026-07-09T08:00Z'], ['2026-07-10T07:00Z', '2026-07-10T08:00Z']), 120).t.length, 149, 'a share that hardly trades keeps its bars');
}
console.log('PASS: quote failures, bounded requests, polling recovery and no timestamp regression');
})().catch(e=>{console.error(e);process.exitCode=1});
