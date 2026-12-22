const assert = require('node:assert/strict');
const prefs = require('../webapp/static/js/modules/chart-preferences.js');
const backups = require('../webapp/static/js/modules/saved-work.js');
const storage = new Map([['swingpulse-grid-divisions', JSON.stringify({'1H':'Q','4H':'M',D:'Y'})]]);
const disk = {getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))};
let user='zabs', now=100, edits=0;
const a=prefs.create({storage:disk,key:()=>`prefs__${user}`,now:()=>now++,onChange:()=>edits++});
assert.equal(a.division('1H').code,'Q');
assert.equal(a.snapshot().grids['1H'].modifiedAt,0,'Migration does not overwrite a newer remote preference');
assert.equal(a.division('1H','stocks').code,'Q','Stocks inherit the old appearance once');
assert.equal(a.division('4H','indices').code,'M');
a.mergeRemote({grids:{D:{division:'H',modifiedAt:0}}});
assert.equal(a.division('D').code,'H','Untimed legacy choices converge to the synced copy');
const b=prefs.create({storage:{getItem:()=>null,setItem:()=>{}},key:()=>'',now:()=>200});
a.set('1H','M');b.set('4H','H');
a.mergeRemote(b.snapshot());b.mergeRemote(a.snapshot());
assert.equal(a.division('1H').code,'M');assert.equal(b.division('1H').code,'M');
assert.equal(a.division('4H').code,'H');assert.equal(b.division('4H').code,'H');
a.mergeRemote({grids:{'1H':{division:'Y',modifiedAt:1}}});assert.equal(a.division('1H').code,'M');
assert.equal(a.set('1H','W'),false);assert.equal(a.pending(b.snapshot()),false);
user='hemi';a.reload();assert.equal(a.division('1H').code,'Q','Another user has an independent store');
user='zabs';a.reload();assert.equal(a.division('1H').code,'M');
a.set('1H','H','stocks');a.set('4H','Q','indices');
assert.ok(a.pending(b.snapshot()),'Group edits need sync');
b.mergeRemote(a.snapshot());
assert.equal(b.division('1H','stocks').code,'H');
assert.equal(b.division('4H','indices').code,'Q');
assert.equal(b.division('1H').code,'M','A stock edit leaves other markets unchanged');
a.mergeRemote({version:1,grids:{'1H':{division:'Y',modifiedAt:500}}});
assert.equal(a.division('1H','stocks').code,'H','Old clients cannot replace stock choices');
// Markets split out of 'other' (2026-10-21) read it until set, then stand alone.
assert.equal(a.division('1H','energy').code,a.division('1H').code,'Energy starts from the other-markets grid');
assert.equal(a.division('1H','crypto').code,a.division('1H').code);
const otherBefore=a.division('1H').code,oil=otherBefore==='Q'?'M':'Q';
a.set('1H',oil,'energy');
assert.equal(a.division('1H','energy').code,oil);
assert.equal(a.division('1H','crypto').code,otherBefore,'An energy edit leaves crypto unchanged');
assert.equal(a.division('1H').code,otherBefore,'An energy edit leaves other markets unchanged');
b.mergeRemote(a.snapshot());assert.equal(b.division('1H','energy').code,oil,'Energy choices sync');
assert.equal(a.division('1H','stocks').code,'H','Stocks never read the other-markets grid');
a.reload();assert.equal(a.division('1H','stocks').code,'H','Groups survive a restart');
assert.equal(a.set('4H','W','stocks'),false,'Keep the requested M/Q/H/Y choices');
assert.equal(a.set('4H','M','invalid'),false);
user='hemi';a.reload();assert.equal(a.division('1H','stocks').code,'Q','Group settings are user-specific');
user='zabs';a.reload();
const backup={format:'SwingPulseBackup',version:1,user:'zabs',savedAt:'2026-10-10T00:00:00Z',data:{channels:{GOLD:{'1H':[{kind:'channel',p1:100,p2:110}]}},notes:{GOLD:'Watch the breakout'},watchlists:{lists:[{id:'one',name:'Main',items:['GOLD']}],mod:1},views:{},grids:a.snapshot(),overlay:{}}};
assert.equal(backups.summary(backups.parse(JSON.stringify(backup))).drawings,1);
const restored=backups.parse(JSON.stringify(backup));
assert.equal(restored.data.grids.stockGrids['1H'].division,'H');
const total=Object.values(prefs.scopes).reduce((n,field)=>n+Object.keys(a.snapshot()[field]).length,0);
assert.equal(backups.summary(restored).grids,total);
a.set('1H','M','stocks');a.restore(restored.data.grids);
assert.equal(a.division('1H','stocks').code,'H');
assert.ok(a.snapshot().stockGrids['1H'].modifiedAt>restored.data.grids.stockGrids['1H'].modifiedAt);
const oldBackup=backups.validate({...backup,data:{...backup.data,grids:{version:1,grids:{'4H':{division:'Y',modifiedAt:10}}}}});
assert.equal(oldBackup.data.grids.stockGrids['4H'].division,'Y','An old backup restores its formerly shared grid to all groups');
assert.equal(oldBackup.data.grids.indexGrids['4H'].division,'Y');
assert.throws(()=>backups.parse('not json'));
assert.throws(()=>backups.parse('{"format":"SwingPulseBackup","version":1,"data":{"__proto__":{}}}'));
assert.throws(()=>backups.validate({...backup,version:99}));
assert.throws(()=>backups.validate({...backup,data:{...backup.data,channels:{GOLD:{D:[{kind:'ladder',p1:'bad'}]}}}}));
assert.ok(!JSON.stringify(backups.validate({...backup,password:'hidden',data:{...backup.data,syncToken:'hidden'}})).includes('hidden'),'Credentials are never exported');
console.log('PASS: grid migration, user isolation, independent device merges, older changes, backup validation and credential exclusion');
// Storage used (2026-12-19): sizes per group, everything else, and the near-full warning.
{
  const items=new Map([['sp-views__zabs','x'.repeat(986)],['sp-views-mod__zabs','y'.repeat(82)],['sp-work-backups__zabs','z'.repeat(2028)],['theme','dark']]);
  const ls={get length(){return items.size;},key:i=>[...items.keys()][i]??null,getItem:k=>items.get(k)??null};
  const r=backups.measure(ls,{'Saved chart views':['sp-views__zabs','sp-views-mod__zabs'],'Recovery copies (1)':['sp-work-backups__zabs'],'Missing':['nope']});
  assert.equal(r.used,1000+100+2049+9);
  assert.deepEqual(r.parts.map(p=>[p.label,p.size]),[['Recovery copies (1)',2049],['Saved chart views',1100],['Missing',0],['Everything else',9]]);
  const lines=backups.storageLines(r,{size:300*1024,at:0},true);
  assert.match(lines.device,/^This device: 3 KB of about 5 MB used \(0%\)$/);
  assert.equal(lines.parts,'Recovery copies (1) 2 KB · Saved chart views 1 KB · Everything else 9 bytes','Empty groups are left out');
  assert.equal(lines.cloud,'Synced copy on Cloudflare: 300 KB of 25 MB');
  assert.equal(backups.storageLines(r,null,false).cloud,'Synced copy on Cloudflare: sign in to sync.');
  assert.match(backups.storageLines(r,{size:0},true).cloud,/not checked yet/);
  const full=backups.storageLines({used:4.5*1024*1024,share:0.9,parts:[]},null,true);
  assert.ok(full.full);assert.match(full.device,/4\.50 MB of about 5 MB used \(90%\)\. Getting full/);
  assert.equal(backups.measure({getItem:()=>{throw new Error('blocked');}},{a:['k']}).used,0,'Blocked storage measures as empty');
}


