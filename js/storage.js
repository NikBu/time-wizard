// ── STORAGE CORE ─────────────────────────────────────────────────────────────
// Each module registers its own slice of state with registerStore(). This file
// only collects the slices, versions them, saves them to localStorage, and
// applies them back on startup or import.
//
// Saved shape (schema v2):
//   { app:'timewizard', version:2, savedAt:<ISO>, <storeKey>: <slice>, ... }
//
// Loaded before every module script (see index.html), so modules can call
// registerStore() at top level.

const STORAGE_KEY        = 'timewizard-state-v2';
const STORAGE_BACKUP_KEY = 'timewizard-state-backup';
const LEGACY_SESSION_KEY = 'timewizard-session-v1';
const SCHEMA_VERSION     = 2;
const SAVE_DEBOUNCE_MS   = 500;
const SAVE_FALLBACK_MS   = 15000;

const _stores = [];

/**
 * Register a module's state slice.
 * @param {string} key        Top-level key in the saved object
 * @param {object} cfg
 * @param {() => any} cfg.save                Returns a JSON-safe snapshot
 * @param {(slice:any, ctx:object) => void} cfg.load  Applies a snapshot
 * @param {(slice:any, ctx:object) => void} [cfg.merge]  Adds a snapshot's items to current
 *        data (Merge import). Stores without merge keep their current state.
 * @param {number} [cfg.order=10]            Lower loads first (settings before data)
 */
function registerStore(key, cfg){
  if(_stores.some(s=>s.key===key)) throw new Error('Duplicate store: '+key);
  _stores.push({ key, save:cfg.save, load:cfg.load, merge:cfg.merge||null, order:cfg.order ?? 10 });
  _stores.sort((a,b)=>a.order-b.order);
}

function collectState(){
  const state = { app:'timewizard', version:SCHEMA_VERSION };
  for(const s of _stores){
    try{ state[s.key] = s.save(); }
    catch(e){ console.error('[storage] save failed for', s.key, e); }
  }
  return state;
}

// ctx.source: 'session' (startup restore) | 'import' (file)
// ctx.savedAt: ms timestamp of when the state was written
function applyState(state, ctx){
  const errors = [];
  for(const s of _stores){
    if(state[s.key] === undefined) continue;
    try{ s.load(state[s.key], ctx); }
    catch(e){ console.error('[storage] load failed for', s.key, e); errors.push(s.key); }
  }
  return errors;
}

// Merge import: ctx.summary collects human-readable counts ('2 timers', ...)
function mergeState(state, ctx){
  const errors = [];
  for(const s of _stores){
    if(!s.merge || state[s.key] === undefined) continue;
    try{ s.merge(state[s.key], ctx); }
    catch(e){ console.error('[storage] merge failed for', s.key, e); errors.push(s.key); }
  }
  return errors;
}
function _plural(n, word){ return `${n} ${word}${n===1?'':'s'}`; }

// ── Migrations ───────────────────────────────────────────────────────────────
// Every saved or exported object passes through here before applyState().
function migrateState(data){
  if(!data || typeof data !== 'object') throw new Error('Not a TimeWizard file');
  const v = Number(data.version) || 1;
  if(v > SCHEMA_VERSION) throw new Error('This file is from a newer version of TimeWizard');
  if(v === 1) data = _migrateV1toV2(data);
  return data;
}

// v1 = old export/session format: { version:1, timers:[], lists, activeList, totalPts, settings:{theme,mode,archEnabled} }
function _migrateV1toV2(d){
  const out = { app:'timewizard', version:2, savedAt:d.exportedAt || null };
  if(Array.isArray(d.timers)){
    out.timers = { items: d.timers.map(t=>({
      name:t.name, tot:t.tot, orig:t.tot, rem:t.tot, sound:t.sound, rep:t.rep,
      vol:t.vol, boost:t.boost, running:false, reps:0, capToMax:true,
    })) };
  }
  if(Array.isArray(d.lists)){
    out.checklists = { lists:d.lists, activeList:d.activeList, totalPts:d.totalPts };
  }
  if(d.settings){
    out.theme = { id:d.settings.theme, mode:d.settings.mode };
    if(typeof d.settings.archEnabled === 'boolean') out.companion = { enabled:d.settings.archEnabled };
  }
  return out;
}

