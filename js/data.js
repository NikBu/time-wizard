// ── DATA & STORAGE TAB ─────────────────────────────────────────────────────
// UI shell for data management. Storage logic itself lives in storage.js and
// will be expanded in Phase 1 (autosave/restore), Phase 2 (audio in IndexedDB)
// and Phase 3 (export/import v2, merge, reset).

// Settings owned by the Data tab. Loaded first (order 0) so other stores can read them.
const dataSettings = {
  resumeTimers: true,   // resume running timers after reload (off = restore paused)
};
function dataSetSetting(key, value){
  if(!(key in dataSettings)) return;
  dataSettings[key] = value;
  storageMarkDirty();
}
registerStore('settings', {
  order: 0,
  save(){ return { ...dataSettings }; },
  load(d){
    if(typeof d.resumeTimers==='boolean') dataSettings.resumeTimers = d.resumeTimers;
    const cb=document.getElementById('dataResumeTimers'); if(cb) cb.checked = dataSettings.resumeTimers;
  },
});

// "Last saved" indicator — called by storage.js after each successful write
let _dataSavedTick = null;
function dataOnSaved(ts){
  _dataRenderSaved(ts);
  if(!_dataSavedTick) _dataSavedTick = setInterval(()=>_dataRenderSaved(storageLastSavedAt()), 30000);
}
function _dataRenderSaved(ts){
  const el=document.getElementById('dataLastSaved'); if(!el || !ts) return;
  const s = Math.round((Date.now()-ts)/1000);
  el.textContent = s < 45 ? 'Saved just now'
    : s < 3600 ? `Saved ${Math.round(s/60)} min ago`
    : 'Saved at ' + new Date(ts).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
  el.title = new Date(ts).toLocaleString();
}

function _fmtBytes(n){
  if(!Number.isFinite(n)) return '—';
  const u=['B','KB','MB','GB','TB']; let i=0;
  while(n>=1024 && i<u.length-1){ n/=1024; i++; }
  return (i===0 ? n : n.toFixed(n<10?1:0)) + ' ' + u[i];
}

async function dataRefreshUsage(){
  const txt=document.getElementById('dataUsageText'), fill=document.getElementById('dataUsageFill');
  if(!navigator.storage || !navigator.storage.estimate){
    if(txt) txt.textContent='Storage details are not available in this browser.';
    return;
  }
  try{
    const { usage=0, quota=0 } = await navigator.storage.estimate();
    const pct = quota ? Math.min(100, usage/quota*100) : 0;
    if(fill) fill.style.width = Math.max(pct, usage>0 ? 1 : 0).toFixed(2)+'%';
    if(txt) txt.textContent = `${_fmtBytes(usage)} used of about ${_fmtBytes(quota)} available to this site`;
  }catch(e){ if(txt) txt.textContent='Could not read storage usage.'; }
}

async function dataRefreshPersist(){
  const txt=document.getElementById('dataPersistText'), btn=document.getElementById('dataPersistBtn');
  if(!navigator.storage || !navigator.storage.persisted){
    if(txt) txt.textContent='Not supported in this browser.'; if(btn) btn.disabled=true; return;
  }
  const on = await navigator.storage.persisted().catch(()=>false);
  if(txt) txt.textContent = on
    ? 'On: the browser won\'t clear this data automatically.'
    : 'Off: the browser may clear data if the device runs low on space.';
  if(btn){ btn.disabled = on; btn.textContent = on ? 'Granted' : 'Request'; }
}
async function dataRequestPersist(){
  if(!navigator.storage || !navigator.storage.persist) return;
  const ok = await navigator.storage.persist().catch(()=>false);
  showToast(ok ? 'Permanent storage granted.' : 'The browser declined for now. It may allow it after more use or once the app is installed.', ok?'success':'info');
  dataRefreshPersist();
}

