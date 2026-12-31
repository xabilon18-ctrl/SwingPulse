const assert=require('node:assert/strict');
const f=require('../webapp/static/js/modules/freshness.js');
const now=Date.parse('2026-10-09T14:00:00Z');
assert.equal(f.timestamp('2026-10-09 13:00'),Date.parse('2026-10-09T13:00Z'));
assert.equal(f.timestamp('bad'),null);
assert.equal(f.quote(now-10000,{assetClass:'Crypto'},now).state,'recent');
assert.equal(f.quote(now-15*60000,{assetClass:'Crypto'},now).state,'delayed');
assert.equal(f.quote(now-2*3600000,{assetClass:'Crypto'},now).state,'stale','Old quote does not imply market closed');
assert.equal(f.quote(null,{},now).state,'unknown');
const weekend=Date.parse('2026-10-10T12:00:00Z');
assert.equal(f.quote(weekend-2*3600000,{assetClass:'Equity',symbol:'AAPL'},weekend).state,'closed');
assert.equal(f.quote(weekend-2*3600000,{assetClass:'Crypto',symbol:'BTC-USD'},weekend).state,'stale');
assert.equal(f.dataset(now-30*60000,false,now).state,'ok');
for (const clock of [now,weekend,Date.parse('2026-10-12T01:00:00Z')]) {
  assert.equal(f.dataset(clock-90*60000,false,clock).state,'ok','Hourly publication allows runtime headroom');
  assert.equal(f.dataset(clock-91*60000,false,clock).state,'stale','Weekdays, weekends and overnight use the same limit');
  assert.ok(!f.dataset(clock-30*60000,false,clock).detail.includes('Between scheduled runs'));
}
assert.equal(f.dataset(now,true,now).state,'failed');
assert.equal(f.dataset(now,true,now).short,undefined);
assert.equal(f.dataset(now,'load',now).short,"Couldn't load",'a device that cannot load is not a failed update');
assert.equal(f.chart('2026-10-09 10:00','1H',now).label,'Last completed 1H bar');
const forming={t:'2026-10-10 15:00',closes_at:'2026-10-10T16:00:00Z'};
assert.equal(f.chart(forming.t,'1H',Date.parse('2026-10-10T15:05Z'),forming).state,'Still forming');
assert.equal(f.chart(forming.t,'1H',Date.parse('2026-10-10T16:05Z'),forming).state,'Awaiting final update','An old snapshot must never claim it is final');
assert.equal(f.chart('2026-10-10 08:00','1H',now,forming).state,'');
const previousZone=process.env.TZ;
try {
  process.env.TZ='Africa/Johannesburg';
  assert.equal(f.chartTime('2026-10-10 00:00','1H'),'10 Oct 02:00');
  assert.equal(f.chartTime('2026-10-10 00:00','1H',true).replace(',', ''),'Sat 10 Oct 02:00');
  assert.equal(f.chart('2026-10-10 00:00','1H',now).basis,'local');
  assert.ok(f.chart('2026-10-10 00:00','1H',now).detailTime.includes('GMT+2'));
  process.env.TZ='America/New_York';
  assert.equal(f.chartTime('2026-10-10 00:00','1H'),'9 Oct 20:00','Date changes with local timezone');
  assert.equal(f.chartTime('2026-03-08 06:00','1H'),'8 Mar 01:00');
  assert.equal(f.chartTime('2026-03-08 07:00','1H'),'8 Mar 03:00','Local clock follows daylight saving');
  assert.equal(f.chartTime('2026-10-10','D'),'10 Oct','Daily session dates do not shift to the previous day');
  assert.equal(f.chart('2026-10-10','D',now).basis,'session date');
  assert.equal(f.chartTime('bad','1H'),'unavailable');
} finally {
  if(previousZone===undefined) delete process.env.TZ; else process.env.TZ=previousZone;
}
// Forex: Sunday 17:00 to Friday 17:00 New York, so 21:00 UTC in summer, 22:00 in winter.
const fx=t=>f.session({assetClass:'Currency',symbol:'EURUSD=X'},Date.parse(t)).closed;
assert.equal(fx('2026-07-12T21:30:00Z'),false,'Summer Sunday 21:30 UTC: forex has reopened');
assert.equal(fx('2026-07-12T20:30:00Z'),true,'Summer Sunday 20:30 UTC: still closed');
assert.equal(fx('2026-07-10T21:30:00Z'),true,'Summer Friday 21:30 UTC: closed');
assert.equal(fx('2026-07-10T20:30:00Z'),false,'Summer Friday 20:30 UTC: open');
assert.equal(fx('2026-01-11T21:30:00Z'),true,'Winter Sunday 21:30 UTC: still closed');
assert.equal(fx('2026-01-11T22:30:00Z'),false,'Winter Sunday 22:30 UTC: open');
assert.equal(fx('2026-01-09T21:30:00Z'),false,'Winter Friday 21:30 UTC: open');
assert.equal(fx('2026-01-09T22:30:00Z'),true,'Winter Friday 22:30 UTC: closed');
assert.equal(fx('2026-07-11T12:00:00Z'),true,'Saturday: closed');
assert.equal(fx('2026-07-14T12:00:00Z'),false,'Tuesday: open');
for (const [tf,word] of [['M','monthly']]) {
  const bar=f.chart('2026-10-05',tf,now);
  assert.equal(bar.label,`Last completed ${word} bar`);
  assert.equal(bar.basis,'session date');
  assert.equal(bar.time,'5 Oct');
}
// Cash indices priced from the index itself (2026-11-02): closed outside
// regular hours, labelled with the next open in the device's own time.
{
  const prevTZ=process.env.TZ;
  try {
    process.env.TZ='Africa/Johannesburg';
    const ix=(sym,t,age=3*3600000)=>f.quote(Date.parse(t)-age,{assetClass:'Index',symbol:sym},Date.parse(t));
    // The user's screenshot: Mon 2 Nov 09:38 SAST = 07:38 UTC, Frankfurt on winter time.
    let q=ix('^GDAXI','2026-11-02T07:38:00Z',15*3600000);
    assert.equal(q.state,'closed'); assert.equal(q.label,'Opens 10:00','DAX opens 09:00 CET = 10:00 SAST');
    assert.ok(q.detail.includes('holidays may differ'));
    assert.equal(ix('^FTSE','2026-11-02T07:38:00Z').label,'Opens 10:00','FTSE opens 08:00 GMT = 10:00 SAST');
    assert.equal(ix('^GDAXI','2026-07-13T06:30:00Z').label,'Opens 09:00','Summer: Frankfurt on CEST, opens 09:00 SAST');
    assert.equal(ix('^GDAXI','2026-11-02T09:00:00Z',2*3600000).state,'stale','In session an old quote is still a problem');
    assert.equal(ix('^GDAXI','2026-11-02T09:00:00Z',5*60000).state,'recent');
    assert.equal(ix('^GDAXI','2026-11-02T16:31:00Z').label,'Opens Tue 10:00','After the 17:30 CET close: next weekday');
    assert.equal(ix('^GDAXI','2026-10-31T10:00:00Z').label,'Opens Mon 10:00','Saturday: Monday');
    assert.equal(ix('^GDAXI','2026-10-23T16:00:00Z').label,'Opens Mon 10:00','Friday before the Oct DST change: Monday 09:00 CET is still 10:00 SAST');
    assert.equal(ix('^HSI','2026-11-02T04:30:00Z').label,'Opens 07:00','Hong Kong lunch: reopens 13:00 HKT');
    assert.equal(ix('^HSI','2026-11-02T03:00:00Z',5*60000).state,'recent','Hong Kong morning session');
    assert.equal(f.quote(Date.parse('2026-11-02T03:38:00Z'),{assetClass:'Equity',symbol:'^SOX'},Date.parse('2026-11-02T07:38:00Z')).label,'Opens 16:30','SOX (Equity class) uses the index table too');
    // Futures-priced indices keep printing out of cash hours: no session rule.
    assert.equal(ix('^GSPC','2026-11-02T07:38:00Z').state,'stale');
    assert.equal(ix('^N225','2026-11-02T07:38:00Z').state,'stale');
  } finally { if(prevTZ===undefined) delete process.env.TZ; else process.env.TZ=prevTZ; }
}
// Broker hours published with the quote (quotes.json `oh`, 2026-12-22): the
// week Capital.com returned for DE40 and SP35 on 2026-12-21 (Christmas week).
{
  const prevTZ=process.env.TZ;
  process.env.TZ='Africa/Johannesburg';
  try {
    const DE40=[[[1380,1440]],[[0,1320],[1325,1440]],[[0,1320],[1325,1440]],[[0,1320],[1325,1440]],[[0,1095]],[],[]];
    const SP35=[[],[[420,1260]],[[420,1260]],[[420,1260]],[[420,780]],[],[]];
    const at=(hours,iso,{symbol='^GDAXI',age=10}={})=>{const t=Date.parse(iso);return f.quote(t-age*60000,{assetClass:'Index',symbol,hours},t);};
    // 02:19 SAST Tuesday: the DAX trades at the broker though Xetra opens at 09:00.
    assert.notEqual(at(DE40,'2026-12-22T00:19:00Z').state,'closed','DE40 is open at 02:19 SAST');
    assert.equal(at(DE40,'2026-12-22T00:19:00Z',{age:52}).label,'52m delayed');
    assert.equal(at(SP35,'2026-12-22T00:19:00Z',{symbol:'^IBEX'}).label,'Opens 09:00','SP35 opens 07:00 UTC, not the cash 10:00 SAST');
    // The 22:00-22:05 UTC break, Thursday's early close, the closed Friday.
    assert.equal(at(DE40,'2026-12-22T22:02:00Z').label,'Opens 00:05');
    assert.equal(at(SP35,'2026-12-24T14:00:00Z',{symbol:'^IBEX'}).label,'Opens Mon 09:00');
    assert.equal(at(DE40,'2026-12-25T12:00:00Z').label,'Opens Mon 01:00','reopens Sunday 23:00 UTC');
    assert.ok(at(DE40,'2026-12-25T12:00:00Z').detail.includes('broker hours'));
    // Without published hours the cash session still applies.
    assert.equal(at(null,'2026-12-22T00:19:00Z').label,'Opens 10:00');
  } finally { if(prevTZ===undefined) delete process.env.TZ; else process.env.TZ=prevTZ; }
}
// PRICE DELAYED (2026-12-31): Yahoo sent no bars for 20 futures from the afternoon of 30 Dec.
{
  const prevTZ=process.env.TZ; process.env.TZ='Africa/Johannesburg';
  try {
    const at=(iso,mins,info)=>{const t=Date.parse(iso);return f.quote(t-mins*60000,info,t);};
    const WTI={assetClass:'Commodity',symbol:'CL=F',feed:'CL=F'},US500={assetClass:'Index',symbol:'^GSPC',feed:'ES=F'};
    let q=at('2026-12-31T02:00:00Z',645,WTI);
    assert.ok(q.late); assert.equal(q.label,'Delayed 10h'); assert.equal(q.state,'stale');
    assert.equal(at('2026-12-31T02:00:00Z',645,US500).label,'Delayed 10h','an index priced from its future');
    assert.ok(!at('2026-12-31T02:00:00Z',10,WTI).late,'the normal ten-minute delay is not marked');
    assert.equal(at('2026-12-31T02:00:00Z',10,WTI).label,'10m delayed');
    // Weekend, the daily break, and the first hour after it.
    q=at('2026-12-19T12:00:00Z',900,WTI); assert.equal(q.state,'closed'); assert.equal(q.label,'Opens Mon 01:00');
    assert.equal(at('2026-12-16T22:30:00Z',40,WTI).label,'Opens 01:00','00:30 SAST, in the break');
    assert.ok(!at('2026-12-16T23:30:00Z',100,WTI).late,'half an hour after the break: not yet');
    assert.ok(at('2026-12-17T00:15:00Z',145,WTI).late,'over an hour after it: marked');
    assert.equal(at('2026-03-07T12:00:00Z',900,WTI).label,'Opens Mon 00:00','summer time starts in between');
    // Grains, softs, oats.
    const fut=s=>({assetClass:'Commodity',symbol:s,feed:s});
    assert.equal(at('2026-12-16T14:00:00Z',30,fut('ZC=F')).state,'closed','grains pause 08:45 to 09:30 New York');
    assert.ok(at('2026-12-16T18:00:00Z',200,fut('ZC=F')).late);
    assert.equal(at('2026-12-16T02:00:00Z',500,fut('SB=F')).state,'closed','sugar has no night session');
    assert.ok(!at('2026-12-16T06:00:00Z',300,fut('ZO=F')).late,'oats go hours without a trade');
    // Holidays: nothing is wrong when nobody trades.
    for (const d of ['2027-01-01T15:00:00Z','2026-12-25T15:00:00Z','2026-04-03T15:00:00Z','2026-11-26T19:00:00Z','2026-07-03T16:00:00Z','2027-01-18T19:00:00Z'])
      for (const i of [WTI,{assetClass:'Equity',symbol:'AAPL',feed:'AAPL'}]) assert.ok(!at(d,1200,i).late,d+' '+i.symbol);
    assert.ok(!at('2027-01-01T01:00:00Z',300,WTI).late,'New Year from the evening before');
    assert.ok(at('2026-11-27T02:00:00Z',400,WTI).late,'Thanksgiving evening: trading again');
    // Shares: other words, a longer wait, and yesterday's price at the open is normal.
    const US={assetClass:'Equity',symbol:'AAPL',feed:'AAPL'},JSE={assetClass:'Equity',symbol:'NPN.JO',feed:'NPN.JO'};
    assert.ok(!at('2026-12-16T15:00:00Z',1080,US).late,'half an hour after the open');
    assert.equal(at('2026-12-16T18:00:00Z',1260,US).label,'No price 21h');
    assert.ok(!at('2026-12-16T10:00:00Z',90,JSE).late); assert.equal(at('2026-12-16T12:00:00Z',150,JSE).label,'No price 2h');
    // Hourly-run prices are up to 75 minutes old; unknown hours are never marked.
    const CCY={assetClass:'Index',symbol:'CCY_ZAR',feed:'CCY_ZAR'};
    assert.ok(!at('2026-12-16T12:00:00Z',100,CCY).late); assert.ok(at('2026-12-16T12:00:00Z',200,CCY).late);
    assert.equal(at('2026-12-19T12:00:00Z',900,CCY).state,'closed');
    assert.ok(!at('2026-12-16T12:00:00Z',5000,{assetClass:'Equity',symbol:'7203.T',feed:'7203.T'}).late);
    assert.ok(!at('2026-12-16T12:00:00Z',5000,{assetClass:'Index',symbol:'^VIX',feed:'^VIX'}).late);
    // Off the screen the price is the run's; a crypto share keeps share hours.
    const FX={assetClass:'Currency',symbol:'EURUSD=X',feed:'EURUSD=X'};
    assert.ok(at('2026-12-16T12:00:00Z',70,FX).late); assert.ok(!at('2026-12-16T12:00:00Z',70,{...FX,polled:false}).late);
    assert.ok(at('2026-12-16T12:00:00Z',200,{...FX,polled:false}).late);
    // Capital.com: its live price is late after an hour, the hourly run's after a missed run.
    const CU={assetClass:'Commodity',symbol:'CAPITAL:COPPER',feed:'CAPITAL:COPPER',hours:Array(7).fill([[0,1440]])};
    assert.ok(at('2026-12-16T12:00:00Z',70,CU).late); assert.ok(!at('2026-12-16T12:00:00Z',70,{...CU,polled:false}).late);
    assert.ok(!at('2026-12-16T12:00:00Z',70,{...CU,symbol:'HG=F',feed:''}).late);
    const COIN={assetClass:'Crypto',symbol:'COIN',feed:'COIN'};
    assert.equal(at('2026-12-31T02:00:00Z',300,COIN).state,'closed'); assert.equal(at('2026-12-16T18:00:00Z',1260,COIN).label,'No price 21h');
    // GOLD: its token prices it at the weekend; both dead is marked. Crypto has no holidays.
    const GOLD={assetClass:'Commodity',symbol:'XAUT-USD',feed:'GC=F'};
    assert.equal(at('2026-12-19T12:00:00Z',3,GOLD).state,'recent'); assert.ok(at('2026-12-16T12:00:00Z',90,GOLD).late);
    assert.ok(at('2026-12-25T12:00:00Z',90,{assetClass:'Crypto',symbol:'COINBASE:BTCUSD',feed:'COINBASE:BTCUSD'}).late);
  } finally { if(prevTZ===undefined) delete process.env.TZ; else process.env.TZ=prevTZ; }
}
console.log('PASS: freshness, price delayed, cash index sessions, broker hours, local chart times, day rollover, daylight saving, daily session dates and forex hours');
