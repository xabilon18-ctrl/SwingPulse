import assert from 'node:assert/strict';
import worker, {PREV_EVERY_MS} from '../src/index.js';
import {mergeSavedWork, mergeOverlay} from '../src/saved-work-store.js';
const old={lastModified:100,notes:{A:'note'},channels:{A:{D:[{p1:1}],'1H':[{p1:2}]},B:{D:[{p1:3}]}},channelsMod:{'A|D':20,'A|1H':30,'B|D':50},chartPrefs:{version:1,grids:{D:{division:'Y',modifiedAt:25}}},watchlists:{lists:[],mod:30}};
const incoming={lastModified:110,channels:{A:{D:[{p1:9}],'1H':[{p1:7}]}},channelsMod:{'A|D':40,'A|1H':10},chartPrefs:{grids:{'4H':{division:'Q',modifiedAt:60},D:{division:'M',modifiedAt:10}}}};
const merged=mergeSavedWork(old,incoming);
assert.equal(merged.channels.A.D[0].p1,9);assert.equal(merged.channels.A['1H'][0].p1,2);
assert.equal(merged.channels.B.D[0].p1,3,'A save from one device preserves other charts');
assert.equal(merged.chartPrefs.grids.D.division,'Y');assert.equal(merged.chartPrefs.grids['4H'].division,'Q');
const deleted=mergeSavedWork(merged,{lastModified:120,channels:{A:{D:[]}},channelsMod:{'A|D':70}});
assert.deepEqual(deleted.channels.A.D,[]);
assert.deepEqual(mergeSavedWork(deleted,incoming).channels.A.D,[],'Older device cannot resurrect a deleted drawing');
const stale=mergeSavedWork(old,{lastModified:10,notes:{A:'older'},watchlists:{lists:[],mod:10}});
assert.equal(stale.notes.A,'note');assert.equal(stale.watchlists.mod,30);
// Drawings on the deleted 6H, 3D and 1m charts go, stored or sent; Daily's stay.
{
  const both={'6H':[{p1:1}],'1m':[{p1:5}],'3D':[{p1:2}],D:[{p1:3,tfs:['6H','D','3D']}]};
  const gone=mergeSavedWork({channels:{A:both,B:{'3D':[{p1:4}]}},channelsMod:{'A|6H':5,'A|1m':5,'A|D':5}},{lastModified:9,channels:{C:both},channelsMod:{'C|3D':9,'C|D':9}});
  assert.deepEqual(gone.channels,{A:{D:both.D},C:{D:both.D}});
  assert.deepEqual(gone.channelsMod,{'A|D':5,'C|D':9});
}
// Exercise the actual authenticated handler and retained backup.
const disk=new Map(),env={USER_DATA:{get:async k=>disk.get(k)??null,put:async(k,v)=>disk.set(k,v),delete:async k=>disk.delete(k),list:async({prefix})=>({keys:[...disk.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name}))})}};
async function put(body){return worker.fetch(new Request('https://worker/sync?user=zabs',{method:'PUT',headers:{Authorization:'Bearer test-token'},body:JSON.stringify(body)}),env);}
// A device signs in (and so claims the account) before it syncs.
assert.equal((await worker.fetch(new Request('https://worker/sync/auth?user=zabs',{method:'POST',headers:{Authorization:'Bearer test-token'}}),env)).status,200);
assert.equal((await put(old)).status,200);assert.equal((await put(incoming)).status,200);
const stored=JSON.parse(disk.get('zabs'));assert.equal(stored.channels.B.D[0].p1,3);
assert.equal(JSON.parse(disk.get('zabs:prev')).channels.A.D[0].p1,1);
// The recovery copy is taken at most once an hour (2026-11-24, KV's 1,000
// writes a day): a save within the hour writes the blob alone.
{
  const d2=new Map();let writes=0;const realNow=Date.now;let clock=Date.UTC(2026,10,24,8);
  const env2={USER_DATA:{get:async k=>d2.get(k)??null,put:async(k,v)=>{writes++;d2.set(k,v);},delete:async k=>d2.delete(k),list:async({prefix})=>({keys:[...d2.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name}))})}};
  const save=n=>worker.fetch(new Request('https://worker/sync?user=zabs',{method:'PUT',headers:{Authorization:'Bearer test-token'},body:JSON.stringify({notes:{A:'v'+n},notesMod:{A:n}})}),env2);
  const note=k=>JSON.parse(d2.get(k)).notes.A;
  Date.now=()=>clock;
  try {
    assert.equal((await worker.fetch(new Request('https://worker/sync/auth?user=zabs',{method:'POST',headers:{Authorization:'Bearer test-token'}}),env2)).status,200);
    writes=0;
    await save(1);assert.equal(writes,1,'first save: the blob alone (nothing to keep yet)');
    clock+=60e3;writes=0;await save(2);
    assert.equal(writes,3,'second save: the recovery copy, its time, and the blob');assert.equal(note('zabs:prev'),'v1');
    for(const n of [3,4,5]){clock+=10*60e3;writes=0;await save(n);assert.equal(writes,1,`save ${n} within the hour: the blob alone`);}
    assert.equal(note('zabs:prev'),'v1','the copy is still the one taken an hour ago');assert.equal(note('zabs'),'v5');
    clock+=PREV_EVERY_MS;writes=0;await save(6);
    assert.equal(writes,3,'an hour on: the copy is refreshed');assert.equal(note('zabs:prev'),'v5');assert.equal(note('zabs'),'v6');
    const back=await worker.fetch(new Request('https://worker/sync/backup?user=zabs',{headers:{Authorization:'Bearer test-token'}}),env2);
    assert.equal((await back.json()).notes.A,'v5','the backup endpoint serves the recovery copy');
  } finally { Date.now=realNow; }
}
const stockEdit={chartPrefs:{version:2,stockGrids:{'4H':{division:'M',modifiedAt:300}}}};
const indexEdit={chartPrefs:{version:2,indexGrids:{'4H':{division:'H',modifiedAt:400}}}};
await put(stockEdit);await put(indexEdit);await put(incoming);
const groups=JSON.parse(disk.get('zabs')).chartPrefs;
assert.equal(groups.version,2);
assert.equal(groups.stockGrids['4H'].division,'M','Legacy clients preserve newer stock choices');
assert.equal(groups.indexGrids['4H'].division,'H','Independent index edits survive another device');
assert.equal(groups.grids['4H'].division,'Q');
assert.equal(mergeSavedWork({chartPrefs:groups},{chartPrefs:{stockGrids:{'4H':{division:'Y',modifiedAt:20}}}}).chartPrefs.stockGrids['4H'].division,'M');
// Energy and the other markets split out of 'grids' (2026-10-21) are kept, and
// a client that predates them (no energyGrids) cannot drop them.
const energy=mergeSavedWork({chartPrefs:groups},{chartPrefs:{version:2,energyGrids:{'4H':{division:'Y',modifiedAt:500}},cryptoGrids:{'4H':{division:'M',modifiedAt:500}}}}).chartPrefs;
assert.equal(energy.energyGrids['4H'].division,'Y');assert.equal(energy.cryptoGrids['4H'].division,'M');
assert.equal(mergeSavedWork({chartPrefs:energy},incoming).chartPrefs.energyGrids['4H'].division,'Y','Older clients preserve energy choices');
assert.deepEqual(mergeSavedWork({chartPrefs:{version:1,grids:{D:{division:'Y',modifiedAt:1}}}},{}).chartPrefs.energyGrids,{},'Split markets read grids at use, no copy');
// Yearly (2026-11-23): its drawings, views and 40/50/80/100-year
// grids survive the server merge (the timeframe and division lists left Y and
// Y40-Y100 out, so a sync would have dropped them).
{
  const y=mergeSavedWork({},{channels:{A:{Y:[{p1:5}]}},channelsMod:{'A|Y':5},views:{'A|Y':{t0:1,t1:2,lo:1,hi:2}},viewsMod:{'A|Y':5},
    chartPrefs:{version:2,grids:{Y:{division:'Y80',modifiedAt:5}},stockGrids:{Y:{division:'Y100',modifiedAt:6}}}});
  assert.equal(y.channels.A.Y[0].p1,5,'a Yearly drawing is kept');
  assert.ok(y.views['A|Y'],'a Yearly saved view is kept');
  assert.equal(y.chartPrefs.grids.Y.division,'Y80');assert.equal(y.chartPrefs.stockGrids.Y.division,'Y100');
  for (const d of ['Y40','Y50']) assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{Y:{division:d,modifiedAt:7}}}}).chartPrefs.grids.Y.division,d);
  const ov=mergeOverlay({},{htf:{Y:{on:{M:true},at:5}}});
  assert.equal(ov.htf.Y.on.M,true,'a Yearly overlay row is kept');
}
// The Term division (Weekly/Monthly, 2026-10-19) survives the server merge.
assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{W:{division:'T',modifiedAt:5}}}}).chartPrefs.grids.W.division,'T');
// Notes merge note by note (review finding 2026-10-17: a stale device wiped
// another device's note edit because the newest whole notes map won).
const n0={lastModified:100,notes:{A:'phone edit',B:'old'},notesMod:{A:200}};
const laptop=mergeSavedWork(n0,{lastModified:300,notes:{A:'stale laptop copy',C:'laptop note'},notesMod:{A:150,C:290}});
assert.equal(laptop.notes.A,'phone edit','A newer stamp on the server is never overwritten by an older one');
assert.equal(laptop.notes.C,'laptop note');
assert.equal(laptop.notes.B,'old','A note the device has not loaded is not a deletion');
const gone=mergeSavedWork(laptop,{lastModified:310,notes:{},notesMod:{A:400}});
assert.equal(gone.notes.A,undefined,'A stamped absence is a deletion');
assert.equal(mergeSavedWork(gone,{lastModified:320,notes:{A:'resurrected'},notesMod:{A:390}}).notes.A,undefined,
  'An older device cannot resurrect a deleted note');
