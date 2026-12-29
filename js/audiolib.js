// ── AUDIO LIBRARY (IndexedDB) ────────────────────────────────────────────────
// Uploaded alarm sounds and music tracks are stored on this device in IndexedDB.
//
// Two object stores:
//   meta  — small records { id, kind:'alarm'|'track', name, type, size, duration, addedAt }
//   blobs — { id, blob } — the audio file itself
//
// At startup only `meta` is read, so no audio data is loaded into memory.
// A file is read when it's needed: alarm sounds right after startup (so alarms
// ring instantly), music tracks on first play. Browsers keep stored blobs on
// disk; the object URL created from one is just a reference, so caching URLs
// for the session costs almost no RAM.

const AUDIO_DB_NAME = 'timewizard-audio';
const AUDIO_DB_VERSION = 1;

let _audioDB = null;            // IDBDatabase, or null if unavailable
let _audioDBFailed = false;     // true → fall back to in-memory (lost on refresh)
const _audioUrlCache = new Map(); // id -> object URL
let _persistAsked = false;

function _idbReq(req){
  return new Promise((res, rej)=>{ req.onsuccess=()=>res(req.result); req.onerror=()=>rej(req.error); });
}
function _idbTx(stores, mode, fn){
  return new Promise((res, rej)=>{
    const tx = _audioDB.transaction(stores, mode);
    let out;
    tx.oncomplete = ()=>res(out);
    tx.onerror = ()=>rej(tx.error);
    tx.onabort = ()=>rej(tx.error || new Error('Transaction aborted'));
    out = fn(tx);
  });
}

async function audioLibOpen(){
  if(_audioDB || _audioDBFailed) return _audioDB;
  if(!('indexedDB' in window)){ _audioDBFailed = true; return null; }
  try{
    _audioDB = await new Promise((res, rej)=>{
      const req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
      req.onupgradeneeded = ()=>{
        const db = req.result;
        if(!db.objectStoreNames.contains('meta'))  db.createObjectStore('meta',  { keyPath:'id' });
        if(!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath:'id' });
      };
      req.onsuccess = ()=>res(req.result);
      req.onerror = ()=>rej(req.error);
      req.onblocked = ()=>rej(new Error('Audio database is blocked by another tab'));
    });
  }catch(e){
    console.warn('[audiolib] IndexedDB unavailable, uploads will not persist', e);
    _audioDBFailed = true; _audioDB = null;
  }
  return _audioDB;
}
function audioLibPersistent(){ return !!_audioDB; }

async function audioLibListMeta(){
  if(!await audioLibOpen()) return [];
  return _idbTx(['meta'], 'readonly', tx=>{
    const r = tx.objectStore('meta').getAll(); let v=[]; r.onsuccess=()=>{ v=r.result; }; return { get value(){ return v; } };
  }).then(o=>o.value.sort((a,b)=>(a.addedAt||0)-(b.addedAt||0)));
}

function _newAudioId(kind){
  return (kind==='alarm' ? 'al_' : 'tr_') + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8);
}

// Stores a File. Returns its meta record. If IndexedDB is unavailable the file is
// kept in memory only and meta.temporary is true.
async function audioLibAdd(file, kind){
  const meta = { id:_newAudioId(kind), kind, name:file.name.replace(/\.[^.]+$/,''),
    type:file.type||'', size:file.size||0, duration:null, addedAt:Date.now() };
  if(await audioLibOpen()){
    try{
      await _idbTx(['meta','blobs'], 'readwrite', tx=>{
        tx.objectStore('meta').put(meta);
        tx.objectStore('blobs').put({ id:meta.id, blob:file });
      });
      _askPersistOnce();
      return meta;
    }catch(e){
      console.error('[audiolib] write failed', e);
      showToast(e && e.name==='QuotaExceededError'
        ? `"${meta.name}" could not be saved: storage is full. It will be lost on refresh.`
        : `"${meta.name}" could not be saved. It will be lost on refresh.`, 'error');
    }
  }
  meta.temporary = true;
  _audioUrlCache.set(meta.id, URL.createObjectURL(file));
  return meta;
}

async function audioLibUpdateMeta(id, patch){
  if(!_audioDB) return;
  try{
    await _idbTx(['meta'], 'readwrite', tx=>{
      const store = tx.objectStore('meta');
      const r = store.get(id);
      r.onsuccess = ()=>{ if(r.result) store.put({ ...r.result, ...patch }); };
    });
  }catch(e){ console.warn('[audiolib] meta update failed', e); }
}

async function audioLibDelete(ids){
  ids = [].concat(ids);
  ids.forEach(audioLibRevoke);
  if(!_audioDB || !ids.length) return;
  await _idbTx(['meta','blobs'], 'readwrite', tx=>{
    ids.forEach(id=>{ tx.objectStore('meta').delete(id); tx.objectStore('blobs').delete(id); });
  });
}

// Returns an object URL for the file (cached for the session), or null if missing.
async function audioLibUrl(id){
  if(_audioUrlCache.has(id)) return _audioUrlCache.get(id);
  if(!_audioDB) return null;
  const rec = await _idbTx(['blobs'], 'readonly', tx=>{
    const r = tx.objectStore('blobs').get(id); let v=null; r.onsuccess=()=>{ v=r.result; }; return { get value(){ return v; } };
  }).then(o=>o.value).catch(()=>null);
  if(!rec || !rec.blob) return null;
  const url = URL.createObjectURL(rec.blob);
  _audioUrlCache.set(id, url);
  return url;
}
function audioLibRevoke(id){
  const url = _audioUrlCache.get(id);
  if(url){ try{ URL.revokeObjectURL(url); }catch(e){} _audioUrlCache.delete(id); }
}

