import { useEffect,useRef,useState } from 'react';
import type { InlineBannerState,ChatMessage } from '../types';
import { Icon } from './Icon';
import { InlineErrorBanner } from './InlineErrorBanner';
export function NotificationPanel({banner,offline,errors=[],onDismiss,onOpenLockbox}:{banner:InlineBannerState|null;offline:boolean;errors?:ChatMessage[];onDismiss:()=>void;onOpenLockbox:()=>void}){
 const [open,setOpen]=useState(false);
 const [dismissed,setDismissed]=useState<string[]>([]);
 const ref=useRef<HTMLDivElement>(null);
 const notices=errors.filter(m=>m.isError&&!dismissed.includes(m.id)&&m.content!==banner?.message);
 const count=Number(!!banner)+Number(offline)+notices.length;
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[open]);
 return <div ref={ref} className="relative shrink-0">
 <button type="button" aria-label="Notifications" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="relative min-w-[44px] min-h-[44px] rounded-full border border-outline-variant/60 bg-surface/80 inline-flex justify-center items-center"><Icon name="notifications_active" className="text-title-md"/>{count>0&&<span className="absolute top-0.5 right-0.5 rounded-full min-w-4 h-4 text-[10px] px-0.5 bg-error text-obsidian font-semibold">{Math.min(count,99)}</span>}</button>
 {open&&<section role="region" aria-label="Notification panel" className="absolute right-0 top-full mt-2 z-50 w-[min(320px,calc(100vw-28px))] max-h-[60dvh] overflow-auto bg-surface border border-outline-variant rounded-xl shadow-2xl p-3 flex flex-col gap-2"><div className="flex items-center justify-between"><h2 className="font-title text-title-md">Notifications</h2><button aria-label="Close notifications" onClick={()=>setOpen(false)} className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center"><Icon name="close" className="text-title-md"/></button></div>
 {offline&&<InlineErrorBanner banner={null} isOffline onDismiss={()=>{}} onOpenLockbox={onOpenLockbox}/>}
 {banner&&<InlineErrorBanner banner={banner} isOffline={false} onDismiss={()=>{setDismissed(prev=>[...prev,...errors.filter(m=>m.content===banner.message).map(m=>m.id)]);onDismiss();}} onOpenLockbox={()=>{setOpen(false);onOpenLockbox();}}/>}
 {notices.map(m=><InlineErrorBanner key={m.id} banner={{message:m.content,code:m.errorCode??'upstream'}} isOffline={false} onDismiss={()=>setDismissed(prev=>[...prev,m.id])} onOpenLockbox={()=>{setOpen(false);onOpenLockbox();}}/>)}
 {!count&&<p className="text-outline font-body text-body-sm">No notifications.</p>}</section>}
 </div>;
}
