import assert from 'node:assert/strict';
import worker from '../worker.ts';
import { executeAssistantDeviceTool } from '../src/services/device/assistantTools.ts';
import { parseQuickTimerCommand, startAndroidTimer } from '../src/services/device/androidNativeBridge.ts';
import { runCompactAgent } from '../src/services/device/compactAgent.ts';
const signal = new AbortController().signal;
const originalFetch = globalThis.fetch;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalWindow = globalThis.window;
const originalLocation = globalThis.location;
const sse = (...deltas) => new Response(deltas.map(delta => 'data: '+JSON.stringify({choices:[{delta}]})+'\n\n').join('')+'data: [DONE]\n\n');
let starts = [], requests = [];
globalThis.window = { AetherNative: { startTimer: (seconds,label) => { starts.push({seconds,label}); return true; } }, localStorage: { getItem: () => null } };
globalThis.location = {hostname:'example.test'};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,geolocation:{getCurrentPosition:(_ok,fail)=>fail(new Error('Location permission denied.'))}}});
try {
  assert.equal(parseQuickTimerCommand('Set a 15-minute timer for me').seconds,900);
  assert.equal(parseQuickTimerCommand('Start a 15 minute timer on your phone').seconds,900);
  assert.equal(parseQuickTimerCommand("Don't start a 15 minute timer"),null);
  assert.equal(startAndroidTimer(NaN).ok,false);
  assert.equal(starts.length,0);
  assert.equal(JSON.parse(await executeAssistantDeviceTool('android_start_timer',{seconds:900.5},window.AetherNative,undefined,signal)).ok,false);
  assert.match(await executeAssistantDeviceTool('android_get_local_weather',{},window.AetherNative,undefined,signal),/permission denied/);
  let opened;
  assert.equal(JSON.parse(await executeAssistantDeviceTool('android_open_field_tool',{tool:'bubble_level'},undefined,t=>{opened=t;},signal)).ok,true);
  assert.equal(opened,'bubble_level');
  const env={ASSETS:{fetch:async()=>new Response('shell')},AETHER_ACCESS_TOKEN:'test',NVIDIA_API_KEY:'test-key'};
  globalThis.fetch = async (url,options) => {
    if (String(url)==='/api/chat') {
      return worker.fetch(new Request('https://example.test/api/chat',{...options,headers:{'Content-Type':'application/json',Authorization:'Bearer test'}}),env);
    }
    assert.equal(String(url),'https://integrate.api.nvidia.com/v1/chat/completions');
    const body=JSON.parse(options.body); requests.push(body);
    if(requests.length===1) return sse({tool_calls:[{index:0,id:'timer-1',function:{name:'android_start_timer',arguments:'{"seconds":900,"label":"Break"}'}}]});
    assert.equal(body.messages.at(-1).role,'tool');
    assert.match(body.messages.at(-1).content,/Sent Android timer request/);
    assert.ok(!body.tools.some(t=>t.function.name==='android_start_timer'));
    return sse({content:'The 15-minute timer request was sent to Clock.'});
  };
  const request={provider:'nvidia',model:'nvidia/nemotron-3.5-super-vl-120b-a12b',message:'Set a 15-minute timer'};
  assert.match(await runCompactAgent(request,undefined,signal),/15-minute/);
  assert.equal(starts.length,1); assert.equal(starts[0].seconds,900);
  assert.equal(requests.length,2);
  // A lost follow-up response must preserve the executed result and never retry.
  let calls=0;
  globalThis.fetch=async()=>++calls===1 ? Response.json({toolCalls:[{id:'clock-2',name:'android_start_timer',args:{seconds:900}}]}) : Promise.reject(new Error('offline'));
  assert.match(await runCompactAgent(request,undefined,signal),/No actions were retried/);
  assert.equal(starts.length,2); assert.equal(calls,2);
  console.log('PASS assistant tool round trip through Worker and NVIDIA adapter, exact 900-second dispatch, tool-result continuation, no duplicate on lost response, invalid duration, permission failure, and bubble-level launch. All inference and device calls mocked.');
} finally {
  globalThis.fetch=originalFetch; globalThis.window=originalWindow; globalThis.location=originalLocation;
  if(originalNavigator) Object.defineProperty(globalThis,'navigator',originalNavigator); else delete globalThis.navigator;
}