// ── Saving ───────────────────────────────────────────────────────────────────
let _storageReady = false;     // false until startup load finished — prevents saving the seed state over real data
let _saveTimer = null;
let _lastSavedBody = null;     // JSON of the last write, minus savedAt — skips identical writes
let _lastSavedAt = null;
let _saveErrorShown = false;

function storageMarkDirty(){
  if(!_storageReady) return;
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(storageSaveNow, SAVE_DEBOUNCE_MS);
}

function storageSaveNow(){
  if(!_storageReady) return false;
  clearTimeout(_saveTimer); _saveTimer = null;
  const state = collectState();
  const body = JSON.stringify(state);
  if(body === _lastSavedBody) return true;
  try{
    state.savedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    _lastSavedBody = body;
    _lastSavedAt = Date.now();
    _saveErrorShown = false;
    if(typeof dataOnSaved === 'function') dataOnSaved(_lastSavedAt);
    return true;
  }catch(e){
    console.error('[storage] write failed', e);
    if(!_saveErrorShown){
      _saveErrorShown = true;
      showToast(e && e.name === 'QuotaExceededError'
        ? 'Could not save: browser storage is full.'
        : 'Could not save your data in this browser.', 'error');
    }
    return false;
  }
}
function storageLastSavedAt(){ return _lastSavedAt; }

// ── Loading ──────────────────────────────────────────────────────────────────
// Returns true if saved data existed and was applied.
function storageLoad(){
  let raw = null, fromLegacy = false;
  try{
    raw = localStorage.getItem(STORAGE_KEY);
    if(!raw){ raw = localStorage.getItem(LEGACY_SESSION_KEY); fromLegacy = !!raw; }
  }catch(e){ console.warn('[storage] localStorage unavailable', e); return false; }
  if(!raw) return false;

  let state;
  try{
    state = migrateState(JSON.parse(raw));
  }catch(e){
    console.error('[storage] saved data unreadable', e);
    _keepBackup(raw);
    showToast('Saved data could not be loaded. A backup copy was kept and the app started fresh.', 'error');
    return false;
  }
  const savedAt = state.savedAt ? Date.parse(state.savedAt) : Date.now();
  const errors = applyState(state, { source:'session', savedAt: Number.isFinite(savedAt) ? savedAt : Date.now() });
  if(errors.length){
    _keepBackup(raw);
    showToast(`Some data could not be restored (${errors.join(', ')}). A backup copy was kept.`, 'error');
  }
  if(fromLegacy){ try{ localStorage.removeItem(LEGACY_SESSION_KEY); }catch(e){} }
  _lastSavedAt = Number.isFinite(savedAt) ? savedAt : null;
  return true;
}

function _keepBackup(raw){
  try{ localStorage.setItem(STORAGE_BACKUP_KEY, JSON.stringify({ keptAt:new Date().toISOString(), raw })); }catch(e){}
}

// Call once at the end of startup. Enables saving and attaches triggers.
function storageStart(){
  _storageReady = true;
  // Any user interaction may change state; the debounce + identical-write check keep this cheap.
  ['input','change','click','pointerup','keyup','drop','dragend'].forEach(ev=>
    document.addEventListener(ev, storageMarkDirty, { capture:true, passive:true }));
  // Most important on phones: tabs are often killed without an unload event.
  document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='hidden') storageSaveNow(); });
  window.addEventListener('pagehide', storageSaveNow);
  window.addEventListener('beforeunload', storageSaveNow);
  // Fallback for changes not caused by input (timer completions, companion stats).
  setInterval(storageSaveNow, SAVE_FALLBACK_MS);
  storageSaveNow();
}

