const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const files=require('../scripts/pages-files.json');
const pages=files.filter(f=>f.endsWith('.html'));
const root=path.join(__dirname,'..');
const origin='http://127.0.0.1:8181/project/';
async function run(){
 const browser=await chromium.launch({channel:'msedge'});
 try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(10000);
 const errors=[],overflow=[];
 page.on('pageerror',e=>errors.push([page.url(),e.message]));
 await page.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.href.startsWith(origin)){
     const file=decodeURIComponent(url.pathname.slice('/project/'.length))||'index.html';
     if(files.includes(file))return r.fulfill({path:path.join(root,file)});
     if(file==='build-info.json')return r.fulfill({json:{build:'test',commit:'abcdef12345',builtAt:new Date().toISOString()}});
     return r.fulfill({status:404,body:''});
   }
   if(url.hostname==='script.google.com')return r.fulfill({json:{status:'success',_records:[],records:[],data:[]},headers:{'access-control-allow-origin':'*'}});
   if(r.request().method()==='GET' && /^(cdn\.tailwindcss\.com|fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com|esm\.sh|cdn\.plot\.ly)$/.test(url.hostname))return r.continue();
   return r.abort();
 });
 for(const bad of ['https://example.invalid/x.html','//example.invalid/a.html','javascript:alert(1)','../index.html','%zz','missing.html','file:///C:/x.html']){
   await page.goto(origin+'?view='+encodeURIComponent(bad));
   await page.waitForFunction(()=>document.querySelector('#sidebarToggle').hasAttribute('aria-expanded'));
   assert.equal(new URL(page.url()).searchParams.has('view'),false,bad);
   assert.ok(page.url().startsWith(origin));
 }
 const spec='YakitoriSpecSummary.html',layout='ProposedLayout.html';
 await page.goto(origin+'?view='+encodeURIComponent(spec+'?v=old'));
 const frame=()=>page.frames()[1];
 const check=async file=>{
   await page.waitForFunction(f=>decodeURIComponent(document.querySelector('iframe')?.contentWindow.location.pathname).endsWith(f),file);
   assert.equal(new URL(page.url()).searchParams.get('view').split('?')[0],file);
 };
 await check(spec);
 assert.equal((await page.locator('#appPageFrame').boundingBox()).width,390);
 assert.equal(await page.locator('#appSidebar [aria-current=page]').count(),1);
 await page.click('#sidebarToggle');
 await page.fill('#menuSearch','Layout');
 await page.locator('#menuResults a[href*="ProposedLayout"]').click();
 await check(layout);
 await page.goBack();await check(spec);
 await page.goForward();await check(layout);
 await page.goBack();await check(spec);
 await page.click('#toolsToggle');
 await page.locator('#apexOptions button').first().waitFor();
 const download=page.waitForEvent('download');
 await page.locator('#apexOptions button').first().click();
 assert.ok(fs.statSync(await (await download).path()).size>20);
 await page.click('#homeCrumb');
 await page.fill('#dateFrom','2026-01-01');
 await page.click('#resetFilters');
 assert.equal(await page.inputValue('#dateFrom'),'');
 await page.goto(origin+'?view=DataRecordingApproval.html');
 await page.waitForFunction(()=>new URL(location.href).searchParams.get('view')?.startsWith('DataRecordingHub.html'));
 assert.equal(await frame().evaluate(()=>{
   sessionStorage.setItem('yakitori-recording-return-url','https://example.invalid/');
   return YakitoriAuth.consumeReturnUrl();
 }), '');
 // Simulate an active session only in this isolated browser with all API traffic mocked.
 await page.evaluate(()=>localStorage.setItem('yakitori-recording-session-v1',JSON.stringify({token:'fixture',expiresAt:Date.now()+3600000})));
 console.log('PASS routing, navigation, search, CSV and reset');
 for(const file of pages){
   await page.goto(origin+(file==='index.html'?'':'?view='+encodeURIComponent(file)));
   if(file!=='index.html')await check(file);
   const target=file==='index.html'?page:frame();
   await target.waitForSelector('body',{state:'attached'});
   await target.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--apex-bg').trim()==='#151521');
   if(file.startsWith('BL23g Dashboard/'))await target.locator('.apex-warning').waitFor();
   if(file==='ProductionSummaryTop5Focus.html'){
     await target.evaluate(()=>{setCapabilityFilter('manual');resetSummaryFilters()});
     assert.equal(await target.evaluate(()=>filterState.capability),'all');
   }
   if(file==='YakitoriSpeedCost.html'){
     await target.selectOption('#shift','B');
     await target.click('#resetCostFilters');
     assert.equal(await target.inputValue('#shift'),'');
   }
   for(const width of [360,390,768,1440]){
     await page.setViewportSize({width,height:900});
     await page.waitForTimeout(300);
     const info=await target.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,getComputedStyle(document.body).fontFamily,
       [...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2 && !e.closest('table,svg')).slice(0,4).map(e=>e.tagName+'.'+e.className?.toString().slice(0,45))]);
     if(info[1]>info[0]+1)overflow.push([file,width,...info]);
     if(process.env.APEX_SHOTS && [390,1440].includes(width))await page.screenshot({path:path.join(process.env.APEX_SHOTS,pages.indexOf(file)+'-'+width+'.png')});
   }
   console.log('Checked',file);
 }
 console.log(JSON.stringify({overflow,errors},null,1));
 assert.deepEqual(await page.evaluate(()=>Array.from(publicPages)),pages);
 assert.deepEqual(overflow,[]);
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
