// ── TIMERS ────────────────────────────────────────────────────────────────
let timers=[], tidx=1;
let _lastTouchedId=null;

// ── Background-safe ticker via Web Worker ─────────────────────────────────
const _tickWorkerBlob = new Blob([`
  let iv = null;
  self.onmessage = function(e) {
    if (e.data === 'start' && !iv) {
      iv = setInterval(() => self.postMessage('tick'), 200);
    } else if (e.data === 'stop') {
      clearInterval(iv); iv = null;
    }
  };
`], { type: 'application/javascript' });
const _tickWorkerURL = URL.createObjectURL(_tickWorkerBlob);
let _tickWorker = null;

function startTickWorker() {
  if (_tickWorker) return;
  _tickWorker = new Worker(_tickWorkerURL);
  _tickWorker.onmessage = () => tickAll();
  _tickWorker.postMessage('start');
}
function stopTickWorker() {
  if (!_tickWorker) return;
  _tickWorker.postMessage('stop');
  _tickWorker.terminate();
  _tickWorker = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const now = Date.now();
    timers.forEach(t => { if (t.running) t.lastTick = now; });
  }
});

document.getElementById('openAddTimer').addEventListener('click',()=>{
  document.getElementById('addTimerForm').style.cssText='display:flex;flex-direction:column;gap:var(--space-3);';
  document.getElementById('openAddTimer').style.display='none';
  document.getElementById('timerPresets').style.display='none';
});
function hideAddForm(){
  document.getElementById('addTimerForm').style.display='none';
  document.getElementById('openAddTimer').style.display='inline-flex';
  document.getElementById('timerPresets').style.display='block';
}

function autoWrapNumbers(container){
  container.querySelectorAll('input[type=number]').forEach(inp=>{
    if(inp.closest('.num-wrap')) return;
    const wrap=document.createElement('div'); wrap.className='num-wrap';
    inp.parentNode.insertBefore(wrap,inp); wrap.appendChild(inp);
    const spin=document.createElement('div'); spin.className='num-spin';
    spin.innerHTML=`<button class="spin-up" onclick="stepNum('${inp.id}',1)">▲</button><button onclick="stepNum('${inp.id}',-1)">▼</button>`;
    wrap.appendChild(spin);
    if(inp.style.width) inp.style.borderRadius='';
  });
}
function handleRepeatChange(v){
  const area=document.getElementById('repeatCustomArea'), flds=document.getElementById('repeatCustomFields');
  flds.innerHTML='';
  area.classList.toggle('visible',v!=='once');
  if(v==='custom') flds.innerHTML='<span class="section-label">Sequence (minutes, comma-sep)</span><input type="text" id="cSeq" placeholder="e.g. 5, 30, 10" style="width:100%;margin-top:4px;">';
  else if(v==='fixed') flds.innerHTML='<span class="section-label">Repeat count (0 = infinite)</span><input type="number" id="cCount" value="0" min="0" style="width:100px;margin-top:4px;">';
  else if(v==='increase') flds.innerHTML='<span class="section-label">Step increase (min)</span><input type="number" id="cStep" value="5" min="1" style="width:80px;margin-top:4px;"> <span class="section-label" style="margin-top:8px;">Max repeats (0=inf)</span><input type="number" id="cMax" value="5" min="0" style="width:80px;margin-top:4px;">';
  else if(v==='decrease') flds.innerHTML='<span class="section-label">Step decrease (min)</span><input type="number" id="cDown" value="5" min="1" style="width:80px;margin-top:4px;"> <span class="section-label" style="margin-top:8px;">Min duration (min)</span><input type="number" id="cMin" value="1" min="1" style="width:80px;margin-top:4px;">';
  else if(v==='fibonacci') flds.innerHTML='<p style="font-size:var(--text-xs);color:var(--color-text-muted);">Intervals: 1, 1, 2, 3, 5, 8, 13 min (Fibonacci), cycling.</p>';
  else if(v==='random') flds.innerHTML='<div class="form-row"><div class="form-group"><label>Min (min)</label><input type="number" id="cRMin" value="5" min="1"></div><div class="form-group"><label>Max (min)</label><input type="number" id="cRMax" value="30" min="1"></div></div>';
  autoWrapNumbers(flds);
}

function getRepeatCfg(){
  const v=document.getElementById('timerRepeat').value, c={mode:v};
  if(v==='custom'){ const r=document.getElementById('cSeq')?.value||'5,30,10'; c.seq=(r.split(',').map(x=>parseFloat(x.trim())*60).filter(x=>x>0)); c.si=0; }
  else if(v==='fixed'){ c.count=parseInt(document.getElementById('cCount')?.value)||0; }
  else if(v==='increase'){ c.step=(parseFloat(document.getElementById('cStep')?.value)||5)*60; c.max=parseInt(document.getElementById('cMax')?.value)||5; c.base=0; }
  else if(v==='decrease'){ c.step=(parseFloat(document.getElementById('cDown')?.value)||5)*60; c.minDur=(parseFloat(document.getElementById('cMin')?.value)||1)*60; }
  else if(v==='fibonacci'){ c.fib=[60,60,120,180,300,480,780]; c.fi=0; }
  else if(v==='random'){ c.rMin=(parseFloat(document.getElementById('cRMin')?.value)||5)*60; c.rMax=(parseFloat(document.getElementById('cRMax')?.value)||30)*60; }
  return c;
}

