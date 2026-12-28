import { embedTextsWithGemini, getProviderAdapter, transcribeWithFailover } from './src/services/providers/serverAdapters';
import { hasKey, parseStreamRequest, VALID_PROVIDERS } from './src/services/providers/requests';
import type { ProviderId } from './src/services/providers/types';
interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; AETHER_ACCESS_TOKEN?: string; [key: string]: unknown }
const names: Record<ProviderId,string> = {google:'GEMINI_API_KEY',openai:'OPENAI_API_KEY',anthropic:'ANTHROPIC_API_KEY',groq:'GROQ_API_KEY',nvidia:'NVIDIA_API_KEY',custom:'CUSTOM_LLM_API_KEY'};
function json(body: unknown, status=200) {return Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
async function authorized(req: Request, env: Env) {
  if (!env.AETHER_ACCESS_TOKEN) return false;
  const enc=new TextEncoder();
  const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(req.headers.get('Authorization') || '')));
  const b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+env.AETHER_ACCESS_TOKEN)));
  let diff=0; for(let i=0;i<a.length;i++) diff|=a[i]^b[i]; return diff===0;
}
export default { async fetch(req: Request, env: Env): Promise<Response> {
  const url=new URL(req.url);
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
  if (!await authorized(req,env)) return json({error:'Enter the configured Aether access code in API Lockbox.',code:'missing_key'},401);
  const secrets=env as unknown as Record<string,string|undefined>;
  const providers=Object.fromEntries(Object.entries(names).map(([id,key])=>[id,hasKey(key,secrets)]));
  if (url.pathname==='/api/health' && req.method==='GET') return json({ok:true,providers,stt:{cloudflare:hasKey('CLOUDFLARE_ACCOUNT_ID',secrets)&&hasKey('CLOUDFLARE_API_TOKEN',secrets),groq:providers.groq},mcpRelay:hasKey('MCP_RELAY_BEARER_TOKEN',secrets)});
  if (req.method!=='POST') return json({error:'Method not allowed'},405);
  if (url.pathname==='/api/mcp/relay-session') {
    const secret=secrets.MCP_RELAY_BEARER_TOKEN;
    if(!secret) return json({error:'Relay credential not configured'},503);
    const enc=new TextEncoder(), nonce=Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,'0')).join('');
    const payload='aether-relay:'+Math.floor(Date.now()/1000)+':'+nonce;
    const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const sig=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(payload))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    return json({token:payload+'.'+sig,expiresInSec:300});
  }
  let body:Record<string,unknown>;
  try {const raw=await req.text(); if(raw.length>12_100_000)return json({error:'Payload too large'},413); body=JSON.parse(raw); if(!body||typeof body!=='object'||Array.isArray(body))throw Error();} catch {return json({error:'Invalid JSON'},400);}
  if (url.pathname==='/api/ping') {
    const id=body.provider as ProviderId;
    if(!VALID_PROVIDERS.has(id))return json({error:'Unknown provider'},400);
    return providers[id]?json({ok:true,provider:id,configured:true}):json({ok:false,error:'Provider key not configured'},503);
  }
  if (url.pathname==='/api/stt') {
    if(typeof body.audioBase64!=='string'||!body.audioBase64||body.audioBase64.length>12_000_000)return json({error:'Valid audio required'},400);
    try {return json(await transcribeWithFailover(body.audioBase64,typeof body.mimeType==='string'&&body.mimeType.startsWith('audio/')?body.mimeType:'audio/webm',req.signal,secrets));}
    catch {return json({error:'Transcription failed; verify provider credentials and quota.'},503);}
  }
  if (url.pathname==='/api/embeddings') {
    const raw=body.texts;
    if(!Array.isArray(raw)||raw.length===0||raw.length>16)return json({error:'Provide 1 to 16 texts',code:'upstream'},400);
    const texts=raw.filter((x):x is string=>typeof x==='string'&&x.trim().length>0).map(x=>x.trim().slice(0,2000));
    if(!texts.length)return json({error:'Non-empty text required',code:'upstream'},400);
    try {return json(await embedTextsWithGemini(texts,secrets));}
    catch {return json({error:'Embeddings unavailable; falling back to local index.',code:'missing_key'},503);}
  }
  if (url.pathname!=='/api/chat'&&url.pathname!=='/api/chat/stream')return json({error:'Not found'},404);
  const parsed=parseStreamRequest(body);
  if(!parsed)return json({error:'Message text required'},400);
  if(!providers[parsed.provider])return json({error:'Provider key not configured',code:'missing_key'},503);
  const controller=new AbortController();
  req.signal.addEventListener('abort',()=>controller.abort(),{once:true});
  const events=getProviderAdapter(parsed.provider).stream(parsed,controller.signal,secrets);
  if(url.pathname==='/api/chat') {
    let text='',latencyMs=0;
    const toolCalls: Array<unknown> = [];
    try {for await(const event of events) {if(event.type==='text')text+=event.text;else if(event.type==='tool_call')toolCalls.push(event);else if(event.type==='done')latencyMs=event.latencyMs;else if(event.type==='error')return json({error:event.message,code:event.code},event.status&&event.status>=400&&event.status<600?event.status:503);}}
    catch {return json({error:'Inference failed'},502);}
    return json({text,latencyMs,toolCalls,provider:parsed.provider,model:parsed.model});
  }
  const enc=new TextEncoder();
  return new Response(new ReadableStream({
    async pull(stream) {try {const item=await events.next();if(item.done)stream.close();else stream.enqueue(enc.encode('data: '+JSON.stringify(item.value)+'\n\n'));} catch {stream.enqueue(enc.encode('data: '+JSON.stringify({type:'error',code:'upstream',message:'Inference interrupted'})+'\n\n'));stream.close();}},
    async cancel(){controller.abort();await events.return();}
  }),{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Content-Type-Options':'nosniff'}});
}};
