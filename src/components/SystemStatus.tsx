import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { apiFetch } from '../services/apiFetch';

type NavigatorExtras = Navigator & {
  deviceMemory?: number;
  getBattery?: () => Promise<EventTarget & {level: number; charging: boolean}>;
  connection?: EventTarget & {effectiveType?: string; downlink?: number};
};
type Health = { label: string; detail: string; kind: 'ok'|'warn'|'off'; ms?: number };
type Conditions = {temperature_2m: number; surface_pressure: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code?:number; is_day?:number};
function weatherIcon(w:Conditions){const code=w.weather_code;if(code===0)return w.is_day===0?'moon':'sun';if(code===1||code===2)return w.is_day===0?'cloud':'cloud_sun';if(code===3)return 'cloud';if(code===45||code===48)return 'cloud_fog';if(code!==undefined&&code>=95)return 'cloud_lightning';if(code!==undefined&&((code>=71&&code<=77)||code===85||code===86))return 'cloud_snow';if(code!==undefined&&code>=51)return 'cloud_rain';return 'cloud';}
function weatherLabel(w:Conditions){if(w.weather_code===undefined)return 'Conditions unavailable';if(w.weather_code===3)return 'Overcast';if(w.weather_code===1||w.weather_code===2)return 'Partly cloudy';const icon=weatherIcon(w);return ({moon:'Clear night',sun:'Clear',cloud_sun:'Partly cloudy',cloud:'Cloudy',cloud_fog:'Fog',cloud_lightning:'Thunderstorm',cloud_snow:'Snow',cloud_rain:'Rain'} as Record<string,string>)[icon];}
const initial: Health = {label:'Checking', detail:'Checking server configuration',kind:'warn'};
function Metric({label,value}:{label:string;value:string}) {
  return <div className="min-w-0 rounded-md bg-surface-container-low/70 border border-outline-variant/40 px-3 py-2"><div className="font-label text-label-sm text-outline">{label}</div><div className="font-mono text-mono-sm text-on-surface break-words">{value}</div></div>;
}
export function SystemStatus({offline, streaming, mcpCount}:{offline:boolean;streaming:boolean;mcpCount:number}) {
  const [open,setOpen]=useState(false);
  const [now,setNow]=useState(()=>new Date());
  const [health,setHealth]=useState<Health>(initial);
  const [battery,setBattery]=useState('Not exposed');
  const [fps,setFps]=useState('—');
  const [network,setNetwork]=useState('—');
  const [weather,setWeather]=useState<Conditions|null>(null);
  const [weatherError,setWeatherError]=useState('');
  const [weatherLoading,setWeatherLoading]=useState(false);
  const [weatherAt,setWeatherAt]=useState<Date|null>(null);
  const [refresh,setRefresh]=useState(0);
  const timer=useRef<number|undefined>(undefined);
  const handled=useRef(false);
  const pressed=useRef<{x:number;y:number}|null>(null);
  const n=navigator as NavigatorExtras;
  const memory=n.deviceMemory ? '~'+n.deviceMemory+' GiB total' : 'Not exposed';
  useEffect(()=>{const update=()=>setNow(new Date());update();const id=window.setInterval(update,15000);return()=>clearInterval(id);},[]);
  useEffect(()=>{
    let cancelled=false;
    let last:AbortController|undefined;
    const check=async()=>{
      last?.abort();
      if(offline){setHealth({label:'Offline',detail:'Device reports no network connection',kind:'off'});return;}
      if(window.AetherNative?.isNativeApk?.()){
        const count=['nvidia','groq'].filter(p=>window.AetherNative?.hasDeviceProviderKey?.(p)).length;
        setHealth({label:count?'Device keys ready':'No device keys',detail:count+' device credential(s) configured · inference not tested',kind:count?'ok':'warn'});
        return;
      }
      const controller=new AbortController();last=controller;
      const timeout=window.setTimeout(()=>controller.abort(),5000);
      const start=performance.now();
      try{
        const response=await apiFetch('/api/health',{signal:controller.signal});
        if(cancelled||controller.signal.aborted)return;
        const ms=Math.round(performance.now()-start);
        if(response.status===401||response.status===403){setHealth({label:'Locked',detail:'Server reachable; unlock API Lockbox',kind:'warn',ms});return;}
        if(!response.ok){setHealth({label:'Error',detail:'Server returned HTTP '+response.status,kind:'warn',ms});return;}
        const data=await response.json();
        if(cancelled||controller.signal.aborted)return;
        const count=Object.values(data.providers||{}).filter(Boolean).length;
        setHealth({label:count?'Configured':'No keys',detail:count+' provider credential(s) configured · inference not tested',kind:count?'ok':'warn',ms});
      }catch{if(!cancelled && last===controller)setHealth({label:'Unreachable',detail:'Server did not respond',kind:'off'});}
      finally{clearTimeout(timeout);}
    };
    void check();
    window.addEventListener('aether-auth-changed',check);
    const id=open?window.setInterval(()=>{if(document.visibilityState==='visible')void check();},120000):undefined;
    return()=>{cancelled=true;last?.abort();window.removeEventListener('aether-auth-changed',check);if(id!==undefined)clearInterval(id);};
  },[offline,open,refresh]);
  useEffect(()=>{
    if(!open)return;
    let active=true;let value:Awaited<ReturnType<NonNullable<NavigatorExtras['getBattery']>>>|undefined;
    let frame=0, frames=0, started=0;
    const sample=(t:number)=>{if(!active)return;if(!started)started=t;frames++;if(t-started>=1000){setFps(Math.round((frames-1)*1000/(t-started))+' fps');return;}frame=requestAnimationFrame(sample);};
    frame=requestAnimationFrame(sample);
    const update=()=>{if(value&&active)setBattery(Math.round(value.level*100)+'%'+(value.charging?' · Charging':''));};
    if(n.getBattery)void n.getBattery().then(b=>{if(!active)return;value=b;update();b.addEventListener('levelchange',update);b.addEventListener('chargingchange',update);}).catch(()=>{});
    const net=()=>setNetwork(n.onLine?(n.connection?.effectiveType?.toUpperCase()||'Online'):'Offline');
    net();n.connection?.addEventListener('change',net);window.addEventListener('online',net);window.addEventListener('offline',net);
    return()=>{active=false;cancelAnimationFrame(frame);value?.removeEventListener('levelchange',update);value?.removeEventListener('chargingchange',update);n.connection?.removeEventListener('change',net);window.removeEventListener('online',net);window.removeEventListener('offline',net);};
  },[open,refresh,n]);
  useEffect(()=>()=>{if(timer.current!==undefined)clearTimeout(timer.current);},[]);
  const stopPress=()=>{if(timer.current!==undefined)clearTimeout(timer.current);timer.current=undefined;pressed.current=null;};
  const loadWeather=async()=>{
    if(weatherLoading)return;
    if(!navigator.geolocation){setWeatherError('Location is unavailable in this browser.');return;}
    setWeatherLoading(true);setWeatherError('');
    try{
      const pos=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,timeout:10000,maximumAge:600000}));
      // Round precisely once before transmission; do not retain the underlying coordinates.
      const url=new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude',pos.coords.latitude.toFixed(1));url.searchParams.set('longitude',pos.coords.longitude.toFixed(1));
      url.searchParams.set('current','temperature_2m,surface_pressure,relative_humidity_2m,wind_speed_10m,weather_code,is_day');
      const response=await fetch(url,{signal:AbortSignal.timeout(10000),cache:'no-store'});
      if(!response.ok)throw Error('Weather unavailable');
      const data=await response.json();
      const c=data.current as Conditions;
      if(!c||!Object.values(c).some(v=>typeof v==='number')||!Number.isFinite(c.temperature_2m)||!Number.isFinite(c.surface_pressure)||!Number.isFinite(c.relative_humidity_2m)||!Number.isFinite(c.wind_speed_10m))throw Error('Invalid weather data');
      setWeather(c);setWeatherAt(new Date());
    }catch{setWeatherError('Weather unavailable or location permission declined.');}
    finally{setWeatherLoading(false);}
  };
  return <>
    <button type="button" aria-label="System status" aria-expanded={open} aria-controls="aether-system-status"
      onPointerDown={e=>{handled.current=false;pressed.current={x:e.clientX,y:e.clientY};timer.current=window.setTimeout(()=>{handled.current=true;setOpen(v=>!v);},500);}}
      onPointerMove={e=>{if(pressed.current&&Math.hypot(e.clientX-pressed.current.x,e.clientY-pressed.current.y)>12)stopPress();}}
      onPointerUp={stopPress} onPointerCancel={stopPress} onPointerLeave={stopPress}
      onContextMenu={e=>e.preventDefault()}
      onClick={()=>{if(handled.current){handled.current=false;return;}setOpen(v=>!v);}}
      className="min-w-0 flex-1 min-h-[44px] inline-flex items-center gap-1.5 text-left px-3 rounded-full bg-surface-container-low/85 border border-outline-variant/60 text-on-surface active:scale-[0.99] select-none">
      <span className={'w-2 h-2 shrink-0 rounded-full '+(health.kind==='ok'?'bg-success':health.kind==='off'?'bg-outline':'bg-secondary')}/>
      <span className="font-mono text-mono-sm tabular-nums shrink-0">{now.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:false})}</span>
      <span className="font-mono text-mono-sm truncate">{streaming?'Streaming':offline?'Offline':'API '+health.label}</span>
      {weather&&<span aria-label={weatherLabel(weather)} className="inline-flex items-center gap-1 text-primary shrink-0"><Icon name={weatherIcon(weather)} className="text-title-md"/><span className="font-mono text-mono-sm">{Math.round(weather.temperature_2m)}°</span></span>}
      <Icon name={open?'expand_less':'expand_more'} className="text-body-md text-outline shrink-0 ml-auto"/>
    </button>
    {open&&<section id="aether-system-status" aria-label="System status details" className="order-last basis-full w-full min-w-0 rounded-xl border border-outline-variant/60 bg-surface/90 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2"><span className="font-title text-label-lg">System status</span><button type="button" aria-label="Refresh status" onClick={()=>setRefresh(x=>x+1)} className="min-h-[44px] min-w-[44px] rounded-full border border-outline-variant/50 flex items-center justify-center"><Icon name="refresh" className="text-body-md"/></button></div>
      <div className="font-mono text-mono-sm text-outline">{now.toLocaleDateString([], {weekday:'short',day:'numeric',month:'short',year:'numeric'})} · {health.detail}</div>
      <div className="grid grid-cols-2 gap-2">
        <Metric label="API round trip" value={health.ms===undefined?'—':health.ms+' ms'}/>
        <Metric label="Network" value={network}/>
        <Metric label="Battery" value={battery}/>
        <Metric label="RAM estimate" value={memory}/>
        <Metric label="Browser frame rate" value={fps}/>
        <Metric label="Logical CPU threads" value={n.hardwareConcurrency?String(n.hardwareConcurrency):'Not exposed'}/>
        <Metric label="Camera API" value={navigator.mediaDevices?.getUserMedia?'Available · permission untested':'Unavailable'}/>
        <Metric label="MCP relay" value={mcpCount === 0 ? "Disconnected" : String(mcpCount)+" connected"}/>
      </div>
      <div className="border-t border-outline-variant/40 pt-3">
        <div className="flex items-center justify-between gap-2 mb-2"><span className="font-title text-label-lg inline-flex items-center gap-1"><Icon name={weather?weatherIcon(weather):"cloud"}/>{weather?weatherLabel(weather):"Local weather"}</span><button type="button" disabled={weatherLoading} onClick={()=>void loadWeather()} className="min-h-[44px] px-3 rounded-full bg-surface-container-low border border-outline-variant/50 font-mono text-mono-sm disabled:opacity-50">{weatherLoading?'Loading…':weather?'Refresh weather':'Use approximate location'}</button></div>
        {weather?<><div className="grid grid-cols-2 gap-2"><Metric label="Temperature" value={Math.round(weather.temperature_2m)+' °C'}/><Metric label="Surface pressure (model)" value={Math.round(weather.surface_pressure)+' hPa'}/><Metric label="Humidity" value={Math.round(weather.relative_humidity_2m)+'%'}/><Metric label="Wind" value={Math.round(weather.wind_speed_10m)+' km/h'}/></div><p className="font-mono text-mono-sm text-outline mt-2">Open-Meteo · fetched {weatherAt?.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</p></>:<p className="font-mono text-mono-sm text-outline">Optional: sends rounded location (~11 km grid) to Open-Meteo on request.</p>}
        {weatherError&&<p role="alert" className="font-mono text-mono-sm text-secondary mt-2">{weatherError}</p>}
      </div>
      <p className="font-mono text-mono-sm text-outline">RAM is browser-reported capacity, not live usage. Frame rate is an Aether browser sample. Device-wide metrics require native Android integration.</p>
    </section>}
  </>;
}