function createTimer(){
  const h=parseInt(document.getElementById('timerHours').value)||0;
  const m=parseInt(document.getElementById('timerMins').value)||0;
  const s=parseInt(document.getElementById('timerSecs').value)||0;
  const tot=h*3600+m*60+s;
  if(tot<=0){ showToast('Set a duration first.','error'); return; }
  const name=document.getElementById('timerName').value.trim()||'Timer';
  const sound=document.getElementById('timerSound').value;
  const boost=_formBoost;
  const vol=clampVol(document.getElementById('timerVol')?.value, boost);
  const rep=getRepeatCfg();
  if(rep.mode==='increase') rep.base=tot;
  pushTimer({name,tot,sound,rep,vol,boost});
  hideAddForm();
}
function addPreset(min,sec,name,sound,mode){
  pushTimer({name,tot:min*60+sec,sound,rep:{mode,count:0,base:0,step:300}});
}
function addRandomPreset(){
  const rMin=5*60, rMax=30*60;
  const tot=Math.floor(rMin+Math.random()*(rMax-rMin));
  pushTimer({name:'Random Session',tot,sound:'bell',rep:{mode:'random',rMin,rMax}});
}
function pushTimer(o){
  const id=tidx++;
  timers.push({id,name:o.name,tot:o.tot,orig:o.tot,rem:o.tot,sound:o.sound,vol:clampVol(o.vol,!!o.boost),boost:!!o.boost,volOpen:false,rep:JSON.parse(JSON.stringify(o.rep)),running:false,done:false,reps:0,capToMax:true,lastTick:null});
  if(o.rep.mode==='increase') timers[timers.length-1].rep.base=o.tot;
  _lastTouchedId=id;
  archNotify('timer_add');
  renderTimers(); updateHeaderTimer(); showToast(`Timer "${o.name}" added!`);
}

// ── Per-timer alarm volume ──────────────────────────────────────────────────
// Normal scale 0–100%. Boost switches the same-length slider to a 0–300% scale.
const VOL_MAX = 100, VOL_BOOST_MAX = 300;
function volMax(boost){ return boost ? VOL_BOOST_MAX : VOL_MAX; }
function clampVol(v, boost){ v=parseInt(v); return Number.isFinite(v) ? Math.max(0, Math.min(volMax(boost), v)) : 100; }
function volIcon(v){ return v<=0 ? 'volume-x' : v<50 ? 'volume-1' : 'volume-2'; }
// Colour zone (boost only): <=100 green, <=200 orange, <=300 red
function volZone(v){ return v<=100 ? 'green' : v<=200 ? 'orange' : 'red'; }
function volSliderStyle(v, boost){
  const pct=(v/volMax(boost)*100).toFixed(2)+'%';
  return `--slider-pct:${pct};` + (boost ? `--vol-color:var(--vol-${volZone(v)});` : '');
}
// Patches slider fill/colour + labels without a full re-render
function _paintVol(slider, labels, v, boost){
  if(slider){
    slider.style.setProperty('--slider-pct', (v/volMax(boost)*100).toFixed(2)+'%');
    if(boost) slider.style.setProperty('--vol-color', `var(--vol-${volZone(v)})`);
    else slider.style.removeProperty('--vol-color');
  }
  labels.forEach(el=>{ if(!el) return; el.textContent=v+'%'; el.dataset.zone = boost ? volZone(v) : ''; });
}
function liveSetTimerVol(id, val){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.vol=clampVol(val, t.boost);
  _paintVol(document.getElementById('volSlider_'+id), [document.getElementById('volLabel_'+id), document.getElementById('volSum_'+id)], t.vol, t.boost);
}
function toggleTimerBoost(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.boost=!t.boost;
  if(!t.boost && t.vol>VOL_MAX){ t.vol=VOL_MAX; showToast('Boost off — volume set to 100%'); }
  renderTimers();
}
// Short test ring at the chosen level (on slider release or Test button)
let _volTestAt=0;
function _testRing(snd, vol){
  if(!snd || snd==='none') return;
  const now=Date.now(); if(now-_volTestAt<600) return; _volTestAt=now;
  try{ if(actx().state==='suspended') actx().resume(); }catch(e){}
  playSound(snd, vol);
}
function testTimerVol(id){
  const t=timers.find(x=>x.id===id); if(t) _testRing(t.sound, t.vol);
}
function setTimerVolOpen(id, open){
  const t=timers.find(x=>x.id===id); if(t) t.volOpen=open;
}
// Add-timer form slider
let _formBoost=false;
function liveSetFormVol(val){
  const sl=document.getElementById('timerVol');
  _paintVol(sl, [document.getElementById('timerVolLabel'), document.getElementById('timerVolVal')], clampVol(val, _formBoost), _formBoost);
}
function toggleFormBoost(){
  _formBoost=!_formBoost;
  const sl=document.getElementById('timerVol'), btn=document.getElementById('timerBoostBtn');
  let v=clampVol(sl.value, true);
  if(!_formBoost && v>VOL_MAX) v=VOL_MAX;
  sl.max=volMax(_formBoost); sl.value=v;
  sl.classList.toggle('vol-boost', _formBoost);
  sl.closest('.timer-vol-track')?.classList.toggle('boosted', _formBoost);
  if(btn){ btn.classList.toggle('active', _formBoost); btn.setAttribute('aria-pressed', _formBoost); }
  liveSetFormVol(v);
}
function testFormVol(){
  _testRing(document.getElementById('timerSound')?.value, clampVol(document.getElementById('timerVol')?.value, _formBoost));
}

