// Two independent devices use the real app and authenticated sync handler.
// The portable preview is generated from the built app with offline fixtures.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const worker = (await import(pathToFileURL(path.resolve(__dirname, '../webapp/sync-worker/src/index.js')))).default;
  const disk = new Map(), env = {USER_DATA:{get:async k=>disk.get(k)??null,put:async(k,v)=>disk.set(k,v),delete:async k=>disk.delete(k),list:async({prefix})=>({keys:[...disk.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name}))})}};
  // Both devices hold the token of an account already signed up through the
  // password step (the Worker only lets that step claim an account).
  disk.set('auth:zabs', require('node:crypto').createHash('sha256').update('test-token').digest('hex'));
  let offline = false;
  const browser = await chromium.launch({...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),args:['--no-sandbox','--disable-crashpad-for-testing']});
  const errors=[];
  const html = process.env.SP_PREVIEW_HTML && fs.readFileSync(process.env.SP_PREVIEW_HTML,'utf8')
    .replace('window.fetch = async function(input) {','window.fetch = async function(input, options = {}) {')
    .replace("  const key = url.pathname.split('/ma500/')[1];", "  if (url.hostname === 'swingpulse-sync.xabilon18.workers.dev') { const reply = await window.__testSync(url.href, options); return new Response(reply.body, {status:reply.status,headers:{'content-type':'application/json'}}); }\n  const key = url.pathname.split('/ma500/')[1];");
  async function device() {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    async function syncRequest(url,options) {
      if(offline) throw new Error('Offline test');
      if(new URL(url).pathname.startsWith('/run')) return {status:200,body:JSON.stringify({ok:true,status:'none'})};
      const response=await worker.fetch(new Request(url,{method:options.method||'GET',headers:options.headers,body:options.body}),env);
      return {status:response.status,body:await response.text(),headers:Object.fromEntries(response.headers)};
    }
    const storageInit=()=>{
      if(location.protocol!=='about:') {
        localStorage.setItem('sp-user','zabs'); localStorage.setItem('sp-sync-token__zabs','test-token'); return;
      }
      const values=new Map([['sp-user','zabs'],['sp-sync-token__zabs','test-token']]);
      Object.defineProperty(window,'localStorage',{value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}});
    };
    if(html) {
      await page.route('**/*',r=>r.abort());
      await page.exposeFunction('__testSync',syncRequest);
      await page.evaluate(storageInit);
      await page.setContent(html,{waitUntil:'domcontentloaded'});
    } else {
      await page.addInitScript(storageInit);
      await page.route('**/swingpulse-sync.xabilon18.workers.dev/**',async route=>{
        try {
          const req=route.request(),reply=await syncRequest(req.url(),{method:req.method(),headers:req.headers(),body:req.postData()||undefined});
          await route.fulfill({status:reply.status,body:reply.body,contentType:'application/json',headers:{'access-control-allow-origin':'*',...reply.headers}});
        } catch (_) { await route.abort(); }
      });
      await page.route('**/ma500/**',async route=>{
        const relative=new URL(route.request().url()).pathname.split('/ma500/')[1];
        const file=path.resolve(__dirname,'../webapp/publish/browser-data',relative);
        let body=fs.existsSync(file)?fs.readFileSync(file):Buffer.from('null');
        if(body[0]===0x1f&&body[1]===0x8b)body=require('node:zlib').gunzipSync(body);
        await route.fulfill({body,contentType:'application/json'});
      });
      await page.goto(process.env.SMOKE_URL||'http://127.0.0.1:8000',{waitUntil:'networkidle'});
      await page.evaluate(() => window.SP.navigateToTab('charts'));
    }
    await page.locator('#chartFull .reel-chart svg').first().waitFor();
    return page;
  }
  // The chart covers the top bar (no Charts tab since 2026-11-27): Saved
  // work is reached with the chart closed, the chart settings with it open.
  const ensureChart=async page=>{if(!(await page.locator('#chartFull.open').count()))await openChart(page,'TEST');};
  async function grid(page,tf,division) {
    await ensureChart(page);
    await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
    await page.locator('#chartFull .reel-chart svg').first().waitFor();
    await page.locator('#chartFull [data-act="grid-menu"]').first().click();
    const scope=await page.locator('.reel-grid-menu [data-division="'+division+'"]').getAttribute('data-grid-scope');
    await page.locator('.reel-grid-menu [data-division="'+division+'"]').click();
    await page.locator('#chartFull [data-act="grid-menu"]').first().click();
    return page.evaluate(s=>window.SwingPulseModules.chartPreferences.scopes[s],scope);
  }
  async function sync(page,fail=false) {
    if(await page.locator('#chartFull.open').count())await page.locator('#chartFull [data-act="chart-full-close"]').click();
    await page.locator('#userMenuBtn').click();
    await page.locator('#savedWorkBtn').click();
    await page.locator('[data-work-sync]').click();
    await page.waitForFunction(fail=>document.querySelector('[data-work-message]').textContent.includes(fail?'unavailable':'Synced'),fail);
    // Storage used: the device line always, the synced copy's size once a sync landed.
    assert.match(await page.locator('[data-work-storage]').textContent(),/of about 5 MB used/);
    if(!fail)assert.match(await page.locator('[data-work-storage-cloud]').textContent(),/Synced copy on Cloudflare: [\d.]+ (bytes|KB|MB) of 25 MB/);
    await page.locator('[data-work-close]').click();
  }
  const prefs=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('sp-chart-prefs__zabs')));
  try {
    const first=await device(),second=await device();
    const field=await grid(first,'D','H'); await sync(first); await sync(second);
    assert.equal((await prefs(second))[field]['D'].division,'H','Second device receives first device grid');
    await grid(second,'3H','Y'); await sync(second); await sync(first);
    assert.equal((await prefs(first))[field]['3H'].division,'Y');
    assert.equal((await prefs(first))[field]['D'].division,'H','Editing 2H preserves Daily');
    await openChart(first, 'TEST');
    await first.locator('#chartFull [data-act="channel"]').click();
    await first.locator('#chartFull [data-act="channel-add"][data-kind="hline"]').click();
    await first.locator('#chartFull [data-act="draw-done"]').click();
    await first.waitForFunction(()=>localStorage.getItem('sp-draw-dirty__zabs')==null);
    await first.locator('#chartFull [data-act="chart-full-close"]').click();
    await sync(second);
    const drawings=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('sp-channels__zabs')));
    assert.deepEqual(await drawings(second),await drawings(first),'Done syncs drawings to another device');
    const saved=await drawings(first);
    offline=true; await sync(first,true);
    assert.deepEqual(await drawings(first),saved,'Offline sync keeps drawings');
    offline=false; await sync(first);
    // Notes merge note by note (2026-10-17). Device two saves a note; device
    // one, which never pulled it, then saves something else. The old client
    // sent its whole, older notes map with a newer stamp and the Worker
    // replaced the note with nothing, on every device.
    const notes=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('sp-notes__zabs')||'{}'));
    const serverNotes=()=>JSON.parse(disk.get('zabs')||'{}').notes||{};
    async function writeNote(page,text) {
      await page.evaluate(()=>window.SP.openModal('TEST'));
      await page.locator('.mh-tab[data-panel="notes"]').click();
      await page.locator('#noteInput').fill(text);
      await page.waitForFunction(t=>(JSON.parse(localStorage.getItem('sp-notes__zabs')||'{}').TEST||'')===t,text);
      await page.locator('#modalClose').click();
    }
    await writeNote(second,'Watch the breakout');
    await second.waitForFunction(()=>localStorage.getItem('sp-draw-dirty__zabs')==null);
    assert.equal(serverNotes().TEST,'Watch the breakout');
    const savedAt=()=>JSON.parse(disk.get('zabs')||'{}').lastModified||0, before=savedAt();
    await grid(first,'D','Q');
    for (let i=0;i<50&&savedAt()===before;i++) await new Promise(r=>setTimeout(r,100));
    assert.notEqual(savedAt(),before,'The grid change was saved');
    assert.equal(serverNotes().TEST,'Watch the breakout','A save from a device that never pulled the note keeps it');
    await sync(first);
    assert.equal((await notes(first)).TEST,'Watch the breakout','The note reaches the other device');
    // Edited offline: kept locally, resent once the network is back.
    offline=true;
    await writeNote(first,'Offline edit');
    offline=false;
    await first.evaluate(()=>window.dispatchEvent(new Event('online')));
    await first.waitForFunction(()=>localStorage.getItem('sp-draw-dirty__zabs')==null);
    assert.equal(serverNotes().TEST,'Offline edit','An offline note edit is sent on reconnect');
    await sync(second);
    assert.equal((await notes(second)).TEST,'Offline edit');
    // Overlay MAs sync across devices (2026-11-16): switched on on one device,
    // on on the other after a sync; switched off there, off here.
    const serverOverlay=()=>JSON.parse(disk.get('zabs')||'{}').overlayPrefs;
    async function overlayM(page,tap,tf='D') {
      await ensureChart(page);
      await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
      await page.locator('#chartFull .reel-chart svg').first().waitFor();
      await page.locator('#chartFull [data-act="tf-menu"]').first().click();
      const sw=page.locator('.reel-tf-menu [data-act="ov-htf"][data-tf="M"]');
      if(tap) await sw.click();
      const on=await sw.getAttribute('aria-checked');
      await page.locator('#chartFull [data-act="tf-menu"]').first().click();
      return on;
    }
    assert.equal(await overlayM(first,true),'true');
    for (let i=0;i<50&&!(serverOverlay()?.htf?.D?.on?.M);i++) await new Promise(r=>setTimeout(r,100));
    assert.equal(serverOverlay()?.htf?.D?.on?.M,true,'Switching an overlay on over Daily saves the Daily row to the server');
    await sync(second);
    assert.equal(await overlayM(second,false),'true','The overlay switched on on one device is on on the other');
    assert.equal(await overlayM(second,false,'3H'),'false','A Daily switch from the other device leaves 2H alone');
    assert.equal(await overlayM(second,true),'false');
    for (let i=0;i<50&&serverOverlay()?.htf?.D?.on?.M;i++) await new Promise(r=>setTimeout(r,100));
    await sync(first);
    assert.equal(await overlayM(first,false),'false','Switched off on the other device, off here too');
    // Both shades sync too (user, 2026-12-29), each timeframe on its own.
    const serverShade=(kind,tf)=>serverOverlay()?.[kind]?.[tf];
    async function gridMenu(page,tf,act,part,tap,extra='') {
      await ensureChart(page);
      await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
      await page.locator('#chartFull .reel-chart svg').first().waitFor();
      await page.locator('#chartFull [data-act="grid-menu"]').first().click();
      const b=page.locator(`.reel-grid-menu [data-act="${act}"][data-part="${part}"]${extra}`).first();
      await b.waitFor();
      if(tap) await b.click();
      const v=await page.evaluate(([k,tf])=>{const o=JSON.parse(localStorage.getItem('sp-overlay__zabs')||'{}');return (o[k]||{})[tf]||{}},[act==='rib-set'?'rib':'shade',tf]);
      await page.keyboard.press('Escape');
      if(await page.locator('.reel-grid-menu').count()) await page.locator('#chartFull [data-act="grid-menu"]').first().click();
      return v;
    }
    const reach=async(want,what)=>{for(let i=0;i<50&&!want();i++)await new Promise(r=>setTimeout(r,100));assert.ok(want(),what);};
    for(const [kind,act] of [['shade','grid-set'],['rib','rib-set']]) {
      assert.equal((await gridMenu(first,'D',act,'on',true)).on,true);
      await reach(()=>serverShade(kind,'D')?.v.on===true,kind+' on is saved');
      assert.equal((await gridMenu(first,'D',act,'band',true,'[data-v="100"]')).lvl,100);
      await reach(()=>serverShade(kind,'D')?.v.lvl===100,kind+' strength is saved');
      await sync(second);
      const there=await gridMenu(second,'D',act,'on',false);
      assert.equal(there.on&&there.lvl,100,kind+' on and its strength reach the other device');
      assert.notEqual((await gridMenu(second,'3H',act,'on',false)).on,true,kind+' on Daily leaves 3H alone');
      assert.equal((await gridMenu(second,'D',act,'on',true)).on,false);
      await reach(()=>serverShade(kind,'D')?.v.on===false,kind+' off is saved');
      await sync(first);
      assert.equal((await gridMenu(first,'D',act,'on',false)).on,false,kind+' switched off there, off here');
    }
    // Switched on before they synced (no stamp): on wins, wherever it was.
    await second.evaluate(()=>{const o=JSON.parse(localStorage.getItem('sp-overlay__zabs'));o.shade['15m']={on:true,lvl:35,color:'#22c55e',flip:false,flipBy:{crypto:true}};localStorage.setItem('sp-overlay__zabs',JSON.stringify(o));});
    await second.reload(); await second.waitForFunction(()=>window.SP); await sync(second); await reach(()=>serverShade('shade','15m')?.v.on===true,'an older shade is sent');
    await sync(first);
    const old=await gridMenu(first,'15m','grid-set','on',false);
    assert.deepEqual([old.on,old.lvl,old.color,old.flipBy],[true,35,'#22c55e',{crypto:true}],'a shade from before the sync reaches the other device');
    assert.deepEqual(errors,[]);
    console.log('PASS: two-device grid isolation and merging, Done drawing sync, offline status and recovery, note-by-note sync and offline note resend, overlay MA sync per timeframe, both shades');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
