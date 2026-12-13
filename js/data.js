// ── DATA & STORAGE TAB ─────────────────────────────────────────────────────
// UI shell for data management. Storage logic itself lives in storage.js and
// will be expanded in Phase 1 (autosave/restore), Phase 2 (audio in IndexedDB)
// and Phase 3 (export/import v2, merge, reset).

// Settings owned by the Data tab. Persisted once Phase 1 storage lands.
const dataSettings = {
  resumeTimers: true,   // resume running timers after reload (off = restore paused)
};
function dataSetSetting(key, value){
  if(!(key in dataSettings)) return;
  dataSettings[key] = value;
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
  const a=document.getElementById('dataAlarmCount'), t=document.getElementById('dataTrackCount');
  if(a) a.textContent = (typeof _customSounds!=='undefined' ? _customSounds.length : 0);
  if(t) t.textContent = (typeof _trackLib!=='undefined' ? _trackLib.length : 0);
}

// Export / import currently delegate to the existing v1 functions in storage.js
function dataExport(){ exportData(); }
function dataImport(){
  const mode = document.querySelector('input[name="dataImportMode"]:checked')?.value || 'replace';
  if(mode==='replace'){
    askConfirm('Importing will replace your current timers, lists and settings with the contents of the file.', 'Replace current data?', 'Choose file', ok=>{
      if(ok) document.getElementById('importFile').click();
    });
  }
}

function dataRefreshAll(){ dataRefreshUsage(); dataRefreshPersist(); dataRefreshAudioStats(); }

// Refresh whenever the Data tab is opened
document.querySelector('.tab-btn[data-tab="data"]')?.addEventListener('click', dataRefreshAll);
