import { useEffect, useState } from 'react';
import { apiFetch } from '../services/apiFetch';

type Job = {id:string; kind:'reminder'|'local_prompt'; text:string; repeat:'once'|'daily'; nextRun:number|null; status:string; lastRun?:number; result?:string};
const field='w-full min-w-0 rounded-md bg-surface-container-low border border-outline-variant/60 p-2 text-on-surface text-body-md';
const action='min-h-[44px] rounded-md border border-outline-variant/60 bg-surface-container-low px-3 text-primary font-label';
function localInputDate() {
  const d=new Date(Date.now()+600000);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
export function SchedulerPanel(){
  const [jobs,setJobs]=useState<Job[]>([]);
  const [kind,setKind]=useState<Job['kind']>('reminder');
  const [repeat,setRepeat]=useState<Job['repeat']>('once');
  const [time,setTime]=useState(localInputDate);
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [available,setAvailable]=useState(false);
  async function request(url:string,body?:unknown){
    const res=await apiFetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'Scheduler request unsuccessful');
    return data;
  }
  async function refresh(){
    setBusy(true);setError('');
    try{const data=await request('/api/scheduler');setJobs(data.jobs);setAvailable(true);}
    catch(e){setAvailable(false);setError(e instanceof Error?e.message:'Backend unavailable');}
    finally{setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  async function add(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');
    try{await request('/api/scheduler',{kind,repeat,nextRun:new Date(time).getTime(),text});setText('');await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Unable to schedule task');}
    finally{setBusy(false);}
  }
  async function remove(id:string){
    setBusy(true);setError('');
    try{await request('/api/scheduler/remove',{id});await refresh();}
    catch(e){setError(e instanceof Error?e.message:'Unable to remove task');}
    finally{setBusy(false);}
  }
  return <section className="flex flex-col gap-3 min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-title text-title-md">Desktop Scheduler</h3>
      <button type="button" className={action} disabled={busy} onClick={()=>void refresh()}>Refresh</button>
    </header>
    <p className="text-body-sm text-on-surface-variant">Runs while the OMEN backend is online. Results are saved here; the phone need not stay open. Heretic tasks run only if the local model is already running. No cloud fallback or tool execution.</p>
    {error&&<p role="alert" className="text-error text-body-sm break-words">{error}</p>}
    {available&&<form onSubmit={add} className="flex flex-col gap-2 border border-outline-variant/60 rounded-md p-3">
      <label className="text-label-md">Task type<select value={kind} onChange={e=>setKind(e.target.value as Job['kind'])} className={field}><option value="reminder">Reminder</option><option value="local_prompt">Local Heretic text task</option></select></label>
      <label className="text-label-md">Run at (device local time)<input type="datetime-local" required value={time} onChange={e=>setTime(e.target.value)} className={field}/></label>
      <label className="text-label-md">Repeat<select className={field} value={repeat} onChange={e=>setRepeat(e.target.value as Job['repeat'])}><option value="once">Once</option><option value="daily">Every 24 hours</option></select></label>
      <label className="text-label-md">{kind==='reminder'?'Reminder text':'Prompt'}<textarea required maxLength={3000} rows={4} value={text} onChange={e=>setText(e.target.value)} className={field}/></label>
      <button type="submit" disabled={busy||!text.trim()} className={action}>Schedule task</button>
    </form>}
    {available&&jobs.length===0&&<p className="text-body-sm text-on-surface-variant">No scheduled tasks yet.</p>}
    {jobs.map(j=><article key={j.id} className="rounded-md border border-outline-variant/60 p-3 flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2"><span className="font-label text-label-md">{j.kind==='reminder'?'Reminder':'Heretic'} · {j.repeat}</span><span className="text-primary text-label-sm capitalize">{j.status}</span></div>
      <p className="text-body-md break-words whitespace-pre-wrap">{j.text}</p>
      {j.nextRun!==null&&<p className="text-body-sm text-on-surface-variant">Next: {new Date(j.nextRun).toLocaleString()}</p>}
      {j.lastRun!==undefined&&<p className="text-body-sm text-on-surface-variant">Last: {new Date(j.lastRun).toLocaleString()}</p>}
      {j.result&&<pre className="text-body-sm whitespace-pre-wrap break-words max-h-60 overflow-y-auto bg-surface-container-low p-2 rounded-md">{j.result}</pre>}
      <button type="button" className={action} disabled={busy||j.status==='running'} onClick={()=>void remove(j.id)}>Remove task</button>
    </article>)}
  </section>;
}
