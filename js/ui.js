// ── CONFIRM HELPER ─────────────────────────────────
let _confirmCb = null;
function askConfirm(msg, title, okLabel, cb){
  document.getElementById('confirmMsg').textContent = msg;
  document.getElementById('confirmTitle').textContent = title || 'Confirm';
  document.getElementById('confirmOkBtn').textContent = okLabel || 'Delete';
  document.getElementById('confirmModal').classList.remove('hidden');
  _confirmCb = cb;
}
function confirmResolve(ok){
  document.getElementById('confirmModal').classList.add('hidden');
  if(_confirmCb) _confirmCb(ok);
  _confirmCb = null;
}

// ── TOAST ─────────────────────────────────────────
function showToast(msg, type='info'){
  const c=document.getElementById('toastContainer');
  const t=document.createElement('div'); t.className='toast';
  const icons={success:'✅',error:'❌',info:'ℹ️'};
  t.innerHTML=`<span>${icons[type]||'ℹ️'}</span><span>${msg}</span>`;
  c.appendChild(t);
  setTimeout(()=>{ t.classList.add('removing'); t.addEventListener('animationend',()=>t.remove()); },3500);
}

function closeModal(id){ document.getElementById(id).classList.add('hidden'); }
function stepNum(id,d){ const el=document.getElementById(id); if(!el) return; const v=parseFloat(el.value)||0; el.value=Math.max(parseFloat(el.min)||0,v+d*(parseFloat(el.step)||1)); el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }

// ── SOUND LIBRARY ─────────────────────────────────
const SOUNDS = [
  {id:'bell',     label:'Low Bell',       emoji:'🔔'},
  {id:'trombone', label:'Trombone Tune',  emoji:'🎺'},
  {id:'harp',     label:'Harp',           emoji:'🎵'},
  {id:'chime',    label:'Chime',          emoji:'🎶'},
  {id:'drum',     label:'Deep Drum',      emoji:'🥁'},
  {id:'bounce',   label:'Bounce',         emoji:'🎷'},
];

let _sndPlaying = null;

function renderSoundGrid(){
  const grid = document.getElementById('soundPreviewGrid');
  if(!grid) return;
  grid.innerHTML = SOUNDS.map(s=>`
    <button class="snd-btn" id="snd_${s.id}" onclick="previewSound('${s.id}')">
      <span class="snd-icon">${s.emoji}</span>
      <span>${s.label}</span>
    </button>
  `).join('');
}

function previewSound(id){
  if(_sndPlaying===id){
    _sndPlaying=null;
    document.querySelectorAll('.snd-btn').forEach(b=>b.classList.remove('playing'));
    return;
  }
  document.querySelectorAll('.snd-btn').forEach(b=>b.classList.remove('playing'));
  const btn=document.getElementById('snd_'+id);
  if(btn) btn.classList.add('playing');
  _sndPlaying=id;
  playSound(id);
  // Deep Drum is ~2.2s; others are shorter — use 3s as safe ceiling
  setTimeout(()=>{
    if(_sndPlaying===id){
      _sndPlaying=null;
      if(btn) btn.classList.remove('playing');
    }
  },3000);
}

// ── CUSTOM SOUND UPLOAD ────────────────────────────
// Uploaded alarm sounds: { id, name, size, duration, url }. Stored in IndexedDB
// by audiolib.js; timers reference them by id (sound value = id, e.g. 'al_...').
const _customSounds = [];
let _previewAudio = null; // active preview Audio element

function _customSoundById(id){ return _customSounds.find(s=>s.id===id) || null; }

async function _addCustomFiles(files){
  if(!files || !files.length) return;
  const picked = Array.from(files).filter(file =>
    file.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a)$/i.test(file.name));
  let added = 0;
  for(const file of picked){
    const meta = await audioLibAdd(file, 'alarm');
    const tmpUrl = URL.createObjectURL(file);
    const duration = await audioProbeDuration(tmpUrl);
    URL.revokeObjectURL(tmpUrl);
    if(duration!=null){ meta.duration = duration; audioLibUpdateMeta(meta.id, { duration }); }
    _customSounds.push({ id:meta.id, name:meta.name, size:meta.size, duration, url: await audioLibUrl(meta.id) });
    added++;
  }
  if(added){ renderCustomSounds(); renderTimers(); storageMarkDirty(); if(typeof dataRefreshAll==='function') dataRefreshAll(); }
  if(added===1) showToast(`Sound added!`);
  else if(added>1) showToast(`${added} sounds added!`);
}

function handleCustomSoundUpload(input){
  _addCustomFiles(input.files);
  input.value = '';
}