// ── EXPORT / IMPORT (schema v2; reads v1 files) ──────────────────────────────
// Export file = the saved snapshot + exportedAt, plus optional
// audioFiles: [{ id, kind, name, type, size, duration, addedAt, data:<base64> }].
let _exportBusy = false;
async function exportData(opts){
  const includeAudio = !!(opts && opts.includeAudio);
  if(_exportBusy) return;
  _exportBusy = true;
  try{
    const data = collectState();
    data.exportedAt = new Date().toISOString();
    let parts, count = 0;
    if(includeAudio){
      showToast('Preparing backup with audio…');
      // Built as Blob parts, so the whole file never exists as one huge string
      const head = JSON.stringify(data);
      parts = [head.slice(0,-1), ',"audioFiles":['];
      for await (const f of audioLibExportFiles()){
        parts.push((count ? ',' : '') + JSON.stringify(f));
        count++;
      }
      parts.push(']}');
    } else {
      parts = [JSON.stringify(data, null, 2)];
    }
    const blob = new Blob(parts, {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'timewizard-backup-' + new Date().toISOString().slice(0,10) + (includeAudio ? '-with-audio' : '') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    showToast(includeAudio ? `Backup exported with ${_plural(count,'audio file')}.` : 'Backup exported.', 'success');
  }catch(e){ console.error(e); showToast('Export failed.','error'); }
  finally{ _exportBusy = false; }
}

let _pendingImportMode = 'replace';
function handleImport(input){
  const file = input.files[0]; if(!file) return;
  const mode = _pendingImportMode; _pendingImportMode = 'replace';
  if(file.size > 5*1024*1024) showToast('Reading backup…');
  const reader = new FileReader();
  reader.onload = async e => {
    try{
      await applyImportedState(JSON.parse(e.target.result), mode);
    }catch(err){
      console.error(err); showToast('Import failed: ' + (err.message || 'invalid file'),'error');
    }
    input.value = '';
  };
  reader.readAsText(file);
}

// mode: 'replace' (default) | 'merge'
async function applyImportedState(data, mode){
  mode = mode==='merge' ? 'merge' : 'replace';
  const audioFiles = Array.isArray(data && data.audioFiles) ? data.audioFiles : null;
  const state = migrateState(data);
  const ctx = { source:'import', mode, summary:[], savedAt: Date.parse(state.savedAt || state.exportedAt) || Date.now() };

  // Audio first, so playlists and timers can find their files.
  // Replace swaps the library only when the file contains audio; otherwise current audio is kept.
  let audioAdded = 0;
  if(audioFiles){
    if(mode==='replace'){ if(typeof stopMusic==='function') stopMusic(); await audioLibClearAll(); }
    for(const f of audioFiles){
      try{ if(await audioLibImportFile(f, mode==='merge')) audioAdded++; }
      catch(e){ console.error('[storage] audio import failed', f && f.name, e); }
    }
    await audioLibReloadMemory();
  }

  const errors = mode==='merge' ? mergeState(state, ctx) : applyState(state, ctx);
  storageSaveNow();
  if(typeof dataRefreshAll==='function') dataRefreshAll();

  if(audioAdded) ctx.summary.push(_plural(audioAdded, 'audio file'));
  if(errors.length) showToast(`Imported, but some parts failed: ${errors.join(', ')}`, 'error');
  else if(mode==='merge') showToast(ctx.summary.length ? `Merged: ${ctx.summary.join(', ')}.` : 'Nothing new to merge.', 'success');
  else showToast(audioAdded ? `Backup imported with ${_plural(audioAdded,'audio file')}.` : 'Backup imported.', 'success');
}

// ── RESET ────────────────────────────────────────────────────────────────────
// Deletes everything saved on this device and reloads into a first-visit state.
async function storageResetAll(){
  _storageReady = false;            // stop autosave, including the unload save
  clearTimeout(_saveTimer);
  try{
    [STORAGE_KEY, STORAGE_BACKUP_KEY, LEGACY_SESSION_KEY].forEach(k=>localStorage.removeItem(k));
  }catch(e){}
  await audioLibDeleteDatabase();
  location.reload();
}

// Hotkey: Ctrl/Cmd+S to export
window.addEventListener('keydown', e => {
  const isMac = navigator.platform.toUpperCase().includes('MAC');
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if(!mod) return;
  if(e.key.toLowerCase() === 's'){ e.preventDefault(); exportData(); }
});
