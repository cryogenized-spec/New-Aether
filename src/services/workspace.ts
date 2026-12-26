import type { ArtifactItem, MemoryEntry, MemoryPreferences } from '../types';

export function retrieveMemory(entries: MemoryEntry[], prefs: MemoryPreferences, projectId: string, query: string, projectEnabled = true) {
  if (!prefs.enabled || !projectEnabled) return [];
  const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
  let used = 0;
  return entries.filter(e => e.enabled && (e.projectId===projectId || (e.projectId===null && prefs.includeGlobal)))
    .map(e=>({e,score:new Set((e.text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).filter(w=>words.has(w))).size}))
    .filter(x=>x.score>0).sort((a,b)=>b.score-a.score)
    .map(x=>x.e).filter(e=>{ if(used+e.text.length>2400)return false;used+=e.text.length;return true; });
}
function openFiles(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{const request=indexedDB.open('aether-artifact-files',1);request.onupgradeneeded=()=>request.result.createObjectStore('files');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
}
async function transact<T>(mode:IDBTransactionMode, run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await openFiles();
  return new Promise((resolve,reject)=>{const tx=db.transaction('files',mode);const request=run(tx.objectStore('files'));tx.oncomplete=()=>{db.close();resolve(request.result);};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||request.error);};});
}
export function removeArtifactFile(id:string){return transact('readwrite',s=>s.delete(id));}
export async function artifactBlob(item:ArtifactItem):Promise<Blob>{
  if(item.blobStored){const file=await transact<Blob|undefined>('readonly',s=>s.get(item.id));if(!file)throw Error('Original file is no longer stored on this device.');return file;}
  return new Blob([item.previewContent],{type:item.mimeType||'text/plain'});
}
export function isTextArtifact(item:ArtifactItem){return /^(text\/|application\/(json|xml|javascript))/.test(item.mimeType)||/\.(txt|md|csv|json|py|js|ts|html|xml|yaml|yml|log)$/i.test(item.filename);}
export async function storeArtifactFile(file:File, project:string, threadId:string):Promise<ArtifactItem>{
  const id=crypto.randomUUID();
  const mime=file.type||'application/octet-stream';
  const type:ArtifactItem['type']=mime==='image/gif'?'gif':mime.startsWith('image/')?'image':mime.startsWith('audio/')?'audio':/\.(py|js|ts|sh|rs|cpp)$/i.test(file.name)?'script':/\.(csv|xlsx|json|tsv)$/i.test(file.name)?'data':/\.(pdf|docx?|md|txt)$/i.test(file.name)||mime.startsWith('text/')?'doc':'file';
  const item:ArtifactItem={id,type,filename:file.name,threadId,project,createdAt:new Date().toLocaleString(),uri:'aether://artifacts/'+id,subtitle:'Local file · '+Math.ceil(file.size/1024)+' KB',previewContent:'',mimeType:mime,blobStored:true,size:file.size};
  if(isTextArtifact(item))item.previewContent=await file.slice(0,16384).text();
  await transact('readwrite',s=>s.put(file,id));
  return item;
}
export async function downloadArtifact(item:ArtifactItem){
  const blob=await artifactBlob(item);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=item.blobStored||isTextArtifact(item)?item.filename:item.filename+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