// Storage full (2026-12-19): remember() keeps fewer recovery copies rather
// than none, newest first.
{
  const big = 'y'.repeat(1000), store = new Map(), quota = 3500;
  const size = () => [...store.values()].reduce((n, v) => n + v.length, 0);
  const tight = { getItem: k => store.get(k) ?? null, setItem: (k, v) => {
    const next = size() - (store.get(k) || '').length + String(v).length;
    if (next > quota) throw new Error('QuotaExceededError');
    store.set(k, String(v));
  } };
  let n = 0;
  const work = backups.create({ storage: tight, key: () => 'bk', user: () => 'zabs',
    capture: () => ({ channels: {}, channelsMod: {}, notes: { a: big + (n++) }, watchlists: { lists: [], mod: 0 }, views: {}, grids: {}, overlay: {} }) });
  for (let i = 0; i < 6; i++) assert.equal(work.remember(true), true, 'a copy is kept on a full device');
  const kept = JSON.parse(store.get('bk'));
  assert.ok(kept.length >= 1 && kept.length < 5, 'fewer copies, not none: ' + kept.length);
  assert.ok(kept[0].data.notes.a.endsWith(String(n - 1)), 'the newest copy is the one kept first');
}

// Index groups (2026-12-19): each reads the 'indices' grid until set, and an
// EU edit leaves the US and currency indices alone.
{
  const st = new Map(), d = { getItem: k => st.get(k) ?? null, setItem: (k, v) => st.set(k, String(v)) };
  let t = 1000;
  const p = prefs.create({ storage: d, key: () => 'idx', now: () => t++ });
  p.set('D', 'H', 'indices');
  assert.equal(p.division('D', 'euIndices').code, 'H', 'EU indices start from the indices grid');
  assert.equal(p.division('D', 'usIndices').code, 'H');
  p.set('D', 'M9', 'euIndices');
  assert.equal(p.division('D', 'euIndices').code, 'M9', 'EU indices hold their own grid');
  assert.equal(p.division('D', 'usIndices').code, 'H', 'an EU edit leaves the US indices');
  assert.equal(p.division('D', 'ccyIndices').code, 'H', 'and the currency indices');
  p.setThirds('D', true, 'euIndices');
  assert.equal(p.thirds('D', 'usIndices'), false, 'EU thirds stay EU');
  const q = prefs.create({ storage: { getItem: () => null, setItem: () => {} }, key: () => '', now: () => 1 });
  q.mergeRemote(p.snapshot());
  assert.equal(q.division('D', 'euIndices').code, 'M9', 'index groups sync');
}

