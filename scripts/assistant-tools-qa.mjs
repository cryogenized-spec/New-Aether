import assert from 'node:assert/strict';
import worker from '../worker.ts';
import { executeAssistantDeviceTool } from '../src/services/device/assistantTools.ts';
import { parseQuickTimerCommand, parseQuickFieldToolCommand, requestedDeviceActions, startAndroidTimer } from '../src/services/device/androidNativeBridge.ts';
import { runCompactAgent } from '../src/services/device/compactAgent.ts';
const signal = new AbortController().signal;
const originalFetch = globalThis.fetch;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalWindow = globalThis.window;
const originalLocation = globalThis.location;
const sse = (...deltas) => new Response(deltas.map(delta => 'data: '+JSON.stringify({choices:[{delta}]})+'\n\n').join('')+'data: [DONE]\n\n');
let starts = [], requests = [], cancels = [];
let nativeResult = {ok:true,foregroundRequested:true,message:'Timer request sent; Clock timers screen requested.'};
let nativePending = false;
globalThis.window = { AetherNative: {
  queueTimer: (seconds,label) => { starts.push({seconds,label}); return 'job-'+starts.length; },
  pollClockRequest: () => nativePending ? '' : JSON.stringify(nativeResult),
  cancelClockRequest: id => cancels.push(id),
}, localStorage: { getItem: () => null } };
globalThis.location = {hostname:'example.test'};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true,geolocation:{getCurrentPosition:(_ok,fail)=>fail({code:1,message:'denied'})}}});
try {
  assert.equal(parseQuickTimerCommand('Set a 15-minute timer for me').seconds,900);
  assert.equal(parseQuickTimerCommand('Start a 15 minute timer on your phone').seconds,900);
  for (const prompt of [
    "Don't start a 15 minute timer", 'I had a 15-minute timer yesterday',
    'What is a bubble level?', 'I do not want a bubble level',
    'If I were to set a 15-minute timer, would that be enough?',
    'Show me how to set a 15-minute timer', 'Explain the QR scanner',
  ]) {
    assert.equal(parseQuickTimerCommand(prompt),null,prompt);
    assert.equal(parseQuickFieldToolCommand(prompt),null,prompt);
    assert.equal(requestedDeviceActions(prompt).size,0,prompt);
  }
  assert.equal(parseQuickFieldToolCommand('Could you open the bubble level?'),'bubble_level');
  assert.deepEqual([...requestedDeviceActions('Set an alarm for 6 am')],['android_set_alarm']);
  for (const amount of [NaN,0,-1,900.5,86401,2147483647]) assert.equal((await startAndroidTimer(amount)).ok,false);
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
    if(requests.length===1) {
      assert.ok(body.tools.some(t=>t.function.name==='android_start_timer'));
      assert.ok(!body.tools.some(t=>t.function.name==='android_set_alarm'));
      return sse({tool_calls:[{index:0,id:'timer-1',function:{name:'android_start_timer',arguments:'{"seconds":900,"label":"Break"}'}}]});
    }
    assert.equal(body.messages.at(-1).role,'tool');
    assert.match(body.messages.at(-1).content,/Timer request sent/);
    assert.ok(!body.tools.some(t=>t.function.name==='android_start_timer'));
    return sse({content:'The 15-minute timer request was sent to Clock.'});
  };
  const request={provider:'nvidia',model:'nvidia/nemotron-3.5-super-vl-120b-a12b',message:'Set a 15-minute timer'};
  assert.match(await runCompactAgent(request,undefined,signal),/15-minute/);
  assert.equal(starts.length,1); assert.equal(starts[0].seconds,900);
  assert.equal(requests.length,2);
  // Lost follow-up response preserves the executed result and never retries.
  let calls=0;
  globalThis.fetch=async()=>++calls===1 ? Response.json({toolCalls:[{id:'clock-2',name:'android_start_timer',args:{seconds:900}}]}) : Promise.reject(new Error('offline'));
  assert.match(await runCompactAgent(request,undefined,signal),/No actions were retried/);
  assert.equal(starts.length,2); assert.equal(calls,2);
  // A non-command and a model duration mismatch must not execute, even if the response contains an action.
  for (const prompt of ['What is a 15-minute timer?', 'Set a 15-minute timer']) {
    let count=0;
    globalThis.fetch=async(_url,opts)=>{
      const body=JSON.parse(opts.body);
      if (++count===1) return Response.json({toolCalls:[{id:'bad',name:'android_start_timer',args:{seconds:60}}]});
      assert.equal(JSON.parse(body.deviceToolResults[0].result).ok,false);
      return Response.json({text:'No action performed.'});
    };
    await runCompactAgent({...request,message:prompt},undefined,signal);
    assert.equal(starts.length,2);
  }
  // Distinct IDs do not allow an identical action twice.
  calls=0;
  globalThis.fetch=async()=>++calls===1?Response.json({toolCalls:[
    {id:'dup1',name:'android_start_timer',args:{seconds:900}},
    {id:'dup2',name:'android_start_timer',args:{seconds:900}},
  ]}):Response.json({text:'Timer request handled.'});
  await runCompactAgent(request,undefined,signal);
  assert.equal(starts.length,3);
  // A dismissed assistant cannot execute a late inference response even if fetch ignores abort.
  const dismissed = new AbortController();
  globalThis.fetch=async()=>{dismissed.abort();return Response.json({toolCalls:[{id:'late',name:'android_start_timer',args:{seconds:900}}]});};
  await assert.rejects(runCompactAgent(request,undefined,dismissed.signal),{name:'AbortError'});
  assert.equal(starts.length,3);
  // Cancel a queued native job while waiting; no automatic retry.
  const queued = new AbortController();
  nativePending=true;
  const pending = startAndroidTimer(900,'Queued',queued.signal);
  queued.abort();
  assert.match((await pending).message,/cancelled/);
  assert.deepEqual(cancels.slice(-1),['job-4']);
  nativePending=false;
  nativeResult={ok:true,foregroundRequested:false,message:'Timer request sent, but the timers screen could not be opened. Check Clock before retrying.'};
  const partial=await startAndroidTimer(86400,'Maximum');
  assert.equal(partial.ok,true);assert.equal(partial.foregroundRequested,false);
  assert.match(partial.message,/could not be opened/);
  assert.equal(starts.length,5);
  console.log('PASS compact NVIDIA tool round trip, strict intent parsing, exact duration/range, cancellation of late and queued calls, duplicate protection, permission errors and partial foreground failure. Network inference and device calls mocked.');
} finally {
  globalThis.fetch=originalFetch; globalThis.window=originalWindow; globalThis.location=originalLocation;
  if(originalNavigator) Object.defineProperty(globalThis,'navigator',originalNavigator); else delete globalThis.navigator;
}