// Reads duration from a URL without keeping the element around.
function audioProbeDuration(url){
  return new Promise(res=>{
    const a = new Audio(); a.preload = 'metadata';
    const done = v=>{ a.removeAttribute('src'); try{ a.load(); }catch(e){} res(v); };
    a.addEventListener('loadedmetadata', ()=>done(isFinite(a.duration)?a.duration:null), {once:true});
    a.addEventListener('error', ()=>done(null), {once:true});
    a.src = url;
  });
}

async function _askPersistOnce(){
  if(_persistAsked || !navigator.storage || !navigator.storage.persist) return;
  _persistAsked = true;
  try{
    if(!(await navigator.storage.persisted())) await navigator.storage.persist();
  }catch(e){}
  if(typeof dataRefreshPersist==='function') dataRefreshPersist();
}

// ── Startup ─────────────────────────────────────────────────────────────────
// Reads metadata, fills _customSounds (ui.js) and _trackLib (music.js), and
// prepares alarm URLs. Called from main.js before saved state is applied, so
// playlists and timers can find their tracks and sounds.
async function audioLibInit(){
  const metas = await audioLibListMeta().catch(e=>{ console.error('[audiolib] list failed', e); return []; });
  metas.filter(m=>m.kind==='alarm').forEach(m=>
    _customSounds.push({ id:m.id, name:m.name, size:m.size, duration:m.duration, url:null }));
  metas.filter(m=>m.kind==='track').forEach(m=>
    _trackLib.push({ id:m.id, name:m.name, size:m.size, duration:m.duration, url:null }));
  // Alarms must ring without delay, so resolve their URLs now (no audio is read into memory)
  await Promise.all(_customSounds.map(async s=>{ s.url = await audioLibUrl(s.id); }));
  renderCustomSounds();
}

// ── Export / import / reset helpers (Phase 3) ───────────────────────────────
function _blobToBase64(blob){
  return new Promise((res, rej)=>{
    const r = new FileReader();
    r.onload = ()=>{ const s = String(r.result); res(s.slice(s.indexOf(',')+1)); };
    r.onerror = ()=>rej(r.error);
    r.readAsDataURL(blob);
  });
}
async function _base64ToBlob(b64, type){
  const res = await fetch(`data:${type||'application/octet-stream'};base64,${b64}`);
  return res.blob();
}

// Yields one { ...meta, data:<base64> } at a time, so only one file is encoded in memory at once.
async function* audioLibExportFiles(){
  const metas = await audioLibListMeta();
  for(const m of metas){
    const rec = await _idbTx(['blobs'], 'readonly', tx=>{
      const r = tx.objectStore('blobs').get(m.id); let v=null; r.onsuccess=()=>{ v=r.result; }; return { get value(){ return v; } };
    }).then(o=>o.value).catch(()=>null);
    if(!rec || !rec.blob) continue;
    yield { ...m, data: await _blobToBase64(rec.blob) };
  }
}

// Stores an exported file record, keeping its id. skipExisting: leave files that already exist.
async function audioLibImportFile(f, skipExisting){
  if(!f || !f.id || !f.data || (f.kind!=='alarm' && f.kind!=='track')) return false;
  if(!await audioLibOpen()) return false;
  if(skipExisting){
    const exists = await _idbTx(['meta'], 'readonly', tx=>{
      const r = tx.objectStore('meta').getKey(f.id); let v; r.onsuccess=()=>{ v=r.result; }; return { get value(){ return v; } };
    }).then(o=>o.value!==undefined);
    if(exists) return false;
  }
  const blob = await _base64ToBlob(f.data, f.type);
  const meta = { id:f.id, kind:f.kind, name:String(f.name||'Audio'), type:f.type||blob.type||'',
    size:blob.size, duration:Number.isFinite(f.duration)?f.duration:null, addedAt:f.addedAt||Date.now() };
  await _idbTx(['meta','blobs'], 'readwrite', tx=>{
    tx.objectStore('meta').put(meta);
    tx.objectStore('blobs').put({ id:meta.id, blob });
  });
  return true;
}

async function audioLibClearAll(){
  [..._audioUrlCache.keys()].forEach(audioLibRevoke);
  if(!await audioLibOpen()) return;
  await _idbTx(['meta','blobs'], 'readwrite', tx=>{ tx.objectStore('meta').clear(); tx.objectStore('blobs').clear(); });
}

// Re-reads the library into memory after an import changed it.
async function audioLibReloadMemory(){
  [..._audioUrlCache.keys()].forEach(audioLibRevoke);
  _customSounds.length = 0;
  _trackLib = [];
  await audioLibInit();
}

// Reset: removes the whole database.
async function audioLibDeleteDatabase(){
  [..._audioUrlCache.keys()].forEach(audioLibRevoke);
  if(_audioDB){ try{ _audioDB.close(); }catch(e){} _audioDB = null; }
  if(!('indexedDB' in window)) return;
  await new Promise(res=>{
    const r = indexedDB.deleteDatabase(AUDIO_DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = ()=>res();
  });
}
