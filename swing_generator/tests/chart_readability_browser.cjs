const {chromium}=require('@playwright/test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const url=process.env.DESKTOP_URL||'http://127.0.0.1:8000',live=process.env.DESKTOP_LIVE==='1';
const crypto=require('node:crypto');
async function verifyProduction(page) {
 const paths=['index.html','static/js/app.js','static/css/style.css','static/js/modules/chart-readability.js','static/js/modules/drawing-toolbar.js','sw.js'];
 const hashes=await page.evaluate(async paths=>{
  const result={};
  for(const p of paths){
   const r=await fetch('/'+(p==='index.html'?'':p)+'?verify='+Date.now(),{cache:'no-store'});
   if(!r.ok)throw Error(p+' HTTP '+r.status);
   const bytes=await r.arrayBuffer();
   result[p]=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  }return result;
 },paths);
 for(const p of paths)assert.equal(hashes[p],crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'../webapp/publish/ui',p))).digest('hex'),p+' exact released package');
 const app=fs.readFileSync(path.join(__dirname,'../webapp/publish/ui/static/js/app.js'),'utf8');
 assert.ok(app.includes('https://swingpulse-sync.xabilon18.workers.dev'),'normal production sync');
 assert.ok(!app.includes('/__preview-sync'),'no review isolation in production');
 assert.equal(await page.locator('script[src*="review-sandbox"]').count(),0);
 console.log('PASS exact production assets, normal sync and service-worker package');
}
const out='readability-review-results';fs.mkdirSync(out,{recursive:true});
async function ready(page){await page.waitForFunction(()=>document.querySelector('#chartFullHost')?._reelCtx&&document.querySelector('#chartFullHost .reel-native-ma'),{timeout:60000});}
// Switch timeframe and wait for the NEW chart: ready() alone passes on the
// chart still showing (the old timeframe's), so mark it first.
// Yearly waits for the chart only: its MA10 needs over 10 closed years, so an
// instrument younger than that (ALGOUSDT, release 2026-12-14 22:40 SAST) has
// no MA line there, and the chart screen opens on whichever chart the live
// list starts with.
async function toTf(page,tf){
 await page.evaluate(tf=>{const h=document.querySelector('#chartFullHost');if(h&&h._reelCtx)h._reelCtx.stale=1;window.SP.setTimeframe(tf);},tf);
 await page.waitForFunction(tf=>document.body.dataset.tf===tf&&document.querySelector('#chartFullHost')?._reelCtx&&!document.querySelector('#chartFullHost')._reelCtx.stale,tf,{timeout:60000});
 if(tf==='Y')await page.waitForFunction(()=>document.querySelector('#chartFullHost svg.reel-svg'),null,{timeout:60000});
 else await ready(page);
}
async function open(page,width){
  const load=async()=>{await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('.up-skip').waitFor({timeout:60000});};
  await load();
  // Live: the browser must run this build's files (live_page_build.cjs).
  if(live)await require('./live_page_build.cjs')(page,url,{reload:load});
  await page.locator('.up-skip').click();
  await page.evaluate(() => window.SP.navigateToTab('charts'));
  await page.evaluate(tf => window.SP.setTimeframe(tf), '3H');
  // Live: always the same long-established instrument, not whichever chart the
  // live list opens on (2026-12-14: it opened on ALGOUSDT, under 10 years old and
  // down 97%, so its Yearly MA and the ladder's split lines on 2H were not there
  // to measure, and the release stopped twice).
  // Asked for only once the chart screen has drawn its own first chart: asked
  // for earlier, while the live data was still loading, the screen's own
  // opening won and it stayed on ALGOUSDT (release 2026-12-14 23:09 SAST).
  // The chart screen: full screen below 1024px, the workspace above (no
  // Charts tab or small cards since 2026-11-27).
  await ready(page);
  if(live){
   await page.evaluate(n=>window.SP.openChartFor(n),'ABT');
   await page.waitForFunction(()=>document.querySelector('#chartFullHost')?._reelCtx?.name==='ABT',null,{timeout:60000});
   await ready(page);
  }
}
async function menu(page,on=true){
  if(await page.locator('#chartFull .reel-tf-menu').count()!==Number(on))await page.locator('#chartFull [data-act="tf-menu"]').click();
}
async function frame(page){return page.locator('#chartFullHost').evaluate(h=>({lo:h._reelCtx.sc.lo,hi:h._reelCtx.sc.hi,t:h._reelCtx.b.t}));}
// Found and read in ONE page task: a live price repaints the open chart
// (reelRepaintLiveForming) and replaces its lines, so a handle taken first
// can be detached by the time it is read (NaN; release 2026-11-25 05:18 SAST).
async function widthOf(page,selector,root='#chartFullHost'){
 const h=await page.waitForFunction(q=>{const e=document.querySelector(q);const v=e?parseFloat(getComputedStyle(e).strokeWidth):NaN;return Number.isFinite(v)?v:null;},root+' '+selector,{timeout:15000});
 return h.jsonValue();
}
// A ladder line is a whole number of screen dots (reelCrispLadder), written in the
// chart's own units: the same dots can differ in the third decimal when the chart's
// width does (release 2026-12-26, 3.846 and 3.845). One dot is far more than 0.02.
function sameDots(a,b){assert.ok(Math.abs(a-b)<0.02,`ladder width changed: ${a} and ${b}`);}
async function axis(page){return page.locator('#chartFullHost').evaluate(h=>{
 const texts=[...h.querySelectorAll('.reel-price-tick,.reel-axis-last')].map(e=>{const r=e.getBoundingClientRect();return {text:e.textContent,top:r.top,bottom:r.bottom};}).sort((a,b)=>a.top-b.top);
 const hrect=h.getBoundingClientRect();return {texts,height:hrect.height,plot:h._reelCtx.plotPx,lo:h._reelCtx.sc.lo,hi:h._reelCtx.sc.hi};
});}
function noOverlap(a){for(let i=1;i<a.texts.length;i++)assert.ok(a.texts[i].top>=a.texts[i-1].bottom+1,JSON.stringify(a));}
(async()=>{
 const browser=await chromium.launch(),report=[];let currentPage;
 try{
  for(const [w,h] of [[1366,900],[390,844],[320,640]]){
   const context=await browser.newContext({viewport:{width:w,height:h}}),page=await context.newPage(),errors=[];
   currentPage=page;page.on('pageerror',e=>errors.push(e.message));
   if(!live)await page.route('**/ma500/**',async r=>{
    const relative=decodeURIComponent(new URL(r.request().url()).pathname.split('/ma500/')[1]);
    const f=path.join(__dirname,'../webapp/publish/browser-data',relative);
    let b=fs.existsSync(f)?fs.readFileSync(f):Buffer.from('null');if(b[0]===31&&b[1]===139)b=zlib.gunzipSync(b);
    await r.fulfill({contentType:'application/json',body:b});
   });
   await open(page,w);
   if(process.env.READABILITY_PRODUCTION==='1'&&w===1366)await verifyProduction(page);
   await page.locator('#chartFull [data-act="chart-view-save"]').click();
   const before=await frame(page),saved=await page.evaluate(()=>localStorage.getItem('sp-views'));
   const native=[];
   for(const n of [1,2,3]){
    await menu(page);await page.locator(`[data-act="chart-weight"][data-part="nativeW"][data-v="${n}"]`).click();
    native.push(await widthOf(page,'.reel-native-ma'));assert.deepEqual(await frame(page),before,'MA thickness cannot change scale or dates');
   }
   assert.ok(native[0]<native[1]&&native[1]<native[2]);
   // Thick is 7 units on a phone; a wider chart scales every line onto the
   // iPhone 13 card's CSS pixels (reelMatchPhoneStrokes, 360/520 of a unit).
   assert.ok(Math.abs(native[2]-(w>=1024?7*360/520:7))<0.01,'original native weight retained (phone pixels): '+native[2]);
   await page.locator('[data-act="chart-weight"][data-part="nativeW"][data-v="1"]').click();
   for(const tf of ['D','W','M']){
    const button=page.locator(`[data-act="ov-htf"][data-tf="${tf}"]`);
    if(await button.count()&&await button.getAttribute('aria-checked')!=='true')await button.click();
   }
   // Drawn, not "visible": a flat average has no height, which Playwright calls hidden.
   await page.locator('#chartFullHost .reel-ov polyline').first().waitFor({state:'attached',timeout:60000});
   // Read only a SETTLED overlay (2026-11-09). Reading straight after the
   // click failed at random on two production releases (2026-11-08 #168,
   // 2026-11-09 #175; both passed on a re-run): the repaint had not landed
   // yet, or the Weekly/Monthly lines arrived between two reads, so index i
   // no longer named the same line (the same flaw the projection check below
   // was fixed for). Wait until four reads 250 ms apart agree and, after a
   // width change, differ from the read before it.
   const ovRead=()=>page.locator('#chartFullHost .reel-ov > polyline').evaluateAll(es=>es.map(e=>parseFloat(getComputedStyle(e).strokeWidth)));
   const ovSettled=async before=>{
    let last=null,same=0;
    for(let t=0;t<80;t++){
     const cur=await ovRead(),key=JSON.stringify(cur);
     same=last&&key===JSON.stringify(last)?same+1:0;
     if(same>=3&&cur.length&&(!before||key!==JSON.stringify(before)))return cur;
     last=cur;await page.waitForTimeout(250);
    }
    return last;
   };
   // A line whose data is still downloading arrives after a read has settled
   // (2026-12-22, live: 10/12/12 lines). Lines are only ever added, so read
   // the three widths again until every read holds the same lines.
   let overlay=[];
   for(let tries=0;tries<4;tries++){
    const last=overlay[2];overlay=[];
    for(const n of [.32,.45,.6]){
     await page.locator(`[data-act="ov-maw"][data-v="${n}"]`).click();
     overlay.push(await ovSettled(overlay.length?overlay[overlay.length-1]:last));
    }
    if(overlay.every(o=>o.length===overlay[0].length))break;
   }
   assert.ok(overlay[0].length>0);
   assert.ok(overlay[0].length===overlay[1].length&&overlay[1].length===overlay[2].length,'the same overlay lines on every read: '+overlay.map(o=>o.length).join('/'));
   for(let i=0;i<overlay[0].length;i++)assert.ok(overlay[0][i]<overlay[1][i]&&overlay[1][i]<overlay[2][i],'each overlay family changes width');
   const pj=page.locator('[data-act="ov-proj"]');if(await pj.getAttribute('aria-checked')!=='true')await pj.click();
   // Compare each projection FAMILY with itself (keyed by its stroke: the
   // monthly line takes the MA colours, weekly and daily their own), after the
   // set of lines stops changing. Reading only the FIRST polyline compared
   // different lines whenever the monthly (thickest) one was missing on one
   // read and present on the next: a random red on 2026-11-03 that passed on
   // the re-run.
   const projByFamily=()=>page.locator('#chartFullHost .reel-ov-proj polyline').evaluateAll(es=>{const o={};
    es.forEach(e=>{const k=e.getAttribute('stroke');o[k]=Math.max(o[k]||0,parseFloat(getComputedStyle(e).strokeWidth));});return o;});
   const settled=async()=>{let prev='';for(let i=0;i<50;i++){const cur=JSON.stringify(await projByFamily());
    if(cur!=='{}'&&cur===prev)return JSON.parse(cur);prev=cur;await page.waitForTimeout(100);}return JSON.parse(prev||'{}');};
   const projection=[];
   for(const n of [.32,.45,.6]){
    await page.locator(`[data-act="ov-pjw"][data-v="${n}"]`).click();
    projection.push(await settled());
   }
   const families=Object.keys(projection[0]).filter(k=>projection.every(p=>k in p));
   assert.ok(families.length>0,'a projection line is drawn at every weight: '+JSON.stringify(projection));
   for(const k of families)assert.ok(projection[0][k]<projection[1][k]&&projection[1][k]<projection[2][k],
    'each projection family changes width: '+k+' '+JSON.stringify(projection.map(p=>p[k])));
   await page.locator('[data-act="ov-pjw"][data-v="0.6"]').click();
   await page.locator('[data-act="ov-maw"][data-v="0.6"]').click();
   const grid=[];for(const n of [1,2,3]){
    await page.locator(`[data-act="chart-weight"][data-part="gridW"][data-v="${n}"]`).click();grid.push(await widthOf(page,'.reel-tgrid'));
   }assert.ok(grid[0]<grid[1]&&grid[1]<grid[2]);
   await page.locator('[data-act="chart-weight"][data-part="gridW"][data-v="1"]').click();await menu(page,false);
   const weights={};await page.locator('#chartFull [data-act="channel"]').click();
   const toolbar=page.locator('#chartFull .reel-toolbar');
   // The Ladder tool is on the Yearly chart only (2026-12-12), so it is
   // weighed there; a Yearly ladder shows on 2H too, where it is read again
   // after expanding.
   const weigh=async(kind,selector)=>{
    if(await toolbar.evaluate(e=>e.classList.contains('is-collapsed')))await toolbar.locator('.reel-draw-fold').click();
    // The tools show while adding; "+" opens them over a selected drawing.
    if(!(await toolbar.locator(`[data-kind="${kind}"]`).isVisible()))await toolbar.locator('[data-act="draw-add"]').click();
    await toolbar.locator(`[data-kind="${kind}"]`).click();
    if(await toolbar.evaluate(e=>e.classList.contains('is-collapsed')))await toolbar.locator('.reel-draw-fold').click();
    await toolbar.locator('[data-act="draw-tab"][data-tab="style"]').click();
    assert.deepEqual(await toolbar.locator('[data-act="draw-weight"]').allTextContents(),['Thin','Medium','Thick']);
    const vals=[];for(const n of [1,2,3]){
     await toolbar.locator(`[data-act="draw-weight"][data-v="${n}"]`).click();
     vals.push(await widthOf(page,'.reel-draw.is-sel '+selector));
    }
    assert.ok(vals[0]<vals[1]&&vals[1]<vals[2],kind+' distinct visible widths');weights[kind]=vals;
    await toolbar.locator('[data-act="draw-weight"][data-v="1"]').click();
    assert.ok(await page.locator('#chartFull .reel-draw.is-sel .reel-ch-grab').count()>0,'Thin '+kind+' retains large drag targets');
    const hit=await page.locator('#chartFull .reel-draw.is-sel .reel-ch-grab').first().getAttribute('r');assert.equal(hit,'42');
    if(kind!=='ladder')await toolbar.locator('[data-act="draw-delete"]').click();
   };
   for(const [kind,selector] of Object.entries({channel:'.reel-ch-edge',trend:'.reel-ch-edge',hline:'.reel-ch-edge',vline:'.reel-ch-edge',circle:'.reel-circle',triangle:'.reel-tri',entry:'.reel-entry',buy:'.reel-entry',sell:'.reel-entry'}))await weigh(kind,selector);
   assert.equal(await toolbar.locator('[data-kind="ladder"]').count(),0,'no Ladder tool on 2H');
   await toolbar.locator('[data-act="draw-done"]').click();
   await toTf(page,'Y');
   await page.locator('#chartFull [data-act="channel"]').click();
   await weigh('ladder','.reel-ladder:not(.reel-ladder-key)');
   await toolbar.locator('[data-act="draw-done"]').click();
   await toTf(page,'3H');
   // On 2H a Yearly ladder is split (12 steps a 10%), so its lines are drawn
   // at the split widths: read those, and the same after expanding.
   const ladderOnHourly='.reel-ladder.reel-ladder-daily:not(.reel-ladder-key)',ladderHourly=await widthOf(page,ladderOnHourly);
   const normalAxis=await axis(page);noOverlap(normalAxis);
   const channels=await page.evaluate(()=>localStorage.getItem('sp-channels'));
   const prefs=await page.evaluate(()=>JSON.parse(localStorage.getItem('sp-overlay')));
   assert.equal(prefs.nativeW['3H'],1);assert.equal(prefs.maW.D,.6);assert.equal(prefs.proj.w,.6);
   await page.screenshot({path:`${out}/${w}-thin.png`});
   console.log(`READABILITY_IMAGE_${w}=`+(await page.screenshot({type:'jpeg',quality:60})).toString('base64'));
   if(w>=1024){
    await page.locator('[data-act="desktop-expand"]').click();await ready(page);noOverlap(await axis(page));
    assert.equal(await widthOf(page,'.reel-native-ma'),native[0]);sameDots(await widthOf(page,ladderOnHourly),ladderHourly);
    await page.keyboard.press('Escape');await ready(page);
   }else{
    // Closed and opened again (it reopens on the chart last looked at).
    await page.locator('#chartFull [data-act="chart-full-close"]').click();
    await page.evaluate(() => window.SP.navigateToTab('charts'));await ready(page);
   }
   assert.deepEqual(await frame(page),before,'saved price range and dates survive settings/expand');
   assert.equal(await page.evaluate(()=>localStorage.getItem('sp-views')),saved);
   await page.reload({waitUntil:'domcontentloaded'});
   if(await page.locator('.up-skip').isVisible())await page.locator('.up-skip').click();
   // A chart left open reopens as the list it came from, not the chart
   // (user, 2026-11-29: "open app on the last used list and not chart"):
   // on a phone the Watchlist with no chart screen; then open it again.
   // The saved place is put back once the data is in (resumePlace), so wait
   // for the Watchlist's rows and let it settle before opening the chart:
   // opened sooner, the put-back took it straight back to the Watchlist
   // (the 1366 run, 2026-11-29).
   await page.waitForFunction(()=>document.querySelector('.nav-tab.active')?.dataset.tab==='watchlist'&&document.querySelector('#wl2Body .wl2-row'),null,{timeout:60000});
   await page.waitForTimeout(1500);
   if(w<1024)assert.equal(await page.locator('#chartFull.open').count(),0,'reopens on the list, not the chart');
   await page.evaluate(() => window.SP.navigateToTab('charts'));
   await ready(page);
   assert.equal(await widthOf(page,'.reel-native-ma'),native[0],'native preference restored');
   assert.equal(await page.evaluate(()=>localStorage.getItem('sp-channels')),channels,'drawing weights restored without migration');
   noOverlap(await axis(page));
   assert.deepEqual(errors,[]);report.push({width:w,height:h,native,overlay,projection,grid,weights,axis:normalAxis});
   await context.close();
  }
  fs.writeFileSync(out+'/checks.json',JSON.stringify(report,null,2));
  console.log('PASS universal weights, native/overlay/projection, all 10 tools, hit targets, saved settings/drawings, price framing, expanded and reopened views and adaptive axis');
 }catch(e){if(currentPage&&!currentPage.isClosed()){await currentPage.screenshot({path:out+'/failure.png'});console.log('READABILITY_FAILURE='+(await currentPage.screenshot({type:'jpeg',quality:55})).toString('base64'));}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
