import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const state=await mkdtemp(join(tmpdir(),'aether-backend-qa-'));
const port=18769, base='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['server.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),NODE_ENV:'production',AETHER_ACCESS_TOKEN:'synthetic-qa-only',AETHER_ENABLE_PYTHON_SANDBOX:'1',AETHER_ENABLE_SCHEDULER:'1',AETHER_SCHEDULER_FILE:join(state,'jobs.json'),AETHER_LOCAL_LLAMA:'0',NVIDIA_API_KEY:'',GROQ_API_KEY:'',OPENAI_API_KEY:'',GEMINI_API_KEY:'',ANTHROPIC_API_KEY:'',CUSTOM_LLM_API_KEY:''},stdio:'ignore'});
try {
  let ready=false;
  for(let i=0;i<40;i++){try{await fetch(base+'/api/health');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.ok(ready);
  const auth={Authorization:'Bearer synthetic-qa-only','Content-Type':'application/json',Origin:'https://appassets.androidplatform.net'};
  assert.equal((await fetch(base+'/api/health')).status,401);
  const health=await fetch(base+'/api/health',{headers:auth});
  assert.equal(health.status,200); assert.equal(health.headers.get('access-control-allow-origin'),'https://appassets.androidplatform.net');
  const data=await health.json(); assert.equal(data.python.enabled,true); assert.equal(data.providers.nvidia,false);
  assert.equal((await fetch(base+'/api/python/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'print(42)'})})).status,401);
  const python=await fetch(base+'/api/python/run',{method:'POST',headers:auth,body:JSON.stringify({code:'print(42)'})});
  assert.equal(python.status,200); const py=await python.json(); assert.equal(py.exitCode,0,py.stderr); assert.equal(py.stdout.trim(),'42');
  assert.equal((await fetch(base+'/api/models/nvidia',{headers:auth})).status,503);
  const options=await fetch(base+'/api/health',{method:'OPTIONS',headers:{Origin:auth.Origin,'Access-Control-Request-Method':'GET'}});
  assert.equal(options.status,204);
  assert.equal((await fetch(base+'/api/scheduler')).status,401);
  assert.equal((await fetch(base+'/api/scheduler',{method:'POST',headers:auth,body:JSON.stringify({kind:'shell',text:'test',repeat:'once',nextRun:Date.now()})})).status,400);
  const job=await fetch(base+'/api/scheduler',{method:'POST',headers:auth,body:JSON.stringify({kind:'reminder',text:'synthetic reminder',repeat:'once',nextRun:Date.now()+100})});
  assert.equal(job.status,201);
  const created=(await job.json()).job;
  await new Promise(r=>setTimeout(r,250));
  const listing=await (await fetch(base+'/api/scheduler',{headers:auth})).json();
  assert.equal(listing.jobs.find(j=>j.id===created.id).result,'synthetic reminder');
  assert.equal((await fetch(base+'/api/scheduler/remove',{method:'POST',headers:auth,body:JSON.stringify({id:created.id})})).status,200);
  console.log('PASS: authenticated scheduler API and actual timed reminder, invalid job rejection and removal');
  console.log('PASS: authenticated API, native CORS, no-key discovery, isolated Python execution, missing-token rejection');
} finally {child.kill('SIGTERM');await new Promise(r=>setTimeout(r,100));await rm(state,{recursive:true,force:true});}
