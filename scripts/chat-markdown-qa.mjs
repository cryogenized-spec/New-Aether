import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try {
  const page=await browser.newPage({viewport:{width:393,height:873},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => {
    const fetchOriginal=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      const url=new URL(typeof input==='string'?input:input.url,location.href);
      if(url.pathname==='/api/health')return Promise.resolve(new Response(JSON.stringify({providers:{nvidia:true,groq:true,custom:true},mcpRelay:false}),{headers:{'Content-Type':'application/json'}}));
      if(url.pathname==='/api/chat/stream') {
        const enc=new TextEncoder();
        const emit=(c,e)=>c.enqueue(enc.encode('data: '+JSON.stringify(e)+'\n\n'));
        return Promise.resolve(new Response(new ReadableStream({start(c){
          emit(c,{type:'text',text:'## QA heading\n\n**Streaming bold**'});
          window.finishMockStream=()=>{
            emit(c,{type:'text',text:'\n\n1. First\n2. Second\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n\x60\x60\x60js\nconst x = 1;\n\x60\x60\x60\n\n<script>alert(1)</script>\n\n![external](https://example.invalid/pixel.png)\n\n[unsafe](javascript:alert(1))'});
            emit(c,{type:'done',latencyMs:42});c.close();
          };
        }}),{headers:{'Content-Type':'text/event-stream'}}));
      }
      if(url.pathname.startsWith('/api/'))return Promise.resolve(new Response('{}',{status:503,headers:{'Content-Type':'application/json'}}));
      return fetchOriginal(input,init);
    };
  });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:39872');
  const draft=page.getByPlaceholder('Message Aether or /py ...');
  await draft.fill('**User Markdown**');
  assert.equal(await page.locator('.aether-markdown strong').filter({hasText:'User Markdown'}).count(),0);
  await page.getByRole('button',{name:'Send message',exact:true}).click();
  await page.locator('.aether-plain-message').filter({hasText:'**Streaming bold**'}).waitFor();
  assert.equal(await page.locator('.aether-markdown h2').filter({hasText:'QA heading'}).count(),0);
  await page.locator('.aether-markdown strong').filter({hasText:'User Markdown'}).waitFor();
  await page.evaluate(()=>window.finishMockStream());
  const answer=page.locator('.aether-markdown').filter({hasText:'QA heading'});
  await answer.locator('h2').waitFor();
  assert.equal(await answer.locator('strong').innerText(),'Streaming bold');
  assert.equal(await answer.locator('ol li').count(),2);
  assert.equal(await answer.locator('table td').count(),2);
  assert.equal(await answer.locator('pre code').innerText(),'const x = 1;\n');
  assert.equal(await answer.locator('script,img,a[href^="javascript:"]').count(),0);
  assert.equal(await page.locator('.aether-plain-message').count(),0);
  console.log('PASS plain draft, plain streaming, completed Markdown (headings, bold, list, table, code); HTML/unsafe URLs/remote images suppressed');
  await page.getByRole('button',{name:'Open right settings drawer'}).click();
  await page.getByRole('tab',{name:'Accessibility'}).click();
  const range=page.getByRole('slider',{name:/Chat & composer text size/});
  await range.fill('12');
  assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--aether-chat-size')),'12px');
  assert.equal(await answer.evaluate(e=>getComputedStyle(e).fontSize),'12px');
  await page.reload();
  await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--aether-chat-size')==='12px');
  console.log('PASS Accessibility text size applies to chat and persists after reload');
} finally { await browser.close(); }
