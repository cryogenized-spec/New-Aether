import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const context = await browser.newContext({viewport:{width:393,height:873},isMobile:true,hasTouch:true,deviceScaleFactor:2});
const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[]; page.on('pageerror',e=>errors.push(e.message));
const origin=process.env.QA_URL || 'http://127.0.0.1:39871';
let payload;
await page.route('**/api/**',async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path==='/api/health')return route.fulfill({json:{providers:{google:true,openai:true},mcpRelay:false}});
 if(path==='/api/chat/stream'){payload=route.request().postDataJSON();return route.fulfill({contentType:'text/event-stream',body:'data: {"type":"text","text":"QA mock response"}\n\ndata: {"type":"done","model":"qa","provider":"openai","latencyMs":10}\n\n'});}
 return route.fulfill({status:503,json:{error:'QA credentials not configured'}});
});
const checks=[];
async function check(name,fn){try{await fn();checks.push(name);console.log('PASS',name);}catch(e){console.log('FAIL',name,e.message.slice(0,300));process.exitCode=1;}}
await page.goto(origin);await page.waitForTimeout(950);
await check('Mobile app renders',async()=>{assert.equal(await page.title(),'Aether Deck');assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);});
await check('System status long press, live metrics and collapse',async()=>{
 const button=page.getByRole('button',{name:'System status',exact:true});
 await button.waitFor();assert.equal(await button.getAttribute('aria-expanded'),'false');
 const box=await button.boundingBox();const cdp=await context.newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
 await page.waitForTimeout(650);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.getByRole('region',{name:'System status details'}).waitFor();
 assert.equal(await button.getAttribute('aria-expanded'),'true');
 await page.getByText(/2 provider credential\(s\) configured/).waitFor();
 await page.getByText('Browser frame rate',{exact:true}).waitFor();
 await page.getByText('RAM estimate',{exact:true}).waitFor();
 assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);
 await button.click();assert.equal(await button.getAttribute('aria-expanded'),'false');
 await cdp.detach();
});
await check('Weather is explicit, rounded and correctly labelled',async()=>{
 const button=page.getByRole('button',{name:'System status',exact:true});await button.click();
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:-26.1234,longitude:28.5678});
 let weatherUrl;
 await page.route('https://api.open-meteo.com/**',async r=>{weatherUrl=new URL(r.request().url());await r.fulfill({json:{current:{temperature_2m:23,surface_pressure:855,relative_humidity_2m:51,wind_speed_10m:8,weather_code:61,is_day:1}}});});
 await page.getByRole('button',{name:'Use approximate location'}).click();
 await page.getByText('855 hPa',{exact:true}).waitFor();await page.getByText('Rain',{exact:true}).waitFor();
 assert.equal(weatherUrl.searchParams.get('latitude'),'-26.1');assert.equal(weatherUrl.searchParams.get('longitude'),'28.6');
 await button.click();assert.equal(await button.getAttribute('aria-expanded'),'false');
});
await check('Inference controls',async()=>{await page.getByRole('button',{name:/Kernel Ops/}).click();await page.getByRole('tab',{name:/OpenAI/i}).click();await page.getByRole('radio',{name:'High'}).click();await page.getByRole('button',{name:'Close Quick Inference',exact:true}).click();});
await check('Streaming request and response',async()=>{await page.locator('textarea:visible').first().fill('QA only, do not infer');await page.getByRole('button',{name:'Send message',exact:true}).click();await page.getByText('QA mock response',{exact:true}).waitFor({timeout:4000});assert.equal(payload.reasoningEffort,'High');assert.equal(payload.provider,'openai');});
await check('Settings drawer and all 8 tabs',async()=>{await page.getByRole('button',{name:'Open right settings drawer'}).click();for(const label of ['Lockbox','MCP','Tools','Memory','Sensors','Python','Theme','Library']){await page.getByRole('tab',{name:label,exact:true}).click();await page.waitForTimeout(100);assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);}});
await check('Theme range controls',async()=>{await page.getByRole('tab',{name:'Theme',exact:true}).click();const ranges=page.locator('input[type=range]:visible');assert.ok(await ranges.count()>0);const range=ranges.first();const before=await range.inputValue();await range.focus();await range.press('ArrowRight');if(await range.inputValue()===before)await range.press('ArrowLeft');assert.notEqual(await range.inputValue(),before);});
await check('Python does not simulate success',async()=>{await page.getByRole('tab',{name:'Python',exact:true}).click();await page.getByRole('button',{name:'Run',exact:true}).click();await page.getByText(/No Python runtime is installed/).waitFor();});

