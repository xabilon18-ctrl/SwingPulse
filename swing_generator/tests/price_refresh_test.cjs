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
console.log('PASS: quote failures, bounded requests, polling recovery and no timestamp regression');
})().catch(e=>{console.error(e);process.exitCode=1});
