import assert from 'node:assert/strict';
import worker from '../worker.ts';
import {getProviderAdapter} from '../src/services/providers/serverAdapters.ts';
import {runNvidiaTool} from '../src/services/providers/nvidiaTools.ts';
const savedFetch=globalThis.fetch, requests=[];
const sse=(...d)=>new Response(d.map(x=>'data: '+JSON.stringify({choices:[{delta:x}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
globalThis.fetch=async(url,opts)=>{
 const path=String(url);if(path.includes('geocoding-api.open-meteo.com'))return Response.json({results:[{name:'Durban',country:'South Africa',latitude:-29.85,longitude:31.02}]});
 if(path.includes('api.open-meteo.com'))return Response.json({current:{temperature_2m:23,surface_pressure:1007,weather_code:61},current_units:{surface_pressure:'hPa'}});
 assert.equal(path,'https://integrate.api.nvidia.com/v1/chat/completions');const body=JSON.parse(opts.body);requests.push(body);
 if(requests.length===1)return sse({tool_calls:[{index:0,id:'qa-1',function:{name:'get_weather',arguments:'{"city":"Dur'}}]},{tool_calls:[{index:0,function:{arguments:'ban"}'}}]});
 return sse({reasoning_content:'QA trace'},{content:'Weather QA'});
};
try{
 const events=[];for await(const e of getProviderAdapter('nvidia').stream({provider:'nvidia',model:'nvidia/nemotron-3.5-lightning-30b-a3b',message:'Weather in Durban',reasoningEffort:'Med'},new AbortController().signal,{NVIDIA_API_KEY:'test-only-key'}))events.push(e);
 assert.equal(requests[0].reasoning_budget,2048);assert.equal(requests[0].tools.length,2);assert.equal(requests[1].messages.at(-1).role,'tool');assert.match(requests[1].messages.at(-1).content,/1007/);assert.ok(events.some(e=>e.type==='tool_call'&&e.name==='get_weather'));assert.ok(events.some(e=>e.type==='text'&&e.text==='Weather QA'));assert.equal(events.at(-1).type,'done');
 assert.match(await runNvidiaTool('unknown',{},new AbortController().signal),/not available/);
 const response=await worker.fetch(new Request('https://example.test/api/health',{headers:{Authorization:'Bearer test-only'}}),{ASSETS:{fetch:async()=>new Response('shell')},AETHER_ACCESS_TOKEN:'test-only',NVIDIA_API_KEY:'test-only-key'});assert.equal((await response.json()).providers.nvidia,true);
 console.log('PASS NVIDIA streaming, reasoning budget, fragmented function call, real tool dispatch with mocked weather, returned tool result and health; no inference');
}finally{globalThis.fetch=savedFetch;}