// Drag-and-drop on the upload zone
function soundDragOver(e){
  e.preventDefault();
  const zone = document.getElementById('customSoundDropZone');
  if(zone) zone.classList.add('drag-over');
}
function soundDragLeave(e){
  const zone = document.getElementById('customSoundDropZone');
  if(zone) zone.classList.remove('drag-over');
}
function soundDrop(e){
  e.preventDefault();
  const zone = document.getElementById('customSoundDropZone');
  if(zone) zone.classList.remove('drag-over');
  _addCustomFiles(e.dataTransfer.files);
}

function renderCustomSounds(){
  const list=document.getElementById('customSoundsList');
  if(list){
    list.innerHTML=_customSounds.map(s=>`
    <div class="custom-snd-row">
      <span class="snd-icon">🎵</span>
      <span class="snd-name">${s.name.replace(/</g,'&lt;')}</span>
      <span style="font-size:var(--text-xs);color:var(--color-text-faint);flex-shrink:0;min-width:36px;text-align:right;">${s.duration?fmtDuration(s.duration):'—'}</span>
      <button class="btn btn-ghost btn-sm" id="csprev_${s.id}" onclick="toggleCustomPreview('${s.id}')" title="Preview">▶</button>
      <button class="btn btn-ghost btn-sm" onclick="useCustomSound('${s.id}')" title="Use as alarm">Use</button>
      <button class="btn btn-ghost btn-sm" onclick="removeCustomSound('${s.id}')" title="Delete from device">✕</button>
    </div>
  `).join('');
  }
  // Sync timer sound select (new-timer form)
  const sel=document.getElementById('timerSound');
  if(sel){
    const cur = sel.value;
    [...sel.options].filter(o=>o.dataset.custom).forEach(o=>o.remove());
    _customSounds.forEach(s=>{
      const opt=document.createElement('option'); opt.value=s.id; opt.dataset.custom='1'; opt.textContent='🎧 '+s.name; sel.appendChild(opt);
    });
    if([...sel.options].some(o=>o.value===cur)) sel.value = cur;
  }
}

function fmtDuration(sec){
  sec=Math.round(sec);
  const m=Math.floor(sec/60), s=sec%60;
  return m>0?`${m}:${String(s).padStart(2,'0')}`:`0:${String(s).padStart(2,'0')}`;
}

function _stopCustomPreview(){
  if(!_previewAudio) return null;
  const id = _previewAudio._csId;
  _previewAudio.pause(); _previewAudio.removeAttribute('src');
  _previewAudio = null;
  document.querySelectorAll('[id^="csprev_"]').forEach(b=>{ b.textContent='▶'; b.classList.remove('playing'); });
  return id;
}
async function toggleCustomPreview(id){
  if(_stopCustomPreview()===id) return; // toggled off
  const s=_customSoundById(id); if(!s) return;
  if(!s.url) s.url = await audioLibUrl(id);
  if(!s.url){ showToast('This sound file is missing.','error'); return; }
  const btn = document.getElementById('csprev_'+id);
  try{
    const audio = new Audio(s.url);
    audio.volume = _alarmVol;
    audio._csId = id;
    audio.play().catch(()=>{});
    audio.addEventListener('ended', ()=>{
      if(btn){ btn.textContent='▶'; btn.classList.remove('playing'); }
      if(_previewAudio===audio) _previewAudio=null;
    });
    _previewAudio = audio;
    if(btn){ btn.textContent='■'; btn.classList.add('playing'); }
  } catch(e){}
}

function useCustomSound(id){
  const sel=document.getElementById('timerSound'); if(!sel) return;
  sel.value=id; showToast('Custom sound selected for new timers.');
}

// Deletes alarm sounds from the device. Timers that used them switch to the bell.
async function deleteCustomSounds(ids){
  ids = [].concat(ids).filter(id=>_customSoundById(id));
  if(!ids.length) return 0;
  if(_previewAudio && ids.includes(_previewAudio._csId)) _stopCustomPreview();
  try{ await audioLibDelete(ids); }
  catch(e){ console.error(e); showToast('Could not delete the sound files.','error'); return 0; }
  for(let i=_customSounds.length-1;i>=0;i--) if(ids.includes(_customSounds[i].id)) _customSounds.splice(i,1);
  let switched = 0;
  timers.forEach(t=>{ if(ids.includes(t.sound)){ t.sound='bell'; switched++; } });
  const sel=document.getElementById('timerSound'); if(sel && ids.includes(sel.value)) sel.value='bell';
  renderCustomSounds(); renderTimers(); storageMarkDirty();
  if(switched) showToast(`${switched} timer${switched>1?'s':''} switched to the Bell.`);
  if(typeof dataRefreshAll==='function') dataRefreshAll();
  return ids.length;
}
function removeCustomSound(id){
  const s=_customSoundById(id); if(!s) return;
  askConfirm(`"${s.name}" will be deleted from this device.`, 'Delete alarm sound?', 'Delete', ok=>{ if(ok) deleteCustomSounds(id); });
}
