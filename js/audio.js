// ── AUDIO ENGINE ──────────────────────────────────
let _actx = null;
function actx(){ if(!_actx){ _actx = new (window.AudioContext||window.webkitAudioContext)(); _initGains(); } return _actx; }

let _alarmGain = null, _musicGain = null;
let _alarmVol = 0.8, _musicVol = 0.6;
function _initGains(){
  _alarmGain = _actx.createGain(); _alarmGain.gain.value = _alarmVol; _alarmGain.connect(_actx.destination);
  _musicGain = _actx.createGain(); _musicGain.gain.value = _musicVol; _musicGain.connect(_actx.destination);
}
// Per-call alarm output: playSound() points this at a temporary GainNode
// carrying the timer's own volume, so overlapping alarms keep their own levels.
let _alarmOut = null;
function alarmDest(){ actx(); return _alarmOut||_alarmGain||_actx.destination; }
function musicDest(){ actx(); return _musicGain||_actx.destination; }
function setAlarmVol(v){
  _alarmVol=v/100;
  const lbl=document.getElementById('alarmVolLabel'); if(lbl) lbl.textContent=v+'%';
  if(_alarmGain) _alarmGain.gain.setTargetAtTime(_alarmVol, actx().currentTime, 0.05);
}
function setMusicVol(v){
  _musicVol=v/100;
  const lbl=document.getElementById('musicVolLabel'); if(lbl) lbl.textContent=v+'%';
  const mwLbl=document.getElementById('mwVolLabel'); if(mwLbl) mwLbl.textContent=v+'%';
  const mwSlider=document.getElementById('mwVolSlider'); if(mwSlider && mwSlider.value!==String(v)) mwSlider.value=v;
  const mainSlider=document.getElementById('musicVolSlider'); if(mainSlider && mainSlider.value!==String(v)) mainSlider.value=v;
  if(_musicGain) _musicGain.gain.setTargetAtTime(_musicVol, actx().currentTime, 0.05);
  if(window._applyMusicVolToPlayingAudio) window._applyMusicVolToPlayingAudio();
}

// Helper used by music.js to keep any HTMLAudioElement in sync with _musicVol
let _htmlMusicSource = null;
function attachHtmlMusicSource(audio){
  actx();
  if(_htmlMusicSource) try{ _htmlMusicSource.disconnect(); }catch(e){}
  try{
    _htmlMusicSource = _actx.createMediaElementSource(audio);
    _htmlMusicSource.connect(musicDest());
  }catch(e){ _htmlMusicSource = null; }
  audio.volume = _musicVol;
}

function _applyMusicVolToPlayingAudio(){
  if(typeof window._getPlayingAudio === 'function'){
    const a = window._getPlayingAudio();
    if(a) a.volume = _musicVol;
  }
}

