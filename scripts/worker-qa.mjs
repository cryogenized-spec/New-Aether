import assert from 'node:assert/strict';
import worker from '../worker.ts';
const base='https://example.test', env={ASSETS:{fetch:async()=>new Response('shell')},AETHER_ACCESS_TOKEN:'test-only'};
const req=(path,method='GET',body,authorized=false)=>new Request(base+path,{method,headers:{...(authorized?{Authorization:'Bearer test-only'}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
for(const p of ['/api/health','/api/chat/stream','/api/chat','/api/stt','/api/ping','/api/mcp/relay-session']){const r=await worker.fetch(req(p,p==='/api/health'?'GET':'POST'),env);assert.equal(r.status,401);}
assert.equal((await worker.fetch(req('/api/health','GET',null,true),env)).status,200);
assert.equal((await worker.fetch(req('/api/chat/stream','POST',{message:'mock only',provider:'groq',model:'openai/gpt-oss-120b'},true),env)).status,503);
assert.equal((await worker.fetch(req('/api/chat/stream','POST',{},true),env)).status,400);
assert.equal((await worker.fetch(req('/api/health','GET',null,true),{...env,AETHER_ACCESS_TOKEN:undefined})).status,401);
assert.equal(await (await worker.fetch(req('/'),env)).text(),'shell');
console.log('PASS 11 Worker security/validation assertions; no inference');