await check('Quick invoke context empty and editable',async()=>{
 await page.getByRole('button',{name:'Close right settings drawer',exact:true}).click();
 await page.getByRole('button',{name:'Open Quick-Invoke Overlay',exact:true}).click();
 const input=page.getByRole('textbox',{name:'Paste screen context'}); await input.waitFor(); assert.equal(await input.inputValue(),'');
 await input.fill('Synthetic QA screen text'); await page.getByText('Pasted screen text',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Close overlay',exact:true}).click();
});
await check('History drawer and search',async()=>{
 await page.getByRole('button',{name:'Open left history drawer',exact:true}).click();
 await page.getByPlaceholder('Search chat history...').fill('unmatched QA term');
 await page.getByRole('button',{name:'Close history drawer',exact:true}).click();
});
await check('Field tools open',async()=>{
 await page.getByRole('button',{name:'Field tools',exact:true}).click();
 for(const label of ['Bubble Level','OCR Reader','QR Scan']){
   await page.getByRole('button',{name:label,exact:true}).click();
   const dialog=page.getByRole('dialog'); await dialog.waitFor();
   const close=dialog.getByRole('button',{name:/close/i}).last();
   await close.click();
 }
});
async function workspace(label){
 await page.getByRole('button',{name:'Open left history drawer',exact:true}).click();
 await page.getByRole('navigation',{name:'Workspace shortcuts'}).getByRole('button',{name:label,exact:true}).click();
}
async function back(){await page.getByRole('button',{name:'Back to workspace'}).click();}
await check('Notifications panel closes via X and outside',async()=>{
 const b=page.getByRole('button',{name:'Notifications',exact:true});
 await b.click();await page.getByRole('region',{name:'Notification panel'}).waitFor();
 await page.getByRole('button',{name:'Close notifications'}).click();assert.equal(await b.getAttribute('aria-expanded'),'false');
 await b.click();await page.getByRole('button',{name:'System status',exact:true}).click();assert.equal(await b.getAttribute('aria-expanded'),'false');await page.getByRole('button',{name:'System status',exact:true}).click();
});
await check('NVIDIA provider and reasoning settings',async()=>{
 await page.getByRole('button',{name:/Kernel Ops/}).click();await page.getByRole('tab',{name:'NVIDIA',exact:true}).click();
 await page.getByRole('radio',{name:'Med',exact:true}).click();await page.getByRole('button',{name:'Close Quick Inference',exact:true}).click();
 await page.locator('textarea:visible').first().fill('QA only NVIDIA');await page.getByRole('button',{name:'Send message',exact:true}).click();
 await page.waitForFunction(()=>document.body.innerText.includes('QA only NVIDIA'));await page.waitForTimeout(300);
 assert.equal(payload.provider,'nvidia');assert.equal(payload.model,'nvidia/nemotron-3.5-lightning-30b-a3b');assert.equal(payload.reasoningEffort,'Med');
});
await check('Workspace rail stays pinned across pages',async()=>{
 await workspace('Artifacts');const rail=page.getByRole('navigation',{name:'Workspace shortcuts'});
 for(const [label,heading] of [['Saved','Saved'],['Memory','Memory'],['Project','New Project'],['Artifacts','Artifacts']]){
  await rail.getByRole('button',{name:label,exact:true}).click();await page.getByRole('heading',{name:heading,exact:true}).waitFor();assert.equal(await rail.getByRole('button').count(),4);
  const box=await rail.boundingBox();assert.ok(box.y+box.height<=873&&box.y>780);
 }await back();
});
await check('Workspace project creation and scoped inference',async()=>{
 await workspace('Project');
 await page.getByRole('textbox',{name:'New project name'}).fill('QA Workspace');
 await page.getByRole('textbox',{name:'New project system instructions'}).fill('QA scoped system instructions');
 await page.getByLabel('Project provider').selectOption('openai');
 await page.getByLabel('Project reasoning effort').selectOption('Low');
 await page.getByRole('button',{name:'Create Project',exact:true}).click();
 await page.getByRole('button',{name:/QA Workspace/}).waitFor();
 await page.locator('textarea:visible').first().fill('QA project request');await page.getByRole('button',{name:'Send message',exact:true}).click();await page.getByText('QA mock response',{exact:true}).waitFor();
 assert.equal(payload.provider,'openai');assert.equal(payload.reasoningEffort,'Low');assert.match(JSON.stringify(payload),/QA scoped system instructions/);
});
await check('Saved message, collection and text reuse',async()=>{
 await page.getByRole('button',{name:'Save message',exact:true}).last().click();await workspace('Saved');
 await page.getByText('QA mock response',{exact:true}).waitFor();await page.getByLabel('Saved collection',{exact:true}).fill('QA collection');
 await page.getByRole('button',{name:'Insert in chat',exact:true}).click();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(el=>el.value.includes('QA mock response')));assert.match(await page.locator('textarea:visible').first().inputValue(),/QA mock response/);await page.locator('textarea:visible').first().fill('');
});
await check('Artifacts original bytes, preview, and draft reuse',async()=>{
 await workspace('Artifacts');await page.getByLabel('Add local file').setInputFiles({name:'qa-original.txt',mimeType:'text/plain',buffer:Buffer.from('Artifact QA original file bytes')});
 await page.getByRole('button',{name:'qa-original.txt',exact:true}).click();await page.getByText('Artifact QA original file bytes',{exact:true}).waitFor();
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download',exact:true}).first().click()]);
 assert.equal(download.suggestedFilename(),'qa-original.txt');const stream=await download.createReadStream();const chunks=[];for await(const c of stream)chunks.push(c);assert.equal(Buffer.concat(chunks).toString(),'Artifact QA original file bytes');
 await page.getByRole('button',{name:'Insert text in chat',exact:true}).first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(el=>el.value.includes('Artifact QA original file bytes')));assert.match(await page.locator('textarea:visible').first().inputValue(),/Artifact QA original file bytes/);await page.locator('textarea:visible').first().fill('');
});
await check('Opt-in scoped memory reaches mocked request',async()=>{
 await workspace('Memory');await page.getByLabel('Enable relevant memory retrieval').check();
 await page.getByLabel('Memory scope').selectOption({label:'QA Workspace'});
 await page.getByLabel('Memory entry',{exact:true}).fill('Orchid project prefers green notes');await page.getByRole('button',{name:'Add memory',exact:true}).click();
 await back();await page.locator('textarea:visible').first().fill('Orchid project status');await page.getByRole('button',{name:'Send message',exact:true}).click();await page.getByText('QA mock response',{exact:true}).last().waitFor();
 assert.match(JSON.stringify(payload),/Orchid project prefers green notes/);
 await workspace('Memory');await page.getByText(/1 memory matches/).waitFor();await back();
});
await check('Workspace items survive reload',async()=>{
 await page.reload();await page.getByRole('button',{name:/QA Workspace/}).waitFor();await workspace('Saved');await page.getByLabel('Saved collection',{exact:true}).waitFor();assert.equal(await page.getByLabel('Saved collection',{exact:true}).inputValue(),'QA collection');await back();
 await workspace('Artifacts');await page.getByRole('button',{name:'qa-original.txt',exact:true}).waitFor();await back();
 await workspace('Memory');assert.equal(await page.getByLabel('Edit memory entry').inputValue(),'Orchid project prefers green notes');await back();
});
await check('Manifest and offline shell',async()=>{await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);const m=await page.evaluate(async()=>await (await fetch('/manifest.webmanifest')).json());assert.equal(m.display,'standalone');assert.equal(m.icons.length,2);await context.setOffline(true);await page.reload();await page.getByRole('button',{name:'Open right settings drawer'}).waitFor();await context.setOffline(false);});
await check('No uncaught browser exceptions',async()=>assert.deepEqual(errors,[]));
console.log('PASS COUNT',checks.length);await browser.close();