function oscEnv(f,t,sg,eg,st,dur){
  const o = actx().createOscillator(), g = actx().createGain();
  o.type=t; o.frequency.value=f;
  g.gain.setValueAtTime(sg,st); g.gain.exponentialRampToValueAtTime(eg,st+dur);
  o.connect(g); g.connect(alarmDest()); o.start(st); o.stop(st+dur+0.05);
}
// Safety limiter used only for boosted (>100%) alarms, so normal levels sound unchanged.
function _makeBoostLimiter(){
  const c = _actx.createDynamicsCompressor();
  c.threshold.value = -2; c.knee.value = 0; c.ratio.value = 20;
  c.attack.value = 0.002; c.release.value = 0.2;
  return c;
}
// Builds the per-call output chain: gain(v) [-> limiter if boosted] -> alarm bus.
function _makeAlarmOut(v){
  actx();
  const g = _actx.createGain(); g.gain.value = v;
  const bus = _alarmGain||_actx.destination;
  let lim = null;
  if(v > 1){ lim = _makeBoostLimiter(); g.connect(lim); lim.connect(bus); }
  else g.connect(bus);
  return { input:g, release(){ try{ g.disconnect(); }catch(e){} if(lim) try{ lim.disconnect(); }catch(e){} } };
}
const ALARM_VOL_MAX = 300;
// vol: per-timer volume in percent (default 100, up to 300 with boost). Multiplies the master alarm volume.
function playSound(type, vol){
  if(type==='none') return;
  const v = Math.max(0, Math.min(ALARM_VOL_MAX, Number.isFinite(+vol) ? +vol : 100)) / 100;
  // Uploaded sound: value is its id ('al_...'). Old 'custom_N' values no longer resolve.
  if(type && (type.startsWith('al_') || type.startsWith('custom_'))){
    const cs = (typeof _customSoundById === 'function') && _customSoundById(type);
    if(cs && cs.url){
      try{ actx(); if(_actx.state==='suspended') _actx.resume(); }catch(e){}
      const a = new Audio(cs.url);
      if(v > 1){
        // Boost: an <audio> element can't go above volume 1, so route it through Web Audio
        try{
          const chain = _makeAlarmOut(v);
          _actx.createMediaElementSource(a).connect(chain.input);
          a.volume = 1;  // master alarm volume is applied by _alarmGain
          a.addEventListener('ended', ()=>chain.release(), {once:true});
        }catch(e){ a.volume = Math.min(1, _alarmVol * v); }
      } else {
        a.volume = Math.min(1, _alarmVol * v);
      }
      a.play().catch(()=>{});
      return;
    }
    type = 'bell'; // sound file no longer available (e.g. after reload) — fall back
  }
  let out = null;
  try{
    out = _makeAlarmOut(v);
    _alarmOut = out.input;
    const n = actx().currentTime;
    if(type==='bell'){ [110,82.4,65.4].forEach((f,i)=>oscEnv(f,'sine',.35,.001,n+i*.06,2.5)); }
    else if(type==='trombone'){
      [[293.66,0],[329.63,.4],[369.99,.8],[293.66,1.2]].forEach(([f,d])=>{
        const o=actx().createOscillator(),g=actx().createGain(),flt=actx().createBiquadFilter();
        o.type='sawtooth';o.frequency.value=f;flt.type='lowpass';flt.frequency.value=700;
        g.gain.setValueAtTime(0,n+d);g.gain.linearRampToValueAtTime(.1,n+d+.05);
        g.gain.exponentialRampToValueAtTime(.001,n+d+.38);
        o.connect(flt);flt.connect(g);g.connect(alarmDest());o.start(n+d);o.stop(n+d+.4);
      });
    } else if(type==='harp'){ [523.25,659.25,783.99,1046.5,783.99,659.25].forEach((f,i)=>oscEnv(f,'triangle',.18,.001,n+i*.18,.6)); }
    else if(type==='chime'){ [1046.5,1318.5,1568,2093].forEach((f,i)=>oscEnv(f,'sine',.14,.001,n+i*.12,.5)); }
    else if(type==='drum'){
      const sr = actx().sampleRate;
      const dur = 2.2;
      const len = Math.ceil(sr * dur);

      // ── Layer 1: click transient (very short noise burst) ──
      const clickLen = Math.ceil(sr * 0.012);
      const clickBuf = actx().createBuffer(1, clickLen, sr);
      const cd = clickBuf.getChannelData(0);
      for(let i=0;i<clickLen;i++) cd[i]=(Math.random()*2-1)*Math.pow(1-i/clickLen,2);
      const clickSrc = actx().createBufferSource();
      const clickFlt = actx().createBiquadFilter(); clickFlt.type='bandpass'; clickFlt.frequency.value=3500; clickFlt.Q.value=0.8;
      const clickG = actx().createGain(); clickG.gain.setValueAtTime(0.55,n); clickG.gain.exponentialRampToValueAtTime(0.001,n+0.015);
      clickSrc.buffer=clickBuf; clickSrc.connect(clickFlt); clickFlt.connect(clickG); clickG.connect(alarmDest()); clickSrc.start(n);

      // ── Layer 2: pitched sine sweep 90 Hz → 38 Hz (punch body) ──
      const sweepOsc = actx().createOscillator(); sweepOsc.type='sine';
      sweepOsc.frequency.setValueAtTime(90, n);
      sweepOsc.frequency.exponentialRampToValueAtTime(38, n+0.12);
      sweepOsc.frequency.exponentialRampToValueAtTime(30, n+0.5);
      const sweepG = actx().createGain();
      sweepG.gain.setValueAtTime(0.9, n);
      sweepG.gain.linearRampToValueAtTime(0.75, n+0.04);
      sweepG.gain.exponentialRampToValueAtTime(0.001, n+dur);
      sweepOsc.connect(sweepG); sweepG.connect(alarmDest()); sweepOsc.start(n); sweepOsc.stop(n+dur+0.05);

      // ── Layer 3: sub-bass sine at 48 Hz (deep weight) ──
      const subOsc = actx().createOscillator(); subOsc.type='sine'; subOsc.frequency.value=48;
      const subG = actx().createGain();
      subG.gain.setValueAtTime(0.0, n);
      subG.gain.linearRampToValueAtTime(0.65, n+0.008);
      subG.gain.exponentialRampToValueAtTime(0.001, n+1.4);
      subOsc.connect(subG); subG.connect(alarmDest()); subOsc.start(n); subOsc.stop(n+1.45);

      // ── Layer 4: noise tail shaped through low-pass (resonant thump) ──
      const noiseBuf = actx().createBuffer(1, len, sr);
      const nd = noiseBuf.getChannelData(0);
      for(let i=0;i<len;i++) nd[i]=(Math.random()*2-1)*Math.pow(Math.max(0,1-i/len),3.5);
      const noiseSrc = actx().createBufferSource();
      const noiseFlt = actx().createBiquadFilter(); noiseFlt.type='lowpass'; noiseFlt.frequency.value=120; noiseFlt.Q.value=4.5;
      const noiseG = actx().createGain(); noiseG.gain.value=0.45;
      noiseSrc.buffer=noiseBuf; noiseSrc.connect(noiseFlt); noiseFlt.connect(noiseG); noiseG.connect(alarmDest()); noiseSrc.start(n);

    } else if(type==='bounce'){
      const o=actx().createOscillator(),g=actx().createGain();
      o.type='sine';o.frequency.setValueAtTime(880,n);o.frequency.linearRampToValueAtTime(1100,n+.3);
      o.frequency.linearRampToValueAtTime(880,n+.6);
      g.gain.setValueAtTime(.13,n);g.gain.exponentialRampToValueAtTime(.001,n+.7);
      o.connect(g);g.connect(alarmDest());o.start(n);o.stop(n+.75);
    }
  } catch(e){}
  finally{ _alarmOut = null; }
  // Release the per-call gain node once the longest sound (drum, ~2.2s) has finished
  if(out) setTimeout(()=>out.release(), 4000);
}

// ── PERSISTENCE ───────────────────────────────────────────────────────────
registerStore('audio', {
  save(){ return { alarmVol:Math.round(_alarmVol*100), musicVol:Math.round(_musicVol*100) }; },
  load(d){
    if(Number.isFinite(d.alarmVol)) setAlarmVol(Math.max(0, Math.min(100, d.alarmVol)));
    if(Number.isFinite(d.musicVol)) setMusicVol(Math.max(0, Math.min(100, d.musicVol)));
  },
});