// 2026-12-22: Position drawings and a large store can be backed up; a deleted
// watchlist comes back on its own and its copy is not pushed out.
{
  const at=Date.now(), pos={kind:'pos',t:'2026-12-22',p:100,sl:95,tp:110};
  const big={};for(let i=0;i<3000;i++)big['I'+i]={D:[{...pos,tfs:['15m','3H','D','M','Y'],a:1,b:2,c:3}]};
  const views={};for(let i=0;i<9000;i++)views['I'+i+'|D']={a:1,b:2,c:3,d:4,e:5,f:6,g:7};
  assert.equal(backups.summary(backups.validate({...backup,data:{...backup.data,channels:big,views}})).drawings,3000);
  const lists=[{id:'a',name:'One',items:['GOLD']},{id:'b',name:'Two',items:['DAX']}];
  let work={channels:{},notes:{},watchlists:{lists,mod:1},views:{},grids:{},overlay:{}};
  const mem=new Map(),st={getItem:k=>mem.get(k)??null,setItem:(k,v)=>{const n=JSON.parse(v).length;if(n>2)throw new Error('full');mem.set(k,v);}};
  const make=()=>backups.create({storage:st,key:()=>'c',user:()=>'zabs',capture:()=>work});
  const copies=()=>JSON.parse(mem.get('c'));
  let w=make();assert.ok(w.remember(true));
  work={...work,watchlists:{lists:[lists[0]],mod:2}};assert.ok(w.remember(true));
  for(let i=0;i<4;i++){work={...work,notes:{GOLD:'n'+i},channels:{GOLD:{D:[pos]}}};assert.ok(w.remember(true));}
  assert.equal(copies().length,2);assert.equal(copies()[0].data.notes.GOLD,'n3');
  assert.deepEqual(backups.missingLists(copies()[1].data.watchlists,work.watchlists).map(l=>l.name),['Two'],'the copy with the deleted list stays');
  const before=mem.get('c');w=make();assert.ok(w.remember(true));assert.equal(mem.get('c'),before,'a reload with no change adds no copy');
  const old=copies();old[1].savedAt=new Date(at-8*864e5).toISOString();mem.set('c',JSON.stringify(old));
  work={...work,notes:{GOLD:'later'}};assert.ok(w.remember(true));
  assert.equal(backups.missingLists(copies()[1].data.watchlists,work.watchlists).length,0,'after a week it goes like any other');
}
console.log('PASS: backups with positions and large stores; deleted watchlist kept and found');

// A watchlist file (2026-12-22) carries lists alone and says so.
{
  const file={format:'SwingPulseBackup',version:1,listsOnly:true,data:{watchlists:{lists:[{id:'x',name:'X',items:['\u00a7Metals','GOLD']}]}}};
  const v=backups.validate(backups.validate(file));
  assert.equal(v.listsOnly,true);assert.equal(v.data.watchlists.lists[0].items.length,2);assert.deepEqual(v.data.channels,{});
  assert.throws(()=>backups.validate({...file,listsOnly:undefined}),/missing saved work/,'without the flag it is not a backup');
  assert.equal(backups.validate({...file,data:{...file.data,channels:{GOLD:{D:[{kind:'hline',p:1}]}}}}).data.channels.GOLD,undefined,'only its lists are read');
}
console.log('PASS: watchlist file');
