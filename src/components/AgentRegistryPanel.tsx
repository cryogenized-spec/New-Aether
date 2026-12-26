import {useEffect,useState} from 'react';
import type {ProjectConfig} from '../types';
import {request} from '../screens/MotherBaseCockpit';
type Agent={id:string;revision:number;name:string;system_prompt:string;execution:'standalone'|'mother_base'|'auto';preferred_tier:'auto'|'local'|'cloud'|'reasoning'|'byok';use_tools:boolean};
const fingerprint=(p:{name:string;system_prompt:string;execution:string;preferred_tier:string})=>JSON.stringify([p.name,p.system_prompt,p.execution,p.preferred_tier]);
export function AgentRegistryPanel({projects,onChange,onClose}:{projects:ProjectConfig[];onChange:(p:ProjectConfig[])=>void;onClose:()=>void}){
 const [agents,setAgents]=useState<Agent[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [chosen,setChosen]=useState(projects[0]?.id??'general'),[link,setLink]=useState(''),[mode,setMode]=useState<Agent['execution']>('mother_base'),[tier,setTier]=useState<Agent['preferred_tier']>('auto');
 const p=projects.find(x=>x.id===chosen);
 const refresh=async()=>{try{setAgents((await request<{agents:Agent[]}>('/api/agents')).agents);setError('');}catch(e){setError(String(e));}};
 useEffect(()=>{void refresh();},[]);
 useEffect(()=>{setLink(p?.motherAgentId??'');setMode(p?.motherExecution??'mother_base');setTier(p?.motherTier??'auto');},[chosen,p?.motherAgentId]);
 const apply=(a:Agent,existing?:ProjectConfig)=>{const next:ProjectConfig={...(existing??{id:a.id,icon:'chat',shortTag:a.name.slice(0,2).toUpperCase(),gradientLabel:'Sapphire · Amethyst',threadCount:0,defaultMcpIds:[],pythonEnabled:false,androidToolIds:[],useMemory:true}),name:a.name,systemPrompt:a.system_prompt,motherAgentId:a.id,motherRevision:a.revision,motherBaseline:fingerprint(a),motherExecution:a.execution,motherTier:a.preferred_tier};onChange(existing?projects.map(x=>x.id===existing.id?next:x):[...projects,next]);};
 const publish=async()=>{if(!p||busy)return;setBusy(true);try{const id=link||p.motherAgentId||p.id;const remote=agents.find(a=>a.id===id);if(remote&&p.motherAgentId!==id)throw Error('Link or pull this existing registry agent before publishing changes.');const a=await request<Agent>('/api/agents',{id,revision:p.motherRevision??0,name:p.name,system_prompt:p.systemPrompt,execution:mode,preferred_tier:tier,use_tools:true});apply(a,p);await refresh();}catch(e){setError(String(e));}finally{setBusy(false);}};
 const syncAll=async()=>{
 if(busy||!window.confirm('Sync all linked projects and import unmatched profiles? Same-name or concurrent edits will be left for manual reconciliation.'))return;
 setBusy(true);setError('');
 try {
 const remote=(await request<{agents:Agent[]}>('/api/agents')).agents;
 const conflicts:string[]=[]; const next:ProjectConfig[]=[];
 const projectFrom=(a:Agent,p?:ProjectConfig):ProjectConfig=>({...p??{id:a.id,icon:'chat',shortTag:a.name.slice(0,2).toUpperCase(),gradientLabel:'Sapphire · Amethyst',threadCount:0,defaultMcpIds:[],pythonEnabled:false,androidToolIds:[],useMemory:true},name:a.name,systemPrompt:a.system_prompt,motherAgentId:a.id,motherRevision:a.revision,motherBaseline:fingerprint(a),motherExecution:a.execution,motherTier:a.preferred_tier});
 for(const p of projects){
   const a=remote.find(x=>x.id===p.motherAgentId);
   if(!a){next.push(p);if(remote.some(x=>x.id===p.id||x.name.toLowerCase()===p.name.toLowerCase()))conflicts.push(p.name+' (link explicitly)');continue;}
   const local={id:a.id,revision:p.motherRevision??0,name:p.name,system_prompt:p.systemPrompt,execution:p.motherExecution??'standalone',preferred_tier:p.motherTier??'auto',use_tools:a.use_tools};
   const changed=p.motherBaseline!==fingerprint(local);
   if(a.revision!==p.motherRevision){
     if(changed){conflicts.push(p.name+' (both revisions differ)');next.push(p);}else next.push(projectFrom(a,p));
   }else if(changed){try{next.push(projectFrom(await request<Agent>('/api/agents',local),p));}catch(e){conflicts.push(p.name+' ('+String(e)+')');next.push(p);}}
   else next.push(p);
 }
 for(const a of remote)if(!next.some(p=>p.motherAgentId===a.id||p.id===a.id||p.name.toLowerCase()===a.name.toLowerCase()))next.push(projectFrom(a));
 onChange(next);await refresh();if(conflicts.length)setError('Manual reconciliation: '+conflicts.join('; '));
 }catch(e){setError(String(e));}finally{setBusy(false);}
 };
 const pull=(a:Agent)=>{if(projects.some(x=>x.motherAgentId===a.id&&x.id!==p?.id)){setError('Agent already linked to another project.');return;}if(p&&window.confirm('Replace this project’s agent name and instructions with the selected Mother Base profile? Existing chats remain.'))apply(a,p);};
 return <section className="mother-cockpit" style={{height:'100%'}}><header><strong>Agent registry</strong><button onClick={onClose}>Back</button></header><div className="mother-content"><p>Link matching profiles deliberately; revisions prevent overwriting newer edits.</p>{error&&<div className="mother-error">{error}</div>}<label>Phone project<select value={chosen} onChange={e=>setChosen(e.target.value)}>{projects.map(x=><option key={x.id} value={x.id}>{x.name}{x.motherAgentId?' · linked':''}</option>)}</select></label><label>Mother Base profile<select value={link} onChange={e=>setLink(e.target.value)}><option value="">New profile</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name} · rev {a.revision}</option>)}</select></label><label>Execution<select value={mode} onChange={e=>setMode(e.target.value as Agent['execution'])}><option value="standalone">Standalone</option><option value="mother_base">Mother Base</option><option value="auto">Automatic (no retry after dispatch)</option></select></label><label>Mother Base tier<select value={tier} onChange={e=>setTier(e.target.value as Agent['preferred_tier'])}>{['auto','local','cloud','reasoning','byok'].map(x=><option key={x}>{x}</option>)}</select></label><button disabled={busy||!p} onClick={()=>void publish()}>Publish phone profile / save routing</button><button disabled={!link||!agents.some(a=>a.id===link)} onClick={()=>{const a=agents.find(a=>a.id===link);if(a)pull(a);}}>Link and pull laptop profile</button><button onClick={()=>void refresh()}>Refresh registry</button><button disabled={busy} onClick={()=>void syncAll()}>Sync all linked agents</button><h2>Mother Base agents</h2>{agents.map(a=><article key={a.id} className="mother-panel"><strong>{a.name}</strong><small>{a.execution} · rev {a.revision}</small>{!projects.some(x=>x.motherAgentId===a.id||x.id===a.id)&&<button onClick={()=>apply(a)}>Import as project</button>}</article>)}</div></section>;
}
