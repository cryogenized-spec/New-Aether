import { readdir, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
async function files(dir) {
  return (await Promise.all((await readdir(dir,{withFileTypes:true})).map(d=>d.isDirectory()?files(join(dir,d.name)):[join(dir,d.name)]))).flat();
}
// Bundle executable OCR assets locally; no remote worker scripts or language downloads.
await mkdir('dist/ocr', { recursive: true });
for (const [source, name] of [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
]) await copyFile(source, 'dist/ocr/' + name);
// Tesseract.js 7.0.0 initializes custom Lang objects with l.data instead of l.code.
// Correct the exact upstream worker expression so locally provided bytes initialize "eng".
const workerFile = 'dist/ocr/worker.min.js';
const workerText = await readFile(workerFile, 'utf8');
const wrongLanguage = 'return"string"==typeof t?t:t.data})).join("+"),c="initializing api"';
const rightLanguage = 'return"string"==typeof t?t:t.code})).join("+"),c="initializing api"';
if (workerText.split(wrongLanguage).length !== 2) throw new Error('OCR worker version changed; review custom-language compatibility patch');
await writeFile(workerFile, workerText.replace(wrongLanguage, rightLanguage));

const entries = {};
for (const f of (await files('dist')).sort()) {
  if (f.endsWith('/sw.js') || f.endsWith('.map') || f.endsWith('/_headers')) continue;
  entries['/'+f.slice(5)] = createHash('sha256').update(await readFile(f)).digest('hex').slice(0,20);
}
const version=createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0,16);
await writeFile('dist/sw.js', 
  'const VERSION='+JSON.stringify(version)+', FILES='+JSON.stringify(entries)+';\n'+
  'const CACHE="aether-content-v1", key=(p)=>new Request(new URL(p+"?aether-rev="+FILES[p],self.location.origin));\n'+
  'self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(CACHE); await Promise.all(Object.keys(FILES).map(async p=>{if(await c.match(key(p)))return;const r=await fetch(p,{cache:"reload"});if(!r.ok)throw Error("Precache "+p);await c.put(key(p),r);}));})()));\n'+
  'self.addEventListener("activate",e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);const keep=new Set(Object.keys(FILES).map(p=>key(p).url));for(const r of await c.keys())if(!keep.has(r.url))await c.delete(r);await self.clients.claim();})()));\n'+
  'self.addEventListener("fetch",e=>{const r=e.request,u=new URL(r.url);if(r.method!=="GET"||u.origin!==self.location.origin||u.pathname.startsWith("/api/"))return;const p=r.mode==="navigate"?"/index.html":u.pathname;if(!(p in FILES))return;e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(key(p))||fetch(r);})());});\n');
console.log('PWA revision',version,Object.keys(entries).length,'assets');