// ── Slider fill helper ─────────────────────────────────────────────────────
function updateSliderFill(slider, rem, tot) {
  const max = Math.max(tot, parseFloat(slider.max) || tot);
  const pct = max > 0 ? Math.max(0, Math.min(100, (rem / max) * 100)) : 0;
  slider.style.setProperty('--slider-pct', pct.toFixed(2) + '%');
}

// ── Core tick ──────────────────────────────────────────────────────────────
function tickAll(){
  const now = Date.now();
  let needFullRender = false;

  timers.forEach(t => {
    if (!t.running || t.done) return;
    if (t.lastTick === null) { t.lastTick = now; return; }
    const elapsed = (now - t.lastTick) / 1000;
    t.lastTick = now;
    t.rem = Math.max(0, t.rem - elapsed);
    if (t.rem <= 0) { t.rem = 0; timerDone(t); needFullRender = true; }
  });

  if (needFullRender) { renderTimers(); updateHeaderTimer(); return; }

  timers.forEach(t => {
    if (!t.running || t.done) return;
    const remInt = Math.ceil(t.rem);
    const disp = document.querySelector('#titem_'+t.id+' .timer-display');
    if (disp) disp.textContent = fmt(remInt);
    const slbl = document.getElementById('sliderLabel_'+t.id);
    if (slbl) slbl.textContent = fmt(remInt);
    const slider = document.querySelector('#titem_'+t.id+' .time-slider');
    if (slider && document.activeElement !== slider) {
      slider.value = t.rem;
      updateSliderFill(slider, t.rem, t.tot);
    }
    // always patch dropdown rows, open or not — fixes stale times on re-open
    const rowTime = document.getElementById('htdTime_'+t.id);
    if (rowTime) rowTime.textContent = fmt(remInt);
  });
  updateHeaderTimer();
}

// opts.silent: completion detected after a reload (no sound, no companion event, no toast)
function timerDone(t, opts){
  const silent = !!(opts && opts.silent);
  if(!silent){ playSound(t.sound, t.vol); archNotify('timer_done'); }
  t.reps++;
  if(!silent) showToast(`⏰ "${t.name}" done! (×${t.reps})`,'success');
  const r=t.rep;
  if(r.mode==='once'){
    t.running=false; t.rem=t.orig; t.tot=t.orig;
  } else if(r.mode==='fixed'){
    if(r.count>0&&t.reps>=r.count){ t.running=false; t.rem=t.orig; t.tot=t.orig; }
    else { t.rem=t.tot; t.lastTick=Date.now(); }
  } else if(r.mode==='increase'){
    if(r.max>0&&t.reps>=r.max){ t.running=false; t.rem=t.orig; t.tot=t.orig; }
    else { t.tot=r.base+r.step*t.reps; t.rem=t.tot; t.lastTick=Date.now(); }
  } else if(r.mode==='decrease'){
    const nx=t.tot-r.step;
    if(nx<r.minDur){ t.running=false; t.rem=t.orig; t.tot=t.orig; }
    else { t.tot=nx; t.rem=nx; t.lastTick=Date.now(); }
  } else if(r.mode==='custom'){
    r.si=(r.si+1)%r.seq.length; t.tot=r.seq[r.si]; t.rem=t.tot; t.lastTick=Date.now();
  } else if(r.mode==='fibonacci'){
    r.fi=(r.fi+1)%r.fib.length; t.tot=r.fib[r.fi]; t.rem=t.tot; t.lastTick=Date.now();
  } else if(r.mode==='random'){
    t.tot=Math.floor(r.rMin+Math.random()*(r.rMax-r.rMin)); t.rem=t.tot; t.lastTick=Date.now();
  } else {
    t.rem=t.tot; t.lastTick=Date.now();
  }
  if(!timers.some(x=>x.running)) stopTickWorker();
}

function toggleTimer(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.running=!t.running;
  _lastTouchedId=id;
  if(t.running){ t.lastTick=Date.now(); archNotify('timer_add'); startTickWorker(); }
  else if(!timers.some(x=>x.running)){ stopTickWorker(); }
  renderTimers(); updateHeaderTimer();
}
function resetTimer(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.running=false; t.rem=t.orig; t.tot=t.orig; t.reps=0; t.lastTick=null;
  _lastTouchedId=id;
  if(!timers.some(x=>x.running)) stopTickWorker();
  renderTimers(); updateHeaderTimer();
}
function deleteTimer(id){
  timers=timers.filter(x=>x.id!==id);
  if(_lastTouchedId===id) _lastTouchedId = timers.length ? timers[timers.length-1].id : null;
  if(!timers.some(x=>x.running)) stopTickWorker();
  renderTimers(); updateHeaderTimer();
}
function toggleEditPanel(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.editOpen=!t.editOpen; renderTimers();
}
function liveAdjustTimer(id, val){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.rem=parseFloat(val);
  _lastTouchedId=id;
  const lbl=document.getElementById('sliderLabel_'+id); if(lbl) lbl.textContent=fmt(Math.ceil(t.rem));
  const disp=document.querySelector('#titem_'+id+' .timer-display'); if(disp) disp.textContent=fmt(Math.ceil(t.rem));
  const slider=document.querySelector('#titem_'+id+' .time-slider'); if(slider) updateSliderFill(slider, t.rem, t.tot);
  updateHeaderTimer();
}
function nudgeTimer(id, delta){
  const t=timers.find(x=>x.id===id); if(!t) return;
  _lastTouchedId=id;
  const newRem = t.rem + delta;
  if(t.capToMax){ t.rem = Math.max(0, Math.min(t.tot, newRem)); }
  else { t.rem = Math.max(0, newRem); if(t.rem > t.tot){ t.tot = t.rem; } }
  renderTimers(); updateHeaderTimer();
}
function resetToBase(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.tot = t.orig; t.rem = Math.min(t.rem, t.orig); renderTimers();
}
function setCapToMax(id, checked){
  const t=timers.find(x=>x.id===id); if(!t) return;
  t.capToMax=checked;
  if(checked && t.rem > t.tot){ t.rem = t.tot; renderTimers(); }
}

