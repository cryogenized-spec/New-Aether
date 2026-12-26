import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const port=18769, base='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['server.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),NODE_ENV:'production',AETHER_ACCESS_TOKEN:'synthetic-qa-only',AETHER_ENABLE_PYTHON_SANDBOX:'1',NVIDIA_API_KEY:'',GROQ_API_KEY:'',OPENAI_API_KEY:'',GEMINI_API_KEY:'',ANTHROPIC_API_KEY:'',CUSTOM_LLM_API_KEY:''},stdio:'ignore'});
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
  console.log('PASS: authenticated API, native CORS, no-key discovery, isolated Python execution, missing-token rejection');
} finally {child.kill('SIGTERM');}