function dataRefreshAudioStats(){
  const set=(id,v)=>{ const el=document.getElementById(id); if(el) el.textContent=v; };
  const sum=arr=>arr.reduce((n,x)=>n+(x.size||0),0);
  set('dataAlarmCount', _customSounds.length); set('dataAlarmSize', _fmtBytes(sum(_customSounds)));
  set('dataTrackCount', _trackLib.length);     set('dataTrackSize', _fmtBytes(sum(_trackLib)));
  const dis=(id,v)=>{ const el=document.getElementById(id); if(el) el.disabled=v; };
  dis('dataDelAlarms', !_customSounds.length); dis('dataDelTracks', !_trackLib.length);
  dis('dataDelAll', !_customSounds.length && !_trackLib.length);
  if(!audioLibPersistent()) set('dataAudioDesc', 'This browser does not allow storing audio here, so uploads are lost on refresh.');
  // Export callout: estimated extra size (base64 adds about a third)
  const files = _customSounds.length + _trackLib.length;
  const cb = document.getElementById('dataExportAudio');
  if(cb){ cb.disabled = !files; if(!files) cb.checked = false; }
  set('dataAudioNote', files
    ? `Adds about ${_fmtBytes((sum(_customSounds)+sum(_trackLib))*4/3)} (${files} file${files>1?'s':''}).`
    : 'No uploaded audio yet.');
}

function dataDeleteAudio(kind){
  const sum=arr=>arr.reduce((n,x)=>n+(x.size||0),0);
  const alarms = kind!=='track' ? _customSounds.map(s=>s.id) : [];
  const tracks = kind!=='alarm' ? _trackLib.map(t=>t.id) : [];
  if(!alarms.length && !tracks.length) return;
  const parts = [];
  if(alarms.length) parts.push(`${alarms.length} alarm sound${alarms.length>1?'s':''}`);
  if(tracks.length) parts.push(`${tracks.length} music track${tracks.length>1?'s':''}`);
  const bytes = (alarms.length?sum(_customSounds):0) + (tracks.length?sum(_trackLib):0);
  const extra = alarms.length ? ' Timers using these sounds will switch to the Bell.' : '';
  askConfirm(`${parts.join(' and ')} (${_fmtBytes(bytes)}) will be deleted from this device.${extra}`,
    'Delete audio?', 'Delete', async ok=>{
      if(!ok) return;
      let n = 0;
      if(alarms.length) n += await deleteCustomSounds(alarms);
      if(tracks.length) n += await deleteTracks(tracks);
      if(n) showToast(`Deleted ${n} file${n>1?'s':''}.`, 'success');
      dataRefreshAll();
    });
}

function dataExport(){
  exportData({ includeAudio: !!document.getElementById('dataExportAudio')?.checked });
}
// Also used by the header import button (uses the mode selected on this tab, Replace by default)
function dataImport(){
  const mode = document.querySelector('input[name="dataImportMode"]:checked')?.value || 'replace';
  const pick = ()=>{ _pendingImportMode = mode; document.getElementById('importFile').click(); };
  if(mode==='merge') return pick();
  askConfirm('Your timers, lists, rewards, playlists and settings will be replaced by the file. Your audio library is replaced only if the file includes audio.',
    'Replace current data?', 'Choose file', ok=>{ if(ok) pick(); });
}

function dataReset(){
  const files = _customSounds.length + _trackLib.length;
  askConfirm(`Everything TimeWizard saved on this device will be deleted: timers, lists, rewards, settings${files?` and ${files} audio file${files>1?'s':''}`:''}. This can't be undone.`,
    'Reset all data?', 'Reset everything', ok=>{ if(ok) storageResetAll(); });
}

function dataRefreshAll(){ dataRefreshUsage(); dataRefreshPersist(); dataRefreshAudioStats(); _dataRenderSaved(storageLastSavedAt()); }

// Refresh whenever the Data tab is opened
document.querySelector('.tab-btn[data-tab="data"]')?.addEventListener('click', dataRefreshAll);
