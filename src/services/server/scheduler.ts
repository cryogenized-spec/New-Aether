import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type ScheduledJob = {
  id: string; kind: 'reminder' | 'local_prompt'; text: string; nextRun: number | null;
  repeat: 'once' | 'daily'; status: 'pending' | 'running' | 'completed' | 'failed' | 'interrupted';
  lastRun?: number; result?: string;
};

export class DesktopScheduler {
  private jobs: ScheduledJob[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private busy = false;
  constructor(private file: string, private executeLocal: (text:string)=>Promise<string>, private now = Date.now) {
    mkdirSync(dirname(file), {recursive:true,mode:0o700});
    try {
      const loaded = JSON.parse(readFileSync(file,'utf8'));
      if (!Array.isArray(loaded)) throw Error('Invalid scheduler state');
      this.jobs = loaded.map((j:ScheduledJob) => j.status==='running' ? {...j,status:'interrupted',result:'Interrupted by backend restart; not retried.'} : j);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    this.persist();
    this.arm();
  }
  private persist() {
    const tmp = this.file+'.tmp';
    writeFileSync(tmp,JSON.stringify(this.jobs),{mode:0o600});
    renameSync(tmp,this.file);
  }
  list() { return this.jobs.map(j=>({...j})); }
  create(raw: unknown) {
    const r=raw as Partial<ScheduledJob> | null;
    if (!r || !['reminder','local_prompt'].includes(String(r.kind)) || !['once','daily'].includes(String(r.repeat)) ||
      typeof r.text!=='string' || !r.text.trim() || r.text.length>3000 || typeof r.nextRun!=='number' ||
      !Number.isSafeInteger(r.nextRun) || r.nextRun<this.now()-30000 || r.nextRun>this.now()+366*86400000) throw Error('Invalid job; choose a valid time, type, recurrence and text.');
    if (this.jobs.length>=100) throw Error('Remove completed jobs before adding more.');
    const j:ScheduledJob={id:randomUUID(),kind:r.kind!,text:r.text.trim(),nextRun:r.nextRun,repeat:r.repeat!,status:'pending'};
    this.jobs.push(j);this.persist();this.arm();return {...j};
  }
  remove(id:string) {
    const j=this.jobs.find(j=>j.id===id);
    if(!j) return false;
    if(j.status==='running') throw Error('Job is currently running; wait for it to finish.');
    this.jobs=this.jobs.filter(j=>j.id!==id);this.persist();this.arm();return true;
  }
  private arm() {
    clearTimeout(this.timer);
    if(this.busy) return;
    const next=this.jobs.reduce((n,j)=>j.nextRun===null?n:Math.min(n,j.nextRun),Infinity);
    if(Number.isFinite(next)){
      this.timer=setTimeout(()=>{void this.tick().catch(()=>console.error('Scheduled job state could not be saved'));},Math.min(2147483647,Math.max(0,next-this.now())));
      this.timer.unref();
    }
  }
  async tick() {
    if(this.busy) return;
    const now=this.now();
    const job=this.jobs.filter(j=>j.nextRun!==null&&j.nextRun<=now).sort((a,b)=>a.nextRun!-b.nextRun!)[0];
    if(!job){this.arm();return;}
    this.busy=true;clearTimeout(this.timer);
    try {
      // Advance before executing: interrupted runs are never automatically repeated.
      const planned=job.nextRun!;
      job.nextRun=job.repeat==='daily'?planned+(Math.floor(Math.max(0,now-planned)/86400000)+1)*86400000:null;
      job.status='running';job.lastRun=now;delete job.result;this.persist();
      try {
        job.result=(job.kind==='reminder'?job.text:await this.executeLocal(job.text)).slice(0,12000);
        job.status='completed';
      } catch (e) {
        job.status='failed';job.result=(e instanceof Error?e.message:'Scheduled job failed').slice(0,300);
      }
      this.persist();
    } finally { this.busy=false;this.arm(); }
  }
  close(){clearTimeout(this.timer);}
}

// Fixed local endpoint only; no cloud fallback, automatic model startup, tools or shell.
export async function runScheduledHeretic(text:string):Promise<string>{
  if(process.env.AETHER_LOCAL_LLAMA!=='1') throw Error('Local Heretic adapter is disabled.');
  const base='http://127.0.0.1:8080';
  try {
    const health=await fetch(base+'/health',{signal:AbortSignal.timeout(1500),redirect:'error'});
    if(!health.ok) throw Error('not ready');
  } catch {throw Error('Heretic is not running. Start the local model before the scheduled time.');}
  const models=await fetch(base+'/v1/models',{signal:AbortSignal.timeout(2000),redirect:'error'});
  if(!models.ok) throw Error('Local model discovery failed.');
  const data=await models.json();
  const id=data?.data?.[0]?.id;
  if(typeof id!=='string'||!id) throw Error('Local model ID unavailable.');
  const result=await fetch(base+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
    signal:AbortSignal.timeout(90000),body:JSON.stringify({model:id,messages:[{role:'system',content:'Complete this scheduled text-only task. Do not claim to have accessed external information or performed actions.'},{role:'user',content:text}],max_tokens:512,stream:false})});
  if(!result.ok) throw Error('Local inference HTTP '+result.status);
  const payload=await result.json();
  const answer=payload?.choices?.[0]?.message?.content;
  if(typeof answer!=='string'||!answer.trim()) throw Error('Local model returned no visible answer.');
  return answer;
}
