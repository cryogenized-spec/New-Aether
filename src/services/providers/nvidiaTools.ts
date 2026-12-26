export const NVIDIA_TOOLS=[
 {type:'function',function:{name:'get_current_time',description:'Return current time in an IANA time zone (default UTC).',parameters:{type:'object',properties:{timezone:{type:'string'}},additionalProperties:false}}},
 {type:'function',function:{name:'get_weather',description:'Fetch current weather, model surface pressure, humidity and wind for a city explicitly named by the user. Ask if no city supplied. Does not read device location.',parameters:{type:'object',properties:{city:{type:'string'},country_code:{type:'string',description:'Optional ISO alpha-2 country code'}},required:['city'],additionalProperties:false}}},
];
export async function runNvidiaTool(name:string,args:Record<string,unknown>,signal:AbortSignal):Promise<string>{
 if(name==='get_current_time'){
  try{const timezone=typeof args.timezone==='string'?args.timezone:'UTC';return JSON.stringify({timezone,time:new Intl.DateTimeFormat('en-GB',{timeZone:timezone,dateStyle:'full',timeStyle:'long'}).format(new Date())});}catch{return JSON.stringify({error:'Invalid IANA time zone'});}
 }
 if(name!=='get_weather')return JSON.stringify({error:'Tool not available'});
 if(typeof args.city!=='string'||!args.city.trim()||args.city.length>100)return JSON.stringify({error:'A city name is required'});
 try{
  const lookup=new URL('https://geocoding-api.open-meteo.com/v1/search');lookup.searchParams.set('name',args.city);lookup.searchParams.set('count','5');lookup.searchParams.set('language','en');
  if(typeof args.country_code==='string'&&/^[A-Za-z]{2}$/.test(args.country_code))lookup.searchParams.set('countryCode',args.country_code.toUpperCase());
  const limit=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
  const geo=await fetch(lookup,{signal:limit,redirect:'error'});if(!geo.ok)throw Error();const locations=(await geo.json()).results;if(!Array.isArray(locations)||!locations.length)return JSON.stringify({error:'City not found'});
  const match=locations[0];if(!Number.isFinite(match.latitude)||!Number.isFinite(match.longitude))throw Error();
  const url=new URL('https://api.open-meteo.com/v1/forecast');url.searchParams.set('latitude',match.latitude.toFixed(1));url.searchParams.set('longitude',match.longitude.toFixed(1));url.searchParams.set('current','temperature_2m,surface_pressure,relative_humidity_2m,wind_speed_10m,weather_code,is_day');
  const response=await fetch(url,{signal:limit,redirect:'error'});if(!response.ok)throw Error();const data=await response.json();
  return JSON.stringify({location:[match.name,match.admin1,match.country].filter(Boolean).join(', '),current:data.current,units:data.current_units,source:'Open-Meteo weather model; not a phone barometer'});
 }catch{return JSON.stringify({error:'Weather service unavailable or timed out'});}
}