function saveTimerEdit(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  const hrInput =document.getElementById('eDurHr_'+id);
  const minInput=document.getElementById('eDurMin_'+id);
  const secInput=document.getElementById('eDurSec_'+id);
  const sndInput=document.getElementById('eSnd_'+id);
  if(hrInput||minInput||secInput){
    const hrs =Math.max(0,parseInt(hrInput?.value)||0);
    const mins=Math.max(0,parseInt(minInput?.value)||0);
    const secs=Math.max(0,Math.min(59,parseInt(secInput?.value)||0));
    const newDur=Math.max(1, hrs*3600+mins*60+secs);
    t.orig=newDur; t.tot=newDur; if(!t.running) t.rem=newDur;
  }
  if(sndInput) t.sound=sndInput.value;
  t.editOpen=false;
  renderTimers(); updateHeaderTimer(); showToast('Timer updated!');
}

function repeatSettingsPanel(t){
  const r=t.rep, reps=t.reps;
  const statusLine=reps>0?`<div style="font-size:var(--text-xs);color:var(--color-text-muted);margin-bottom:var(--space-2);">${cycleInfo(t)}</div>`:'';
  if(r.mode==='once') return statusLine||'';
  let fields='';
  if(r.mode==='fixed'){
    fields=`<div class="form-row" style="gap:var(--space-2);"><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Repeat count (0=∞)</label><div class="num-wrap"><input type="number" id="rp_count_${t.id}" value="${r.count||0}" min="0" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_count_${t.id}',1)">▲</button><button onclick="stepNum('rp_count_${t.id}',-1)">▼</button></div></div></div></div>`;
  } else if(r.mode==='increase'){
    fields=`<div class="form-row" style="gap:var(--space-2);"><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Step increase (min)</label><div class="num-wrap"><input type="number" id="rp_step_${t.id}" value="${r.step/60}" min="1" step="0.5" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_step_${t.id}',1)">▲</button><button onclick="stepNum('rp_step_${t.id}',-1)">▼</button></div></div></div><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Max repeats (0=∞)</label><div class="num-wrap"><input type="number" id="rp_max_${t.id}" value="${r.max||0}" min="0" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_max_${t.id}',1)">▲</button><button onclick="stepNum('rp_max_${t.id}',-1)">▼</button></div></div></div></div>`;
  } else if(r.mode==='decrease'){
    fields=`<div class="form-row" style="gap:var(--space-2);"><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Step decrease (min)</label><div class="num-wrap"><input type="number" id="rp_down_${t.id}" value="${r.step/60}" min="1" step="0.5" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_down_${t.id}',1)">▲</button><button onclick="stepNum('rp_down_${t.id}',-1)">▼</button></div></div></div><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Min duration (min)</label><div class="num-wrap"><input type="number" id="rp_min_${t.id}" value="${r.minDur/60}" min="0.5" step="0.5" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_min_${t.id}',1)">▲</button><button onclick="stepNum('rp_min_${t.id}',-1)">▼</button></div></div></div></div>`;
  } else if(r.mode==='custom'){
    const seqStr=(r.seq||[]).map(s=>(s/60).toFixed(0)).join(', ');
    const curIdx=(r.si||0);
    fields=`<div class="form-group"><label style="font-size:var(--text-xs);">Sequence (minutes, comma-separated)</label><input type="text" id="rp_seq_${t.id}" value="${seqStr}" style="width:100%;font-size:var(--text-xs);" onchange="liveRepSave(${t.id})"></div><div style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:var(--space-1);">Current position: step ${curIdx+1} of ${(r.seq||[]).length} · next: ${fmt((r.seq||[])[curIdx]||0)}</div>`;
  } else if(r.mode==='fibonacci'){
    const fi=(r.fi||0); const fseq=r.fib||[60,60,120,180,300,480,780];
    fields=`<div style="font-size:var(--text-xs);color:var(--color-text-muted);">Sequence: ${fseq.map(s=>fmt(s)).join(' → ')}</div><div style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:4px;">Current step: ${fi+1} · next: ${fmt(fseq[(fi+1)%fseq.length])}</div>`;
  } else if(r.mode==='random'){
    fields=`<div class="form-row" style="gap:var(--space-2);"><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Min (min)</label><div class="num-wrap"><input type="number" id="rp_rmin_${t.id}" value="${r.rMin/60}" min="1" step="1" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_rmin_${t.id}',1)">▲</button><button onclick="stepNum('rp_rmin_${t.id}',-1)">▼</button></div></div></div><div class="form-group" style="flex:1;"><label style="font-size:var(--text-xs);">Max (min)</label><div class="num-wrap"><input type="number" id="rp_rmax_${t.id}" value="${r.rMax/60}" min="1" step="1" onchange="liveRepSave(${t.id})"><div class="num-spin"><button class="spin-up" onclick="stepNum('rp_rmax_${t.id}',1)">▲</button><button onclick="stepNum('rp_rmax_${t.id}',-1)">▼</button></div></div></div></div>`;
  }
  return `<details style="font-size:var(--text-xs);"><summary style="cursor:pointer;font-size:var(--text-xs);font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--color-text-faint);margin-bottom:var(--space-2);user-select:none;">${repLabels[r.mode]} settings ${reps>0?`· ring #${reps+1}`:''}</summary>${statusLine}<div style="display:flex;flex-direction:column;gap:var(--space-2);margin-top:var(--space-2);">${fields}</div></details>`;
}
function liveRepSave(id){
  const t=timers.find(x=>x.id===id); if(!t) return;
  const r=t.rep;
  if(r.mode==='fixed'){ const v=document.getElementById('rp_count_'+id); if(v) r.count=parseInt(v.value)||0; }
  else if(r.mode==='increase'){ const s=document.getElementById('rp_step_'+id), m=document.getElementById('rp_max_'+id); if(s) r.step=Math.max(30,(parseFloat(s.value)||1)*60); if(m) r.max=parseInt(m.value)||0; }
  else if(r.mode==='decrease'){ const s=document.getElementById('rp_down_'+id), m=document.getElementById('rp_min_'+id); if(s) r.step=Math.max(30,(parseFloat(s.value)||1)*60); if(m) r.minDur=Math.max(30,(parseFloat(m.value)||0.5)*60); }
  else if(r.mode==='custom'){ const v=document.getElementById('rp_seq_'+id); if(v){ const seq=v.value.split(',').map(x=>parseFloat(x.trim())*60).filter(x=>x>0); if(seq.length) r.seq=seq; } }
  else if(r.mode==='random'){ const mn=document.getElementById('rp_rmin_'+id), mx=document.getElementById('rp_rmax_'+id); if(mn) r.rMin=Math.max(60,(parseFloat(mn.value)||1)*60); if(mx) r.rMax=Math.max(r.rMin+60,(parseFloat(mx.value)||r.rMin/60+1)*60); }
}
function cycleInfo(t){
  const r=t.rep, reps=t.reps;
  if(r.mode==='once') return `Ring once — completed ${reps} time${reps!==1?'s':''}`;
  if(r.mode==='fixed') return `Cycle ${reps+1}${r.count>0?' of '+r.count:''} · next: ${fmt(t.tot)}`;
  if(r.mode==='increase') return `Cycle ${reps+1}${r.max>0?' of '+r.max:''} · next interval: ${fmt(r.base+r.step*(reps+1))}`;
  if(r.mode==='decrease'){ const nx=t.tot-r.step; return `Cycle ${reps+1} · next: ${nx>0?fmt(nx):'last cycle'}`; }
  if(r.mode==='custom'){ const seq=r.seq||[]; const ni=(r.si+1)%seq.length; return `Custom step ${(r.si||0)+1} of ${seq.length} · next step (${ni+1}): ${fmt(seq[ni])}`; }
  if(r.mode==='fibonacci'){ const fi=(r.fi+1)%r.fib.length; return `Fibonacci cycle ${reps+1} · next: ${fmt(r.fib[fi])} (step ${fi+1})`; }
  if(r.mode==='random') return `Random · range ${fmt(r.rMin)}–${fmt(r.rMax)} · ring #${reps+1}`;
  return `Ring #${reps+1}`;
}
function fmt(s){ s=Math.max(0,Math.round(s)); const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sc=s%60; return h>0?`${h}:${String(m).padStart(2,'0')}:${String(sc).padStart(2,'0')}`:`${String(m).padStart(2,'0')}:${String(sc).padStart(2,'0')}`; }
const repLabels={once:'Once',fixed:'Repeating',increase:'↑ Increasing',decrease:'↓ Decreasing',custom:'Custom Seq',fibonacci:'Fibonacci',random:'Random'};
const sndEmoji={bell:'🔔',trombone:'🎺',harp:'🎵',chime:'🎶',drum:'🥁',bounce:'🎷',none:'🔇'};

