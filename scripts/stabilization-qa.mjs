import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { performance } from 'node:perf_hooks';
const bundle = await build({
  stdin: { contents: "export * from './src/services/memory/librarian'; export * from './src/services/memory/memoryVault'; export * from './src/services/agent/executionPipeline'; export * from './src/services/mcp/remoteRelay';", resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const m = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
let calls = 0;
globalThis.location = {hostname:'localhost'};
globalThis.fetch = async () => { calls++; throw new Error('Unexpected network access'); };
const prefs = {...m.DEFAULT_MEMORY_PREFS};
const note = (id, title, text, extra={}) => m.normalizeMemoryNote({id, title,text,projectId:'alpha',...extra});
const old = Array.from({length:8},(_,i)=>({id:String(i),role:'user',timestamp:'2026-12-26',content:i===0?'The invoice reconciliation supplier ledger was approved.':'Unrelated conversation filler '+i}));
const corpus = [
  note('target','Invoice reconciliation','Supplier ledger reconciliation for month end'),
  note('private','Invoice reconciliation','PRIVATE_OTHER_PROJECT',{projectId:'beta'}),
  note('disabled','Invoice reconciliation','DISABLED_NOTE',{enabled:false}),
  note('global','Invoice reconciliation','GLOBAL_NOTE',{projectId:null}),
  ...Array.from({length:196},(_,i)=>note('n'+i,'Routine scheduling '+i,'Routine scheduling of inventory checks and unrelated archive '+i))
];
const q = {entries:corpus,prefs:{...prefs,includeGlobal:false},projectId:'alpha',query:'invoice reconciliation supplier ledger',threadMessages:old};
let r=await m.searchMemoryVault(q);
assert.equal(r.matches[0].note.id,'target');
assert(!/PRIVATE_OTHER_PROJECT|DISABLED_NOTE|GLOBAL_NOTE/.test(r.contextBlock));
assert(r.contextBlock.length<=1800);
for (const options of [{prefs:{...prefs,enabled:false}},{projectEnabled:false}]) {
  const disabled=await m.searchMemoryVault({...q,...options});
  assert.equal(disabled.contextBlock,'');assert.equal(disabled.sessionSnippets.length,0);
}
for (const cap of [0,40,250,500,1800]) {
  r=await m.searchMemoryVault({...q,entries:[note('large','Invoice reconciliation supplier','invoice supplier reconciliation ' + '"\\'.repeat(1100))],maxChars:cap});
  assert(r.contextBlock.length<=cap,'oversized serialized context');
}
let samples=[];
for(let i=0;i<100;i++){const start=performance.now();r=await m.searchMemoryVault(q);samples.push(performance.now()-start);assert.equal(r.matches[0].note.id,'target');}
samples.sort((a,b)=>a-b);
assert.equal(calls,0);
console.log('PASS memory retrieval: 200 entries, 100 searches, top-1 correct; median ms',samples[50].toFixed(2),'p95 ms',samples[94].toFixed(2),'context chars',r.contextBlock.length);
const candidate={title:'Invoice reconciliation',body:'Supplier ledger reconciliation is performed weekly by finance.',category:'workflow',tags:['invoice'],projectId:'alpha'};
const manual=note('manual',candidate.title,'Owner approved original ledger procedure',{author:'user'});
assert.equal((await m.upsertAgentMemoryNote(candidate,[manual],prefs)).receipt,null);
assert.equal((await m.upsertAgentMemoryNote(candidate,[],{...prefs,enabled:false})).receipt,null);
const agent=await m.upsertAgentMemoryNote(candidate,[],prefs);
assert.equal(agent.receipt.action,'created');
assert.equal((await m.upsertAgentMemoryNote(candidate,agent.notes,prefs)).receipt,null);
assert.equal(m.extractMemoryWriteDirectives('<aether_memory_write title="Test" scope="global">A durable project fact</aether_memory_write>','alpha')[0].projectId,'alpha');
console.log('PASS memory write: disabled, manual protection, creation, deduplication, project scope');
globalThis.fetch=async()=>new Response(JSON.stringify({token:'synthetic-only'}),{status:200});
let socket;
class FakeSocket {
  static OPEN=1;
  constructor(){socket=this;this.readyState=1;this.sent=[];}
  send(raw){this.sent.push(JSON.parse(raw));}
  close(){this.readyState=3;}
  frame(value){this.onmessage({data:JSON.stringify(value)});}
}
globalThis.WebSocket=FakeSocket;
let reads=0, state, confirmation='denied';
let config={sensor:{enabled:true,confirmBeforeRun:true},off:{enabled:false,confirmBeforeRun:false}};
const sensor={id:'sensor',name:'Fake sensor',description:'Synthetic data only',category:'system',icon:'',status:'available',defaultConfirmBeforeRun:true,read:async()=>{reads++;return {ok:true,summary:'synthetic 42',timestamp:'2026-12-26'};}};
const client=new m.RemoteMcpRelayClient({getTools:()=>[sensor,{...sensor,id:'off'}],getCapabilitiesConfig:()=>config,onStateChange:s=>state=s,onLog:()=>{},onRequestConfirmation:async()=>confirmation});
assert(!m.normalizeRelayEndpoint('http://example.test').ok);
assert(!m.normalizeRelayEndpoint('wss://127.0.0.1').ok);
await client.connect('wss://example.test/relay');
socket.onopen();
assert.equal(state,'connecting');
socket.frame({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'sensor'}});
await new Promise(r=>setTimeout(r,0));assert.equal(reads,0);
socket.frame({jsonrpc:'2.0',id:'aether-auth',result:{authenticated:true}});
assert.equal(state,'connected');
const list=await client.handleIncomingMessage(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'}));
assert.deepEqual(list.result.tools.map(t=>t.name),['sensor']);
const req=name=>JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name}});
assert((await client.handleIncomingMessage(req('off'))).error);
assert((await client.handleIncomingMessage(req('sensor'))).error);
assert.equal(reads,0);
confirmation='approved_once';
assert((await client.handleIncomingMessage(req('sensor'))).result);
assert.equal(reads,1);
client.setKillSwitch(true);
assert.equal(await client.handleIncomingMessage(req('sensor')),null);
assert.equal(reads,1);
console.log('PASS MCP: TLS URL policy, pre-auth rejection, authenticated list, disabled and denied tools, approved read, kill switch');