const legacy=mergeSavedWork(laptop,{lastModified:999,notes:{B:'legacy edit'}});
assert.equal(legacy.notes.B,'legacy edit','A cached older app still saves unstamped notes');
assert.equal(legacy.notes.A,'phone edit','but cannot erase stamped ones');
assert.equal(mergeSavedWork(laptop,{lastModified:999}).notes.C,'laptop note','A save without notes keeps them');
assert.ok(!Object.hasOwn(mergeSavedWork({},{notes:{constructor:'bad'},notesMod:{constructor:5}}).notes,'constructor'),'Prototype keys are refused');
for(const division of ['Y10','Y20','Y40','Y80','Y160'])assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{M:{division,modifiedAt:5}}}}).chartPrefs.grids.M.division,division,'Monthly ten and twenty years sync');
// Nine months with its thirds switch (2026-12-16) syncs like the quarter.
{const g=mergeSavedWork({},{chartPrefs:{version:2,grids:{D:{division:'M9',modifiedAt:5,thirds:true}}}}).chartPrefs.grids.D;assert.equal(g.division,'M9','9M syncs');assert.equal(g.thirds,true,'9M thirds sync');}
console.log('PASS: authenticated saved-work merging, newer charts and grids, deletion tombstones, retained server backup');
// Saved chart views merge view by view (2026-10-29): one device's save keeps
// another's, an older stamp loses, a stamp without a view forgets it, and a
// client that sends no viewsMod leaves them alone.
{
  const a={v:2,start:'2026-01-02',slots:300,lo:90,hi:120},b={v:2,start:'2025-06-02',slots:500,lo:10,hi:40};
  let m=mergeSavedWork({},{views:{'AAPL|D':a},viewsMod:{'AAPL|D':100}});
  m=mergeSavedWork(m,{views:{'BTC|4H':b},viewsMod:{'BTC|4H':200}});
  assert.deepEqual(m.views,{'AAPL|D':a,'BTC|4H':b});
  assert.deepEqual(mergeSavedWork(m,{views:{'AAPL|D':b},viewsMod:{'AAPL|D':50}}).views['AAPL|D'],a,'older view loses');
  const gone=mergeSavedWork(m,{views:{},viewsMod:{'AAPL|D':300}});
  assert.equal(gone.views['AAPL|D'],undefined);assert.equal(gone.viewsMod['AAPL|D'],300);
  assert.deepEqual(mergeSavedWork(gone,{views:{'AAPL|D':a},viewsMod:{'AAPL|D':150}}).views['AAPL|D'],undefined,'older device cannot resurrect a forgotten view');
  assert.deepEqual(mergeSavedWork(m,{notes:{}}).views,m.views,'a save without viewsMod keeps views');
  assert.deepEqual(mergeSavedWork(m,{views:{'X|bad':a},viewsMod:{'X|bad':999,'__proto__':999}}).views,m.views,'bad keys ignored');
  console.log('PASS: saved views merge per view');
}
// Quarter thirds (2026-11-02) sync with their grid row; only `true` is kept.
assert.equal(mergeSavedWork({},{chartPrefs:{version:2,stockGrids:{'1H':{division:'Q',modifiedAt:5,thirds:true}}}}).chartPrefs.stockGrids['1H'].thirds,true,'Quarter thirds sync');
assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{'1H':{division:'Q',modifiedAt:5,thirds:1}}}}).chartPrefs.grids['1H'].thirds,undefined,'Only true is kept');
console.log('PASS: quarter thirds sync');
// Day / Week / Month parts, a switch each (2026-12-22).
{const g=row=>mergeSavedWork({},{chartPrefs:{version:2,grids:{'15m':row}}}).chartPrefs.grids['15m'];
assert.deepEqual(g({division:'DY',modifiedAt:5,splitsOff:['WK','x','M']}).splitsOff,['WK','M'],'each split switch syncs');
assert.deepEqual(g({division:'WK',modifiedAt:5,split:false}).splitsOff,['WK'],'the first shared switch counts for its grid');
assert.equal(g({division:'WK',modifiedAt:5}).splitsOff,undefined,'on by default');}
console.log('PASS: split switches sync');
// Term fourths (2026-11-04) sync the same way.
assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{D:{division:'T',modifiedAt:5,fourths:true}}}}).chartPrefs.grids.D.fourths,true,'Term fourths sync');
assert.equal(mergeSavedWork({},{chartPrefs:{version:2,grids:{D:{division:'T',modifiedAt:5,fourths:1}}}}).chartPrefs.grids.D.fourths,undefined,'Only true is kept');
console.log('PASS: term fourths sync');
// Overlay MA settings (2026-11-16): the record wins whole on `at`; each chart
// timeframe's switches win on their own row stamp, so a Daily edit never
// touches 1H or Monthly; a save without overlayPrefs keeps what is stored.
const rec={set:'std',maW:1,proj:{on:false,w:.6},ma:{oD:100,oW:100,oM:80,oP:100}};
const on=(D,W,M)=>({D,W,M});
const ovNew={at:200,...rec,htf:{D:{on:on(false,false,true),at:200}}};
const ovOld={at:150,...rec,set:'wide',htf:{D:{on:on(false,true,false),at:150}}};
assert.deepEqual(mergeSavedWork({},{overlayPrefs:ovNew}).overlayPrefs,ovNew,'first overlay record is stored');
assert.deepEqual(mergeSavedWork({overlayPrefs:ovNew},{overlayPrefs:ovOld}).overlayPrefs,ovNew,'an older overlay record cannot replace a newer one');
assert.deepEqual(mergeSavedWork({overlayPrefs:ovOld},{overlayPrefs:ovNew}).overlayPrefs,ovNew,'a newer overlay record replaces the stored one');
assert.deepEqual(mergeSavedWork({overlayPrefs:ovNew},{notes:{}}).overlayPrefs,ovNew,'a save without overlay settings keeps them');
assert.equal('overlayPrefs' in mergeSavedWork({},{overlayPrefs:{at:0}}),false,'an empty record is not stored');
const hourly=mergeSavedWork({overlayPrefs:ovNew},{overlayPrefs:{htf:{'1H':{on:on(true,false,false),at:300}}}}).overlayPrefs;
assert.deepEqual(hourly.htf.D,ovNew.htf.D,'a 1H edit leaves Daily as it was');
assert.deepEqual(hourly.htf['1H'].on,on(true,false,false),'the 1H edit is stored');
assert.equal(hourly.set,'std','a save with switches only keeps the record');
const daily=mergeSavedWork({overlayPrefs:hourly},{overlayPrefs:{htf:{D:{on:on(false,false,false),at:400},'1H':{on:on(false,false,false),at:100}}}}).overlayPrefs;
assert.deepEqual(daily.htf.D.on,on(false,false,false),'a newer Daily row wins');
assert.deepEqual(daily.htf['1H'].on,on(true,false,false),'an older 1H row from the same save does not');
assert.deepEqual(mergeSavedWork({overlayPrefs:{htf:{D:{on:on(false,false,true),at:0}}}},{overlayPrefs:{htf:{D:{on:on(false,true,false),at:0}}}}).overlayPrefs.htf.D.on,on(false,false,true),'unstamped on both sides: the stored row stays');
console.log('PASS: overlay MA settings sync (record and per-timeframe switches)');
// The two shades (2026-12-29) sync per chart timeframe, newest row first.
{
  const sh=(on,at,flipBy={},lvl=65)=>({v:{on,lvl,color:'#9ca3af',flip:false,flipBy},at});
  const go=(a,b)=>mergeSavedWork({overlayPrefs:a},{overlayPrefs:b}).overlayPrefs;
  assert.deepEqual(go({shade:{D:sh(true,5)}},{shade:{D:sh(false,9),'1m':sh(true,3)}}).shade,{D:sh(false,9),'1m':sh(true,3)},'the newer Daily shade wins, 1m is added');
  assert.deepEqual(go({shade:{D:sh(true,9)}},{shade:{D:sh(false,5)}}).shade.D,sh(true,9),'an older one does not');
  assert.deepEqual(go({shade:{D:sh(false,0,{crypto:true})}},{shade:{D:sh(true,0,{stocks:true},100)}}).shade.D,sh(true,0,{crypto:true,stocks:true},100),'set before the sync: on wins, swaps of both are kept');
  assert.deepEqual(go({shade:{D:sh(false,4)}},{shade:{D:sh(true,0)}}).shade.D,sh(false,4),'a real switch beats one from before');
  assert.deepEqual(go({rib:{D:{v:{on:true,lvl:35},at:2}}},ovNew),{...ovNew,rib:{D:{v:{on:true,lvl:35},at:2}}},'an app from before keeps the shades');
  assert.equal('shade' in (go({},{at:9,...rec,shade:{'../x':sh(true,1),D:7}})),false,'a bad row is not stored');
}
await import('./ladder_alerts_test.mjs');

// Index groups (2026-12-19) are kept and merged by the Worker like the markets.
{
  const m = mergeSavedWork({ chartPrefs: { version: 2, euIndexGrids: { D: { division: 'M9', modifiedAt: 5 } } } },
    { chartPrefs: { version: 2, usIndexGrids: { D: { division: 'Y', modifiedAt: 6 } } } });
  assert.equal(m.chartPrefs.euIndexGrids.D.division, 'M9', 'EU index grid kept');
  assert.equal(m.chartPrefs.usIndexGrids.D.division, 'Y', 'US index grid merged');
}
