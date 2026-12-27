import { copyDiagnostic, diagnosticJson } from '../services/diagnostics';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { MarkdownText } from '../components/MarkdownText';
import { FieldToolSheet } from '../components/tools/FieldToolSheet';
import type { FieldToolId } from '../types';
import { parseQuickFieldToolCommand, parseQuickTimerCommand, startAndroidTimer } from '../services/device/androidNativeBridge';
import { ArrowUp, Mic, Square, Settings, RefreshCw, X, ChevronLeft, Wrench } from 'lucide-react';
import './motherBase.css';

type Obj = Record<string, any>;
type Tab = 'chat' | 'approvals' | 'notifications' | 'activity' | 'routines' | 'settings';
type Bridge = {
  motherOrigin: () => string; motherPaired: () => boolean; motherPair: (origin: string, token: string) => boolean;
  motherMigrate?: (origin: string) => string; motherDisconnect: () => void; motherRequest: (path: string, method: string, body: string) => string;
  motherPoll: (id: string) => string; motherStreamStart: () => void; motherStreamStop: () => void;
  motherRevision: () => string; motherLive: () => boolean; requestRuntimePermissions?: () => void;
  dismissAssistOverlay?: () => void; expandToFullApp?: (prompt: string) => void;
};
const native = () => window.AetherNative as unknown as Bridge;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
export async function request<T = Obj>(path: string, body?: Obj): Promise<T> {
  const b = native();
  const job = b.motherRequest(path, body === undefined ? 'GET' : 'POST', JSON.stringify(body ?? {}));
  // Bridge jobs are asynchronous; never block the UI thread.
  for (let i = 0; i < 1800; i++) {
    const raw = b.motherPoll(job);
    if (raw) {
      const result = JSON.parse(raw);
      if (!result.ok) throw new Error(result.error || 'Request failed');
      return result.data ?? result;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Request timed out. Refresh before retrying a write.');
}
const query = new URLSearchParams(location.search);
const assist = query.get('mode') === 'assist';
const tabList: Tab[] = ['chat', 'approvals', 'notifications', 'activity', 'routines', 'settings'];
const initialTab = query.get('tab') as Tab;
export default function MotherBaseCockpit({onClose}: {onClose?:()=>void}) {
  const b = native();
  const [paired, setPaired] = useState(() => b.motherPaired());
  const [origin, setOrigin] = useState(() => b.motherOrigin());
  const [token, setToken] = useState('');
  const [migrationOrigin,setMigrationOrigin] = useState('');
  const [migrating,setMigrating] = useState(false);
  const [tab, setTab] = useState<Tab>(tabList.includes(initialTab) ? initialTab : 'chat');
  const [sync, setSync] = useState<Obj | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const [connectionReport, setConnectionReport] = useState('');
  const ping = async () => {
    const start = performance.now();
    try {
      const result = await request('/api/mobile/sync');
      setSync(result);
      setConnectionReport(diagnosticJson({ok: true, origin, latency_ms: Math.round(performance.now()-start), role: result.role, api_version: result.api_version, timestamp_sast: result.timestamp_sast, checked_at: new Date().toISOString()}));
    } catch(e) {
      setConnectionReport(diagnosticJson({ok:false,origin,latency_ms:Math.round(performance.now()-start),error:errorText(e)}));
    }
  };
  const [messages, setMessages] = useState<Obj[]>([]);
  const [approvals, setApprovals] = useState<Obj[]>([]);
  const [notes, setNotes] = useState<Obj[]>([]);
  const [activity, setActivity] = useState<Obj[]>([]);
  const [detail, setDetail] = useState<Obj | null>(null);
  const [draft, setDraft] = useState(query.get('prompt') || query.get('shared_text') || '');
  const [tier, setTier] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [editId, setEditId] = useState('');
  const [editText, setEditText] = useState('');
  const [soul, setSoul] = useState('');
  const [heartbeat, setHeartbeat] = useState('');
  const [reporting, setReporting] = useState<Obj>({});
  const [pulse, setPulse] = useState<Obj>({});
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [toolsOnly, setToolsOnly] = useState(false);
  const [font, setFont] = useState(() => Math.min(24, Math.max(11, Number(localStorage.getItem('mother.font')) || 13)));
  const [tool, setTool] = useState<FieldToolId | null>(() => {
    const t = query.get('tool'); return ['bubble_level','ocr_reader','qr_scanner'].includes(t ?? '') ? t as FieldToolId : null;
  });
  const rec = useRef<MediaRecorder | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const latestTab = useRef(tab);
  latestTab.current = tab;
  const activityFilter = useRef({filter, search, toolsOnly});
  activityFilter.current = {filter, search, toolsOnly};
  const hydrate = useCallback(async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const next = await request('/api/mobile/sync');
      if (next.role !== 'mother_base' || next.api_version !== '1.0') throw new Error('Incompatible Mother Base API version');
      setSync(next);
      const current = latestTab.current;
      const actions: Promise<unknown>[] = [];
      if (current === 'chat') actions.push(request('/api/chat/history?session_id=default&limit=80').then(x => setMessages(x.messages ?? [])));
      if (current === 'approvals') actions.push(request('/api/approvals?status=pending&limit=50').then(x => setApprovals(x.approvals ?? [])));
      if (current === 'notifications') actions.push(request('/api/notifications?unacked=1&limit=50').then(x => setNotes(x.notifications ?? [])));
      if (current === 'activity') {
        const f = activityFilter.current;
        actions.push(request('/api/activity?trigger='+f.filter+'&tools_only='+(f.toolsOnly?'1':'0')+'&q='+encodeURIComponent(f.search)+'&limit=50').then(x=>setActivity(x.sessions ?? [])));
      }
      await Promise.all(actions);
      setError('');
      if (current !== latestTab.current) setTimeout(() => void hydrate(), 0);
    } catch (e) { setError(errorText(e)); setLive(false); }
    finally { inFlight.current = false; }
  }, []);
  useEffect(() => {
    if (!paired) return;
    b.motherStreamStart();
    void hydrate();
    let rev = b.motherRevision();
    const tick = setInterval(() => {
      const now = b.motherRevision();
      setLive(b.motherLive());
      if (now !== rev && !inFlight.current) { rev = now; void hydrate(); }
    }, 1000);
    const resume = () => { if (document.visibilityState === 'visible') { b.motherStreamStart(); void hydrate(); } };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('mother-resume', resume);
    return () => { clearInterval(tick); if (!onClose) b.motherStreamStop(); document.removeEventListener('visibilitychange', resume); window.removeEventListener('mother-resume', resume); };
  }, [paired, hydrate]);
  useEffect(() => { if (paired) void hydrate(); }, [paired, tab, filter, toolsOnly, hydrate]);
  useEffect(() => { if (tab === 'chat') bottom.current?.scrollIntoView({block:'end'}); }, [messages, tab]);
  useEffect(() => {
    if (paired && tab === 'settings') {
      request('/api/pulse').then(setPulse).catch(e => setError(errorText(e)));
      request('/api/soul').then(x => setSoul(x.content ?? '')).catch(e => setError(errorText(e)));
      request('/api/routines').then(x => {
        setHeartbeat(x.heartbeat?.content ?? '');
        setReporting(x.reporting ?? {});
      }).catch(e => setError(errorText(e)));
    }
  }, [paired, tab]);
  const openActivity = async (id: string) => {
    try { setDetail((await request('/api/activity/'+encodeURIComponent(id))).session); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { if (paired && initialTab === 'activity' && query.get('id')) void openActivity(query.get('id')!); }, [paired]);
  const perform = async (path: string, body: Obj) => {
    if (busy) return;
    setBusy(true);
    try { await request(path, body); await hydrate(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    const localTool = parseQuickFieldToolCommand(text);
    if (localTool) { setTool(localTool); setDraft(''); return; }
    const timer = parseQuickTimerCommand(text);
    if (timer) { const r = startAndroidTimer(timer.seconds,timer.label); if (r.ok) { setDraft(''); return; } }
    setDraft(''); setBusy(true);
    try { await request('/api/chat', {message:text, session_id:'default', preferred_tier:tier, use_tools:true}); await hydrate(); }
    catch (e) { setError(errorText(e)); /* no automatic replay of potentially committed writes */ }
    finally { setBusy(false); }
  };
  const record = async () => {
    if (rec.current?.state === 'recording') { rec.current.stop(); setRecording(false); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true});
      const recorder = new MediaRecorder(stream);
      rec.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track=>track.stop());
        setRecording(false); setBusy(true);
        try {
          const mime = recorder.mimeType || 'audio/webm';
          const blob = new Blob(chunks,{type:mime});
          const encoded = await new Promise<string>((resolve,reject)=>{
            const reader = new FileReader(); reader.onerror=reject;
            reader.onload=()=>resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(blob);
          });
          const response = await request('/api/stt/transcribe',{audio_b64:encoded,filename:'voice.'+(mime.includes('ogg')?'ogg':mime.includes('mp4')?'mp4':'webm'),content_type:mime.split(';')[0]});
          setDraft(v => (v ? v+' ' : '') + (response.text ?? ''));
        } catch (e) { setError(errorText(e)); }
        finally { setBusy(false); }
      };
      recorder.start(); setRecording(true);
    } catch (e) { setError(errorText(e)); }
  };
  const pair = () => {
    try {
      const url = new URL(origin.trim());
      if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw Error('Use a server origin without a path or credentials.');
      if (!b.motherPair(url.origin, token.trim())) throw Error('Pairing failed. Use a Tailscale HTTP or HTTPS origin and the pairing token.');
      setToken(''); setOrigin(url.origin); setPaired(true); setTab('chat'); b.motherStreamStart(); void hydrate();
      b.requestRuntimePermissions?.();
    } catch (e) { setError(errorText(e)); }
  };
  const migrate = async () => {
    setMigrating(true);
    try {
      const url = new URL(migrationOrigin.trim());
      if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw Error('Enter the trusted HTTPS relay origin.');
      if (!window.confirm('Reuse your existing pairing token with this trusted HTTPS origin?')) return;
      const id = b.motherMigrate?.(url.origin);
      if (!id) throw Error('Unable to start pairing migration.');
      for (let i=0;i<150;i++) {
        const raw=b.motherPoll(id);
        if (raw) {
          const result=JSON.parse(raw);
          if (!result.ok) throw Error(result.error || 'New endpoint verification failed; original pairing retained.');
          setOrigin(b.motherOrigin());setMigrationOrigin('');setError('');b.motherStreamStart();void hydrate();return;
        }
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      throw Error('Verification timed out. Check connection before retrying.');
    } catch (e) {setError(errorText(e));} finally {setMigrating(false);}
  };
  const displayTab = (t: Tab) => { setDetail(null); setTab(t); };
  const focused = query.get('id');
  return <main className={'mother-cockpit'+(assist?' mother-assist':'')} style={{'--aether-chat-size':font+'px', ...(onClose?{height:'100%'}:{})} as CSSProperties}>
    <header><div><strong>{sync?.agent_name || 'Aether'}</strong><small><i className={live?'live':''}/>{live?'Mother Base · recent contact':paired?'Not live · last sync '+(sync?.timestamp_sast?.slice(11,19) || '—'):'Mother Base · unpaired'}{sync?.paused?' · Paused':''}</small></div>
      <div className="mother-actions">{onClose&&<button aria-label="Return to Aether" onClick={onClose}><X size={18}/></button>}<button aria-label="Refresh" onClick={()=>void hydrate()}><RefreshCw size={18}/></button><button aria-label="Settings" onClick={()=>displayTab('settings')}><Settings size={18}/></button>{assist&&<button aria-label="Close" onClick={()=>b.dismissAssistOverlay?.()}><X size={18}/></button>}</div>
    </header>
    {error && <div className="mother-error" role="alert">{error}<button onClick={()=>setError('')}>×</button></div>}
    {!paired ? <section className="mother-content"><h2>Pair with Mother Base</h2><label>Server origin<input placeholder="https://your-mother-base.workers.dev" value={origin} onChange={e=>setOrigin(e.target.value)}/></label><label>Pairing token<input type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)}/></label><small>Obtain the pairing token locally using deck-core token. Cloud provider keys can also be configured in Android Lockbox.</small><button onClick={()=>setTool("bubble_level")}>Offline field tools</button><button className="mother-primary" onClick={pair} disabled={!token.trim()}>Pair</button></section> : <>
      <nav>{tabList.map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>displayTab(t)}>{t==='approvals'?'Approvals '+(sync?.pending_approvals_count??''):t==='notifications'?'Alerts '+(sync?.unread_notifications_count??''):t[0].toUpperCase()+t.slice(1)}</button>)}</nav>
      <section className="mother-content">
        {tab==='chat'&&<><div className="mother-toolbar"><select aria-label="Inference tier" value={tier} onChange={e=>setTier(e.target.value)}><option value="auto">Auto</option><option value="local">Local</option><option value="cloud">Cloud</option></select><button disabled={busy} onClick={()=>{if(window.confirm('Clear the shared chat on Mother Base?')) void perform('/api/chat/clear',{session_id:'default'});}}>Clear chat</button>{assist&&<button onClick={()=>b.expandToFullApp?.(draft)}>Expand</button>}</div>
          {messages.map(m=><article key={m.id} className={'mother-message '+(m.role==='user'?'human':'agent')}><small>{m.role==='user'?'You':sync?.agent_name??'Agent'} {m.provider? '· '+m.provider:''}</small><MarkdownText text={String(m.content??'')}/></article>)}
          {busy&&<small>Waiting for Mother Base…</small>}<div ref={bottom}/></>}
        {tab==='approvals'&&<>{approvals.length===0&&<p>No pending approvals.</p>}{[...approvals].sort((a,c)=>Number(c.id===focused)-Number(a.id===focused)).map(a=><article key={a.id} className="mother-panel"><strong>{a.channel} · {a.target}</strong><small>{a.risk_tier} · {a.created_at}</small>{editId===a.id?<textarea value={editText} onChange={e=>setEditText(e.target.value)} maxLength={1200}/>:<pre>{a.draft_payload}</pre>}<div className="mother-actions"><button disabled={busy||editId===a.id} onClick={()=>void perform('/api/approvals',{id:a.id,action:'approve'})}>Approve</button><button disabled={busy} onClick={()=>{if(editId===a.id){void perform('/api/approvals',{id:a.id,action:'edit',draft_payload:editText});setEditId('');}else{setEditId(a.id);setEditText(a.draft_payload);}}}>{editId===a.id?'Save edit':'Edit'}</button><button disabled={busy} onClick={()=>void perform('/api/approvals',{id:a.id,action:'deny'})}>Deny</button></div></article>)}</>}
        {tab==='notifications'&&<><button disabled={busy||!notes.length} onClick={()=>void perform('/api/notifications/ack',{all:true})}>Mark all read</button>{notes.map(n=><article className="mother-panel" key={n.id}><strong>{n.title}</strong><small>{n.severity} · {n.created_at}</small><p>{n.body}</p><div className="mother-actions">{n.approval_id&&<button onClick={()=>displayTab('approvals')}>Approvals</button>}{n.activity_session_id&&<button onClick={()=>{displayTab('activity');void openActivity(n.activity_session_id);}}>Activity</button>}<button disabled={busy} onClick={()=>void perform('/api/notifications/ack',{ids:[n.id]})}>Mark read</button></div></article>)}</>}
        {tab==='activity'&&<>{detail?<><button onClick={()=>setDetail(null)}><ChevronLeft size={16}/> Back</button><h2>{detail.title}</h2>{(detail.steps??[]).map((s:Obj)=><article key={s.step_no} className="mother-panel"><strong>{s.step_no}. {s.title}</strong><small>{s.kind} · {s.tool_id} · {s.status} · {s.duration_ms}ms</small><p>{s.detail}</p><details><summary>Inputs and outputs</summary><pre>{JSON.stringify(s.raw_input,null,2)}</pre><pre>{JSON.stringify(s.raw_output,null,2)}</pre></details></article>)}</>:<><div className="mother-toolbar"><select value={filter} onChange={e=>setFilter(e.target.value)}>{['all','chat','proactive','approvals','mcp_relay'].map(f=><option key={f}>{f}</option>)}</select><label><input type="checkbox" checked={toolsOnly} onChange={e=>setToolsOnly(e.target.checked)}/> Tools only</label></div><div className="mother-toolbar"><input value={search} placeholder="Search activity" onChange={e=>setSearch(e.target.value)}/><button onClick={()=>void hydrate()}>Search</button></div>{activity.map(a=><button className="mother-panel mother-activity" key={a.id} onClick={()=>void openActivity(a.id)}><strong>{a.title}</strong><small>{a.trigger_type} · {a.status}</small><p>{a.summary}</p></button>)}</>}</>}
        {tab==='routines'&&<>{(sync?.routines??[]).map((r:Obj)=><article className="mother-panel" key={r.id}><strong>{r.title??r.name??r.id}</strong><small>{r.enabled?'Enabled':'Disabled'} · {r.last_run_sast??'Not run yet'}</small><div className="mother-actions"><button disabled={busy} onClick={()=>void perform('/api/routines',{action:'toggle',id:r.id,enabled:!r.enabled})}>{r.enabled?'Disable':'Enable'}</button><button disabled={busy} onClick={()=>void perform('/api/routines',{action:'run_now',id:r.id})}>Run now</button></div></article>)}</>}
        {tab==='settings'&&<><h2>Connection</h2><small>{origin}</small><div className="mother-actions"><button onClick={()=>void ping()}>Ping / test pairing</button><button onClick={()=>void hydrate()}>Sync now</button></div>{connectionReport&&<><pre>{connectionReport}</pre><button onClick={()=>void copyDiagnostic(connectionReport)}>Copy diagnostic</button></>}{b.motherMigrate&&<><label>Switch to trusted HTTPS relay<input type="url" value={migrationOrigin} onChange={e=>setMigrationOrigin(e.target.value)} placeholder="https://your-mother-base.workers.dev"/></label><button disabled={migrating||!migrationOrigin.trim()} onClick={()=>void migrate()}>{migrating?'Verifying…':'Verify & switch (keep pairing)'}</button><small>Automatic HTTPS checks at most every 2 hours, Mon–Fri 08:00–17:00 and Sat 08:00–13:00 SAST. Manual sync works anytime.</small></>}<button onClick={()=>{b.motherDisconnect();setPaired(false);setSync(null);setMessages([]);setApprovals([]);setNotes([]);}}>Change connection / unpair</button><button onClick={()=>b.requestRuntimePermissions?.()}>Enable notifications and microphone</button><h2>Accessibility</h2><label>Chat and composer size · {font}px<input type="range" min={11} max={24} value={font} onChange={e=>{setFont(Number(e.target.value));localStorage.setItem('mother.font', e.target.value);}}/></label><MarkdownText text="**Text preview** — change the size to suit you."/><h2>Agent controls</h2><div className="mother-actions"><button disabled={busy||!sync} onClick={()=>void perform('/api/pause',{paused:!sync?.paused,reason:'from_android'})}>{sync?.paused?'Resume':'Pause'}</button><button disabled={busy} onClick={()=>void perform('/api/relay',{action:'kill'})}>Kill relay</button><button disabled={busy} onClick={()=>void perform('/api/relay',{action:'resume'})}>Resume relay</button></div><h2>SOUL.md</h2><textarea rows={8} value={soul} onChange={e=>setSoul(e.target.value)}/><div className="mother-actions"><button disabled={busy} onClick={()=>void perform('/api/soul',{action:'save',content:soul})}>Save soul</button><button disabled={busy} onClick={async()=>{if(window.confirm('Reset SOUL.md?')){await perform('/api/soul',{action:'reset'});setSoul((await request('/api/soul')).content);}}}>Reset</button></div><h2>HEARTBEAT.md</h2><textarea rows={6} value={heartbeat} onChange={e=>setHeartbeat(e.target.value)}/><button disabled={busy} onClick={()=>void perform('/api/routines',{action:'save_heartbeat',content:heartbeat})}>Save heartbeat</button><h2>Reporting</h2><label><input type="checkbox" checked={!!reporting.desktop_notify_enabled} onChange={e=>setReporting({...reporting,desktop_notify_enabled:e.target.checked})}/> Desktop alerts</label><button disabled={busy} onClick={()=>void perform('/api/routines',{action:'save_reporting',...reporting,ntfy_fallback_enabled:false})}>Save reporting</button><button disabled={busy} onClick={()=>void perform('/api/routines',{action:'test_notification'})}>Test notification</button><h2>System pulse</h2><pre>{JSON.stringify(Object.keys(pulse).length?pulse:(sync?.pulse??{}),null,2)}</pre></>}
      </section>
      {tab==='chat'&&<footer><button aria-label="Field tools" onClick={()=>setTool('bubble_level')}><Wrench size={19}/></button><textarea aria-label="Message" placeholder="Message Mother Base…" value={draft} onChange={e=>setDraft(e.target.value)} rows={2}/><button aria-label={recording?'Stop recording':'Record voice'} disabled={busy&&!recording} onClick={()=>void record()}>{recording?<Square size={19}/>:<Mic size={19}/>}</button><button className="mother-primary" aria-label="Send" disabled={busy||!draft.trim()} onClick={()=>void send()}><ArrowUp size={20}/></button></footer>}
    </>}
    <FieldToolSheet activeTool={tool} compact={assist} onSelectTool={setTool} onClose={()=>setTool(null)} onSendToChat={text=>{setDraft(text);setTab('chat');setTool(null);}} onSaveToArtifacts={(text)=>{setDraft(text);setTool(null);setTab('chat');setError("Artifact library is not available in the remote cockpit; content placed in the chat draft.");}} onToast={setError}/>
  </main>;
}