function _soundLabel(snd){
  if(sndEmoji[snd]) return snd;
  const cs = _customSoundById(snd);
  return cs ? cs.name : 'bell (sound missing)';
}
function renderTimers(){
  const el=document.getElementById('timersList');
  if(!timers.length){ el.innerHTML='<div style="text-align:center;padding:var(--space-12);color:var(--color-text-faint);font-size:var(--text-sm);"><i data-lucide="timer" style="width:36px;height:36px;margin:0 auto var(--space-3);opacity:.3;"></i><p>No timers yet.</p></div>'; lucide.createIcons(); return; }
  el.innerHTML=timers.map(t=>{
    const remInt=Math.ceil(t.rem);
    const sliderMax=Math.max(t.tot,t.rem);
    const sliderPct=sliderMax>0?Math.max(0,Math.min(100,(t.rem/sliderMax)*100)):0;
    const cls=t.running?'running':'';
    const editOpen=t.editOpen?'open':'';
    const builtinOpts=[
      ['bell','🔔','Low Ominous Bell'],
      ['trombone','🎺','Trombone Tune'],
      ['harp','🎵','Harp Tune'],
      ['chime','🎶','Crystal Chime'],
      ['drum','🥁','Deep Drum'],
      ['bounce','🎷','Bounce'],
      ['none','🔇','Silent'],
    ].map(([v,e,l])=>`<option value="${v}" ${t.sound===v?'selected':''}>${e} ${l}</option>`).join('');
    const customOpts=(_customSounds||[]).map(cs=>`<option value="${cs.id}" ${t.sound===cs.id?'selected':''}>🎧 ${cs.name}</option>`).join('');
    const editHrs =Math.floor(t.orig/3600);
    const editMins=Math.floor((t.orig%3600)/60);
    const editSecs=t.orig%60;
    const origMarkerPct=sliderMax>0?(t.orig/sliderMax*100).toFixed(2):0;
    const origMarker=t.tot>t.orig
      ? `<div class="slider-orig-marker" style="left:${origMarkerPct}%"></div>`
      : '';
    return `<div class="timer-item ${cls}" id="titem_${t.id}">
      <div class="timer-header">
        <input class="timer-name-input" value="${t.name.replace(/"/g,'&quot;')}" onchange="timers.find(x=>x.id==${t.id}).name=this.value;updateHeaderTimer();">
        <div class="timer-controls">
          <button class="btn btn-icon btn-ghost" onclick="toggleEditPanel(${t.id})" title="Settings"><i data-lucide="${t.editOpen?'chevron-up':'settings-2'}" style="width:13px;height:13px;"></i></button>
          <button class="btn btn-icon btn-ghost" onclick="resetTimer(${t.id})" title="Reset"><i data-lucide="rotate-ccw" style="width:13px;height:13px;"></i></button>
          <button class="btn btn-icon btn-danger" onclick="deleteTimer(${t.id})" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
        </div>
      </div>
      <div class="timer-display ${cls}">${fmt(remInt)}</div>
      <div class="time-slider-wrap">
        <input type="range" class="time-slider" min="0" max="${sliderMax}" value="${t.rem}"
          style="--slider-pct:${sliderPct.toFixed(2)}%"
          oninput="liveAdjustTimer(${t.id},this.value)"
          onchange="liveAdjustTimer(${t.id},this.value)">
        ${origMarker}
        <div class="time-slider-labels"><span>0:00</span><span id="sliderLabel_${t.id}">${fmt(remInt)}</span><span>${fmt(t.tot)}</span></div>
      </div>
      <div class="adj-btns">
        <button class="adj-btn" onclick="nudgeTimer(${t.id},-300)">−5 min</button>
        <button class="adj-btn" onclick="nudgeTimer(${t.id},-60)">−1 min</button>
        <button class="adj-btn" onclick="nudgeTimer(${t.id},60)">+1 min</button>
        <button class="adj-btn" onclick="nudgeTimer(${t.id},300)">+5 min</button>
        <button class="adj-btn" onclick="nudgeTimer(${t.id},600)">+10 min</button>
        ${t.tot>t.orig?`<button class="adj-btn" onclick="resetToBase(${t.id})" style="border-color:var(--color-primary);color:var(--color-primary);">&#x21BA; Reset to ${fmt(t.orig)}</button>`:''}
      </div>
      <label style="display:flex;align-items:center;gap:var(--space-2);font-size:var(--text-xs);color:var(--color-text-muted);margin-top:var(--space-2);cursor:pointer;">
        <input type="checkbox" id="eCap_${t.id}" ${t.capToMax?'checked':''} onchange="setCapToMax(${t.id},this.checked)" style="width:14px;height:14px;accent-color:var(--color-primary);"> Cap adjustments to original duration
      </label>
      <details class="timer-vol" ${t.volOpen?'open':''} ontoggle="setTimerVolOpen(${t.id},this.open)">
        <summary><i data-lucide="${volIcon(t.vol)}" style="width:12px;height:12px;"></i> Alarm volume <span class="timer-vol-sum" id="volSum_${t.id}" data-zone="${t.boost?volZone(t.vol):''}">${t.vol}%</span>${t.boost?'<span class="timer-vol-boost-tag">boost</span>':''}</summary>
        <div class="timer-vol-row">
          <div class="timer-vol-track ${t.boost?'boosted':''}">
            <input type="range" class="time-slider ${t.boost?'vol-boost':''}" id="volSlider_${t.id}" min="0" max="${volMax(t.boost)}" step="1" value="${t.vol}"
              style="${volSliderStyle(t.vol,t.boost)}"
              oninput="liveSetTimerVol(${t.id},this.value)"
              onchange="liveSetTimerVol(${t.id},this.value);testTimerVol(${t.id})">
            <span class="vol-mark" style="--mark:1/3"></span><span class="vol-mark" style="--mark:2/3"></span>
          </div>
          <span class="timer-vol-label" id="volLabel_${t.id}" data-zone="${t.boost?volZone(t.vol):''}">${t.vol}%</span>
          <button class="btn btn-icon btn-ghost" onclick="testTimerVol(${t.id})" title="Test sound" ${t.sound==='none'?'disabled':''}><i data-lucide="play" style="width:12px;height:12px;"></i></button>
          <button class="vol-boost-btn ${t.boost?'active':''}" onclick="toggleTimerBoost(${t.id})" aria-pressed="${t.boost}" title="${t.boost?'Boost on (up to 300%) — click to turn off':'Boost: allow up to 300%'}"><i data-lucide="zap" style="width:12px;height:12px;"></i></button>
        </div>
      </details>
      <div class="timer-meta" style="margin-top:var(--space-3);">
        <span class="badge">${sndEmoji[t.sound]||'🎧'} ${_soundLabel(t.sound)}</span>
        <span class="badge accent">${repLabels[t.rep.mode]||t.rep.mode}</span>
        ${t.reps>0?`<span class="badge gold">×${t.reps}</span>`:''}
      </div>
      <div class="timer-action-row">
        <button class="btn ${t.running?'btn-secondary':'btn-primary'}" onclick="toggleTimer(${t.id})">
          <i data-lucide="${t.running?'pause':'play'}" style="width:13px;height:13px;"></i>
          ${t.running?'Pause':'Start'}
        </button>
      </div>
      <div class="timer-edit-panel ${editOpen}" id="tedit_${t.id}">
        <span class="section-label">Repeat</span>
        <div style="margin-bottom:var(--space-3);">${repeatSettingsPanel(t)}</div>
        <span class="section-label">Duration &amp; Sound</span>
        <div class="edit-form-grid" style="margin-top:var(--space-2);">
          <div class="form-group">
            <label>Duration</label>
            <div class="dur-hms">
              <div class="dur-field">
                <label>hr</label>
                <div class="num-wrap"><input type="number" id="eDurHr_${t.id}" value="${editHrs}" min="0"><div class="num-spin"><button class="spin-up" onclick="stepNum('eDurHr_${t.id}',1)">▲</button><button onclick="stepNum('eDurHr_${t.id}',-1)">▼</button></div></div>
              </div>
              <div class="dur-field">
                <label>min</label>
                <div class="num-wrap"><input type="number" id="eDurMin_${t.id}" value="${editMins}" min="0"><div class="num-spin"><button class="spin-up" onclick="stepNum('eDurMin_${t.id}',1)">▲</button><button onclick="stepNum('eDurMin_${t.id}',-1)">▼</button></div></div>
              </div>
              <div class="dur-field">
                <label>sec</label>
                <div class="num-wrap"><input type="number" id="eDurSec_${t.id}" value="${editSecs}" min="0" max="59"><div class="num-spin"><button class="spin-up" onclick="stepNum('eDurSec_${t.id}',1)">▲</button><button onclick="stepNum('eDurSec_${t.id}',-1)">▼</button></div></div>
              </div>
            </div>
          </div>
          <div class="form-group"><label>Sound</label><select id="eSnd_${t.id}">${builtinOpts}${customOpts}</select></div>
        </div>
        <div style="display:flex;gap:var(--space-2);margin-top:var(--space-3);">
          <button class="btn btn-primary btn-sm" onclick="saveTimerEdit(${t.id})"><i data-lucide="save" style="width:12px;height:12px;"></i> Save</button>
          <button class="btn btn-secondary btn-sm" onclick="toggleEditPanel(${t.id})">Cancel</button>
        </div>
      </div>
    </div>`;
  }).join('');
  lucide.createIcons();
}

// ── HEADER TIMER BADGE ────────────────────────────────────────────────────
let _pinnedTimerId = null;

function getCurrentTimer(){
  if(_pinnedTimerId){
    const pinned=timers.find(x=>x.id===_pinnedTimerId);
    if(pinned) return pinned;
    _pinnedTimerId=null;
  }
  const running=timers.filter(x=>x.running);
  if(running.length) return running.reduce((a,b)=>a.rem<b.rem?a:b);
  if(_lastTouchedId) return timers.find(x=>x.id===_lastTouchedId)||null;
  return timers.length?timers[0]:null;
}

// Build a 3x3 dot grid: up to 9 slots, green=running, dim=idle, empty=no timer
function buildDotGrid(){
  const total = Math.min(timers.length, 9);
  const sorted = [
    ...timers.filter(t=>t.running),
    ...timers.filter(t=>!t.running)
  ].slice(0, 9);
  const dots = Array.from({length:9}, (_,i) => {
    if(i >= total) return '<span class="htb-dot htb-dot-empty"></span>';
    return sorted[i].running
      ? '<span class="htb-dot htb-dot-active"></span>'
      : '<span class="htb-dot htb-dot-idle"></span>';
  });
  return dots.join('');
}

function updateHeaderTimer(){
  const badge=document.getElementById('headerTimerBadge');
  if(!badge) return;
  const t=getCurrentTimer();
  if(!t){ badge.classList.add('htb-hidden'); return; }
  badge.classList.remove('htb-hidden');
  const label=document.getElementById('htbLabel');
  const nameEl=document.getElementById('htbName');
  const dotsEl=document.getElementById('htbDots');
  if(label) label.textContent=fmt(Math.ceil(t.rem));
  if(nameEl) nameEl.textContent=t.name;
  if(dotsEl) dotsEl.innerHTML=buildDotGrid();
  badge.classList.toggle('htb-running',t.running);
}

function toggleHeaderTimerList(){
  const drop=document.getElementById('headerTimerDrop');
  if(!drop) return;
  const isOpen=drop.classList.toggle('htd-open');
  if(isOpen) renderHeaderTimerList();
}

function renderHeaderTimerList(){
  const list=document.getElementById('headerTimerList');
  if(!list) return;
  if(!timers.length){ list.innerHTML='<div class="htd-empty">No timers yet.</div>'; return; }
  const cur=getCurrentTimer();
  list.innerHTML=timers.map(t=>{
    const isPinned=(_pinnedTimerId===t.id)||(cur&&cur.id===t.id&&!_pinnedTimerId&&!timers.some(x=>x.running));
    return `<div class="htd-row${isPinned?' htd-pinned':''}" onclick="pinHeaderTimer(${t.id})">
      <div class="htd-row-info">
        <span class="htd-row-name">${t.name.replace(/</g,'&lt;')}</span>
        <span class="htd-row-time ${t.running?'htd-running':''}" id="htdTime_${t.id}">${fmt(Math.ceil(t.rem))}</span>
        ${t.reps>0?`<span class="badge gold" style="font-size:10px;">×${t.reps}</span>`:''}
      </div>
      <button class="btn btn-icon btn-ghost htd-playbtn" title="${t.running?'Pause':'Start'}" onclick="event.stopPropagation();toggleTimer(${t.id});renderHeaderTimerList();" style="width:26px;height:26px;">
        <i data-lucide="${t.running?'pause':'play'}" style="width:12px;height:12px;"></i>
      </button>
    </div>`;
  }).join('');
  lucide.createIcons();
}

function pinHeaderTimer(id){
  _pinnedTimerId = (_pinnedTimerId===id) ? null : id;
  _lastTouchedId=id;
  updateHeaderTimer();
  renderHeaderTimerList();
}

document.addEventListener('click', e=>{
  const drop=document.getElementById('headerTimerDrop');
  if(drop && drop.classList.contains('htd-open') && !drop.contains(e.target)){
    drop.classList.remove('htd-open');
  }
});

// ── PERSISTENCE ───────────────────────────────────────────────────────────
// Running timers are saved as an absolute end time (endAt), so the snapshot
// doesn't change on every tick and the remaining time can be recomputed later.
registerStore('timers', {
  save(){
    return {
      items: timers.map(t=>{
        const o = { id:t.id, name:t.name, tot:t.tot, orig:t.orig, sound:t.sound, vol:t.vol, boost:!!t.boost,
          rep:t.rep, reps:t.reps, capToMax:t.capToMax, running:!!t.running };
        if(t.running) o.endAt = Math.round((t.lastTick ?? Date.now()) + t.rem*1000);
        else o.rem = Math.round(t.rem*1000)/1000;
        return o;
      }),
      pinned: _pinnedTimerId,
    };
  },
  load(d, ctx){
    stopTickWorker();
    timers = []; tidx = 1;
    const now = Date.now();
    const resume = ctx.source==='session' && (typeof dataSettings==='undefined' || dataSettings.resumeTimers);
    const finished = [];
    (d.items||[]).forEach(s=>{
      if(!s || typeof s!=='object') return;
      const orig = Number(s.orig ?? s.tot) || 0; if(orig<=0) return;
      const tot  = Number(s.tot) || orig;
      const id   = Number.isInteger(s.id) && !timers.some(x=>x.id===s.id) ? s.id : null;
      const t = { id: id ?? 0, name:s.name||'Timer', tot, orig, rem:tot,
        sound:s.sound||'bell', vol:clampVol(s.vol ?? 100, !!s.boost), boost:!!s.boost, volOpen:false,
        rep: s.rep && typeof s.rep==='object' ? JSON.parse(JSON.stringify(s.rep)) : {mode:'once'},
        running:false, done:false, reps:Number(s.reps)||0, capToMax:s.capToMax!==false, lastTick:null };
      if(s.running && Number.isFinite(s.endAt)){
        if(resume){
          const left = (s.endAt - now)/1000;
          if(left > 0){ t.rem = left; t.running = true; t.lastTick = now; }
          else { t.rem = 0; t.running = true; timerDone(t, {silent:true}); finished.push(t.name); }
        } else {
          // Restore paused, with the time that was left when the app was closed
          t.rem = Math.max(0, Math.min((s.endAt - (ctx.savedAt||now))/1000, Math.max(tot, orig)));
        }
      } else {
        t.rem = Number.isFinite(s.rem) ? Math.max(0, s.rem) : tot;
      }
      timers.push(t);
    });
    // Assign ids: keep saved ones, give new ones to the rest
    let maxId = timers.reduce((m,t)=>Math.max(m,t.id||0),0);
    timers.forEach(t=>{ if(!t.id) t.id = ++maxId; });
    tidx = maxId + 1;
    _pinnedTimerId = timers.some(t=>t.id===d.pinned) ? d.pinned : null;
    _lastTouchedId = timers.length ? timers[timers.length-1].id : null;
    if(timers.some(t=>t.running)) startTickWorker();
    renderTimers(); updateHeaderTimer();
    if(finished.length){
      showToast(finished.length===1
        ? `⏰ "${finished[0]}" finished while the app was closed.`
        : `⏰ ${finished.length} timers finished while the app was closed.`, 'info');
    }
  },
  // Merge import: imported timers are added paused, with new ids
  merge(d, ctx){
    let n = 0;
    (d.items||[]).forEach(s=>{
      if(!s || typeof s!=='object') return;
      const orig = Number(s.orig ?? s.tot) || 0; if(orig<=0) return;
      const tot = Number(s.tot) || orig;
      timers.push({ id:tidx++, name:s.name||'Timer', tot, orig,
        rem: Number.isFinite(s.rem) ? Math.max(0, s.rem) : tot,
        sound:s.sound||'bell', vol:clampVol(s.vol ?? 100, !!s.boost), boost:!!s.boost, volOpen:false,
        rep: s.rep && typeof s.rep==='object' ? JSON.parse(JSON.stringify(s.rep)) : {mode:'once'},
        running:false, done:false, reps:Number(s.reps)||0, capToMax:s.capToMax!==false, lastTick:null });
      n++;
    });
    if(n){ renderTimers(); updateHeaderTimer(); ctx.summary.push(_plural(n,'timer')); }
  },
});
