/* Second Listen — capture podcast moments without stopping, review them in one sitting.
   Vanilla JS, no build step. State lives in localStorage on this device. */
{
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = sec => { sec = Math.max(0, Math.round(sec || 0)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
const uid = () => Math.random().toString(36).slice(2, 10);
const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAP_WINDOW = 350;
const KEY = 'second-listen-v1';
const COLORS = [['sage', 'butter'], ['clay', 'plum'], ['sky', 'clay'], ['tangerine', 'butter'], ['cobaltSoft', 'cobalt'], ['butter', 'sage']];
const cv = c => `--c1:var(--${c[0]});--c2:var(--${c[1]})`;

let EP = {}, EPS = [], S = null;

/* ---------- storage ---------- */
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode: state stays in memory */ } };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };

/* ---------- episode helpers ---------- */
const findS = (ep, text) => { const i = EP[ep].sentences.findIndex(s => s.t.includes(text)); if (i < 0) throw new Error('seed text not found: ' + text); return i; };
const sentIn = (ep, a, b) => EP[ep].sentences.map((s, i) => ({ ...s, i })).filter(s => s.e > a + 0.05 && s.s < b - 0.05);
function entsIn(ep, a, b) {
  const found = [];
  sentIn(ep, a, b).forEach(s => {
    const low = s.t.toLowerCase();
    EP[ep].entities.forEach(en => {
      const k = en.keys.find(k => low.includes(k.toLowerCase()));
      if (!k) return;
      const pos = s.i * 1000 + low.indexOf(k.toLowerCase());
      const f = found.find(x => x.label === en.label);
      if (f) f.last = Math.max(f.last, pos); else found.push({ ...en, first: pos, last: pos });
    });
  });
  return found;
}
function autoTitle(it) {
  const ents = entsIn(it.ep, it.start, it.end);
  if (ents.length) {
    // a moment is tapped right after the thing you heard, so the last-mentioned name wins; a segment is named by how it starts
    const e = it.kind === 'moment' ? ents.reduce((a, b) => (b.last > a.last ? b : a)) : ents.reduce((a, b) => (b.first < a.first ? b : a));
    return e.label;
  }
  const ss = sentIn(it.ep, it.start, it.end);
  const s = (it.kind === 'moment' ? ss[ss.length - 1] : ss[0]) || EP[it.ep].sentences[0];
  const words = s.t.split(' ');
  return '“' + words.slice(0, 6).join(' ').replace(/[,.;:!?]$/, '') + (words.length > 6 ? '…' : '') + '”';
}
const titleOf = it => it.name || (it.ambient ? `Around me · ${new Date(it.created).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : autoTitle(it));
const epLabel = ep => EP[ep]?.ambient ? 'Around me · Microphone' : `${EP[ep].show} · Ep. ${EP[ep].number}`;
const durOf = it => it.end - it.start;
function peaksFor(ep, a, b, n) {
  const p = EP[ep].peaks || [], out = [];
  for (let i = 0; i < n; i++) {
    const t0 = a + (b - a) * i / n, t1 = a + (b - a) * (i + 1) / n;
    let m = 0;
    for (let k = Math.floor(t0 * 10); k <= Math.ceil(t1 * 10) && k < p.length; k++) m = Math.max(m, p[k] || 0);
    out.push(m);
  }
  return out;
}
const mwave = (it, n = 40) => `<span class="mwave ${it.kind === 'segment' ? 's' : ''}" aria-hidden="true">${peaksFor(it.ep, it.start, it.end, n).map(v => `<i style="height:${Math.round(15 + v * 85)}%"></i>`).join('')}</span>`;
function when(ts) {
  const d = new Date(ts), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  if (diff === 0) { const h = d.getHours(); return h < 12 ? 'this morning' : h < 17 ? 'this afternoon' : 'tonight'; }
  if (diff === 1) return 'yesterday';
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return diff + ' days ago';
}
function quoteTimes(ep, si, text) {
  const s = EP[ep].sentences[si], at = s.t.indexOf(text), L = s.t.length;
  return { start: s.s + (s.e - s.s) * at / L, end: s.s + (s.e - s.s) * (at + text.length) / L };
}

/* ---------- seed: realistic history for the demo ---------- */
function seed() {
  const now = Date.now(), H = 36e5, D = 864e5;
  const st = { v: 1, onboarded: false, settings: { leadIn: 20, haptics: true, sound: true, captions: true },
    listen: { ep: 'sr-14', pos: { 'sr-14': 0, 'sr-12': EP['sr-12'].duration, 'fn-03': EP['fn-03'].duration } },
    snips: [], quotes: [], albums: [] };
  const moment = (ep, text, created, status, extra = {}) => {
    const s = EP[ep].sentences[findS(ep, text)], end = s.e + 0.4;
    const sn = { id: uid(), kind: 'moment', ep, start: Math.max(0, end - 20), end, created, status, tags: [], ...extra };
    st.snips.push(sn); return sn;
  };
  const segment = (ep, a, b, created, status, extra = {}) => {
    const sa = EP[ep].sentences[findS(ep, a)], sb = EP[ep].sentences[findS(ep, b)];
    const sn = { id: uid(), kind: 'segment', ep, start: Math.max(0, sa.s - 1), end: sb.e + 0.4, created, status, tags: [], ...extra };
    st.snips.push(sn); return sn;
  };
  const quote = (ep, text, created) => {
    const si = findS(ep, text), t = quoteTimes(ep, si, text);
    const q = { id: uid(), ep, start: t.start, end: t.end, text, created, tags: [] };
    st.quotes.push(q); return q;
  };
  // Last week: Lisbon episode, already reviewed and organized
  const lua = moment('sr-12', 'called Café Lua', now - 9 * D, 'kept', { tags: ['Café Lua', 'Alfama'] });
  const nata = moment('sr-12', 'pastel de nata still warm', now - 9 * D + 60e3, 'kept', { tags: ['Pastel de nata'] });
  const tram = segment('sr-12', 'take Tram 28', 'you can actually get off', now - 9 * D + 120e3, 'kept', { name: 'Walk the Tram 28 route instead' });
  const monte = moment('sr-12', 'Senhora do Monte viewpoint', now - 9 * D + 180e3, 'kept');
  const q1 = quote('sr-12', 'The map was wrong; the coffee was right.', now - 9 * D + 200e3);
  const q2 = quote('sr-12', 'And get lost on purpose next time.', now - 9 * D + 260e3);
  // This morning: Field Notes 3, not reviewed yet (tonight's queue)
  moment('fn-03', 'filled with Edam cheese', now - 6 * H, 'queue');
  segment('fn-03', 'Every good trip has one wrong turn', 'I stayed two days.', now - 6 * H + 90e3, 'queue');
  moment('fn-03', 'go to Cenote Xcanché', now - 6 * H + 50e3, 'queue');
  st.snips.sort((a, b) => a.created - b.created);
  st.albums = [
    { id: uid(), name: 'Places to go', colors: ['sage', 'butter'], created: now - 20 * D, items: [{ type: 'snip', id: lua.id }, { type: 'snip', id: monte.id }, { type: 'quote', id: q1.id }] },
    { id: uid(), name: 'Share with partner', colors: ['clay', 'plum'], created: now - 15 * D, items: [{ type: 'snip', id: tram.id }, { type: 'snip', id: monte.id }, { type: 'quote', id: q2.id }] },
    { id: uid(), name: 'Food stories', colors: ['sky', 'clay'], created: now - 12 * D, items: [{ type: 'snip', id: nata.id }] },
  ];
  return st;
}

/* ---------- lookups ---------- */
const snip = id => S.snips.find(s => s.id === id);
const quoteById = id => S.quotes.find(q => q.id === id);
const itemOf = ref => (ref.type === 'quote' ? quoteById(ref.id) : snip(ref.id));
const queue = () => S.snips.filter(s => s.status === 'queue').sort((a, b) => a.created - b.created);
const kept = () => S.snips.filter(s => s.status === 'kept');
const album = id => S.albums.find(a => a.id === id);
const albumsWith = (type, id) => S.albums.filter(a => a.items.some(x => x.type === type && x.id === id));
const keptAlbum = () => ({ id: 'kept', name: 'Kept', colors: ['tangerine', 'butter'], virtual: true,
  items: [...kept().map(s => ({ type: 'snip', id: s.id, t: s.created })), ...S.quotes.map(q => ({ type: 'quote', id: q.id, t: q.created }))].sort((a, b) => b.t - a.t) });
const anyAlbum = id => (id === 'kept' ? keptAlbum() : album(id));
const liveItems = a => a.items.filter(r => { const it = itemOf(r); return it && (r.type === 'quote' || it.status !== 'removed'); });
function albumMeta(a) {
  const its = liveItems(a), sn = its.filter(r => r.type === 'snip').length, q = its.length - sn;
  const secs = its.reduce((t, r) => t + durOf(itemOf(r)), 0);
  const parts = [];
  if (sn) parts.push(sn + (sn === 1 ? ' snip' : ' snips'));
  if (q) parts.push(q + (q === 1 ? ' quote' : ' quotes'));
  return { text: parts.join(' · ') || 'Empty', secs, count: its.length };
}

/* ---------- audio engine ---------- */
const audio = new Audio();
audio.preload = 'auto';
const blobs = {};
const A = { mode: null, ep: null };
function preloadAll() {
  EPS.forEach(e => {
    fetch(e.audio).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => { blobs[e.id] = URL.createObjectURL(b); }).catch(() => {});
  });
}
function loadEp(ep) {
  if (A.ep === ep) return;
  if (EP[ep]?.ambient && !blobs[ep]) { toast('This microphone recording is missing from device storage.'); return; }
  audio.src = blobs[ep] || EP[ep].audio;
  A.ep = ep;
}
function seekTo(t) {
  const set = () => { try { audio.currentTime = t; } catch (e) {} };
  if (audio.readyState >= 1) set(); else audio.addEventListener('loadedmetadata', set, { once: true });
}
function playAudio() {
  const p = audio.play();
  if (p && p.catch) p.catch(() => toast('Tap play to start audio'));
}
const now = () => audio.currentTime || 0;

/* ---------- live microphone capture (separate from podcast audio) ----------
   A whole microphone session is recorded after explicit consent so taps can
   bookmark the PREVIOUS 20 seconds, just like podcast clips. The blob is saved
   to IndexedDB (localStorage cannot hold audio). No upload or transcription.
   Each snip references this session by its episode id + time range. ---------- */
const M = { active: false, stopping: false, finalizing: false, stream: null, recorder: null, chunks: [], started: 0, id: null };
const isAmbient = () => S.listen.source === 'ambient';
const micElapsed = () => M.active ? (performance.now() - M.started) / 1000 : 0;
const micTitle = () => 'Microphone session';
let recordingDbPromise;
function recordingDB() {
  if (recordingDbPromise) return recordingDbPromise;
  recordingDbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('No on-device audio storage available'));
    const req = indexedDB.open('second-listen-recordings', 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('audio')) req.result.createObjectStore('audio'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open recording storage'));
  });
  return recordingDbPromise;
}
async function recordingPut(id, blob) {
  const db = await recordingDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('audio', 'readwrite');
    tx.objectStore('audio').put(blob, id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Could not save microphone recording'));
    tx.onabort = () => reject(tx.error || new Error('Microphone recording save was aborted'));
  });
}
async function recordingGet(id) {
  const db = await recordingDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction('audio', 'readonly').objectStore('audio').get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function recordingDelete(id) {
  try {
    const db = await recordingDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { console.warn('Could not clear old microphone audio', e); }
}
const makeAmbientEpisode = meta => ({
  id: meta.id, title: micTitle(), show: 'Around me', number: '', ambient: true,
  duration: meta.duration, cover: ['sage', 'butter'], location: '', entities: [],
  sentences: [], peaks: []
});
async function hydrateAmbient() {
  S.ambientSessions = S.ambientSessions || [];
  await Promise.all(S.ambientSessions.map(async meta => {
    EP[meta.id] = makeAmbientEpisode(meta);
    try {
      const blob = await recordingGet(meta.id);
      if (blob) blobs[meta.id] = URL.createObjectURL(blob);
      else console.warn('Missing microphone file for session', meta.id);
    } catch (e) { console.warn('Microphone audio could not be opened', e); }
  }));
}
async function startMic() {
  if (M.active || M.stopping) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    toast('Microphone requires HTTPS or localhost. Open the deployed app on your phone.', null, null, 7000);
    return;
  }
  if (!window.MediaRecorder) { toast('Microphone recording is not supported by this browser.'); return; }
  try { await recordingDB(); }
  catch (e) { toast('This browser cannot store recordings on this device.', null, null, 7000); return; }
  try {
    // Called from a real user click. Never activate the microphone silently.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (!isAmbient()) { stream.getTracks().forEach(track => track.stop()); return; }
    audio.pause(); A.mode = null;
    const recorder = new MediaRecorder(stream);
    const id = 'mic-' + uid();
    M.active = true; M.stopping = false; M.finalizing = false; M.id = id; M.stream = stream; M.recorder = recorder;
    M.started = performance.now(); M.chunks = [];
    EP[id] = makeAmbientEpisode({ id, duration: 0 });
    recorder.ondataavailable = e => { if (e.data?.size) M.chunks.push(e.data); };
    recorder.onerror = e => { console.error('Microphone recorder error', e); toast('Microphone recording error. Stop and retry.'); };
    recorder.onstop = () => { void finalizeMic(); };
    stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => {
      if (M.active && !M.stopping) void stopMic();
    }));
    recorder.start(1000);
    L.zone = 'idle'; L.rec = null; L.taps = 0;
    renderListen();
    keepAwake(true);
    announce('Microphone on. Double-tap to save the last 20 seconds or triple-tap for a segment.');
  } catch (e) {
    if (M.stream) M.stream.getTracks().forEach(t => t.stop());
    M.active = false; M.stopping = false;
    console.warn('Cannot start microphone', e);
    toast(e.name === 'NotAllowedError' ? 'Microphone permission denied. Enable it in browser settings.' : 'Could not start microphone. Check phone permissions.', null, null, 6500);
    renderListen();
  }
}
async function stopMic() {
  if (!M.active || M.stopping) return;
  if (L.rec) endSegment(); // preserves the current long segment
  M.stopping = true;
  // Snapshot the wall-clock duration while MediaRecorder is still running.
  EP[M.id].duration = Math.max(1, micElapsed());
  try {
    if (M.recorder?.state !== 'inactive') M.recorder.stop();
    else await finalizeMic();
  } catch (e) { console.warn('Stopping microphone failed', e); await finalizeMic(); }
}
async function finalizeMic() {
  if (!M.active || M.finalizing) return;
  M.finalizing = true; M.stopping = true;
  const id = M.id;
  const duration = EP[id]?.duration || Math.max(1, micElapsed());
  M.stream?.getTracks().forEach(t => t.stop());
  const type = M.recorder?.mimeType || M.chunks[0]?.type || 'audio/webm';
  const blob = new Blob(M.chunks, { type });
  const hasClips = S.snips.some(s => s.ep === id);
  let saved = false;
  if (hasClips && blob.size > 0) {
    try {
      await recordingPut(id, blob);
      blobs[id] = URL.createObjectURL(blob);
      S.ambientSessions.push({ id, duration, created: Date.now() });
      saved = true;
    } catch (e) {
      console.error('Cannot store microphone recording', e);
      // Keep the audio playable for the current tab; do not falsely claim persistence.
      blobs[id] = URL.createObjectURL(blob);
      toast('Recorded, but could not save to phone storage. Do not reload.', null, null, 8500);
    }
  }
  if (!hasClips || !blob.size) {
    S.snips = S.snips.filter(s => s.ep !== id);
    delete EP[id];
  }
  save(); updateBadge();
  M.active = false; M.stopping = false; M.finalizing = false; M.stream = null; M.recorder = null;
  M.chunks = []; M.id = null;
  keepAwake(false);
  renderListen();
  if (hasClips && saved) toast('Microphone stopped · Your clips are ready in Review', 'Review', () => setTab('review'), 6500);
  else if (!hasClips) toast('Microphone stopped · No clips saved');
  announce('Microphone off.');
}
function removeAmbientIfOrphaned(id) {
  if (!EP[id]?.ambient || (M.active && M.id === id) || S.snips.some(s => s.ep === id) || S.quotes.some(q => q.ep === id)) return;
  S.ambientSessions = (S.ambientSessions || []).filter(m => m.id !== id);
  if (blobs[id]) URL.revokeObjectURL(blobs[id]);
  delete blobs[id]; delete EP[id];
  void recordingDelete(id);
  save();
}

/* ---------- feedback ---------- */
let actx;
function beep(kind) {
  if (!S.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const tones = kind === 'end' ? [660, 880] : kind === 'start' ? [523] : [880];
    tones.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + i * 0.13;
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.14);
    });
  } catch (e) {}
}
const canVibrate = 'vibrate' in navigator;
function buzz(pattern) { if (S.settings.haptics && canVibrate) { try { navigator.vibrate(pattern); } catch (e) {} } }
const announce = msg => { const el = $('#sr'); el.textContent = ''; setTimeout(() => (el.textContent = msg), 30); };
let toastTimer;
function clearToast() { clearTimeout(toastTimer); $('#toast').innerHTML = ''; }
function toast(msg, action, fn, ms = 3600) {
  const root = $('#toast');
  root.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}</div>`;
  if (action) root.querySelector('button').onclick = () => { root.innerHTML = ''; fn(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (root.innerHTML = ''), ms);
}
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => (wakeLock = null)); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
function mediaSession(title, artist) {
  if (!('mediaSession' in navigator)) return;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: 'Second Listen' }); } catch (e) {}
}

/* ---------- navigation ---------- */
let TAB = 'listen';
function setTab(t, push = true) {
  if (M.active && t !== 'listen') { toast('Stop microphone first to save your clips.'); return; }
  if (!['listen', 'review', 'library'].includes(t)) t = 'listen';
  TAB = t;
  clearToast();
  document.body.dataset.tab = t;
  ['listen', 'review', 'library'].forEach(x => { $('#screen-' + x).hidden = x !== t; });
  $$('.tab').forEach(b => (b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (t === 'listen') renderListen(); else if (t === 'review') renderReview(); else renderLibrary();
  if (push && location.hash !== '#' + t) { try { history.replaceState(null, '', '#' + t); } catch (e) {} }
  $('#screen-' + t).scrollTop = 0;
}
function updateBadge() {
  const n = queue().length, b = $('#queue-badge');
  b.textContent = n; b.classList.toggle('on', n > 0);
  $('.tab[data-tab=review]').setAttribute('aria-label', `Review, ${n} snip${n === 1 ? '' : 's'} waiting`);
}

/* =====================================================================
   LISTEN — capture without looking
   ===================================================================== */
const L = { zone: 'idle', flashTimer: null, rec: null, lastSnip: null, taps: 0, lastTap: 0, singleHintAt: 0 };
const curEp = () => S.listen.ep;
const listenPlaying = () => A.mode === 'listen' && !audio.paused;

function renderListen() {
  if (isAmbient()) return renderAmbientListen();
  const e = EP[curEp()];
  const el = $('#screen-listen');
  el.innerHTML = `
    ${sourceSwitch()}
    <div class="np">
      <span class="cover" style="${cv(e.cover)};width:56px;height:56px" aria-hidden="true"></span>
      <button class="np-text" data-act="episodes" aria-label="Change episode. Now playing ${esc(e.title)}">
        <span class="label">${listenPlaying() ? 'Now playing' : 'Paused'} · First Listen</span>
        <span class="np-title"><span>${esc(e.title)}</span>${ic('down')}</span>
        <span class="mono">${esc(e.show)} · Ep. ${e.number}</span>
      </button>
      <button class="cbtn line-d" data-act="settings" aria-label="Settings">${ic('settings')}</button>
    </div>
    <div class="zone" id="zone" role="button" tabindex="0" aria-label="Capture area. Double-tap to snip the last ${S.settings.leadIn} seconds. Triple-tap to start or end a segment."></div>
    <div class="transport">
      <button class="t15" data-act="skip" data-by="-15" aria-label="Back 15 seconds">${ic('back15', 's28')}<small>15</small></button>
      <button class="playbig" data-act="listen-play" id="lplay" aria-label="Play">${ic('play', 'f')}</button>
      <button class="t15" data-act="skip" data-by="15" aria-label="Forward 15 seconds">${ic('fwd15', 's28')}<small>15</small></button>
    </div>
    <div>
      <div class="tapehead"><span class="label">This episode</span><span class="mono" id="ltime"></span></div>
      <div class="tape" id="tape" role="slider" tabindex="0" aria-label="Episode position" aria-valuemin="0" aria-valuemax="${Math.round(e.duration)}" style="margin-top:8px"></div>
    </div>`;
  renderZone(); renderTape(); updateListenLive();
}
function sourceSwitch() {
  return `<div class="source-select" role="group" aria-label="What are you listening to?">
    <button data-act="source-podcast" aria-pressed="${!isAmbient()}">${ic('headphones', 's16')} Podcast audio</button>
    <button data-act="source-mic" aria-pressed="${isAmbient()}">${ic('mic', 's16')} Around me · Mic</button>
  </div>`;
}
function renderAmbientListen() {
  $('#screen-listen').innerHTML = `${sourceSwitch()}
    <div class="mic-header">
      <div class="mic-head"><span class="mic-light ${M.active ? 'live' : ''}"></span>
        <div><b>${M.active ? 'Listening to your surroundings' : 'Listen to sounds around you'}</b>
          <small>${M.active ? 'Your microphone is on · sound stays on this device' : 'Uses your phone microphone, not podcast playback'}</small></div></div>
      <span class="mono" id="mic-time">${M.active ? fmt(micElapsed()) : '0:00'}</span>
    </div>
    <div class="zone" id="zone" role="button" tabindex="${M.active ? 0 : -1}" aria-label="${M.active ? 'Double-tap to save previous 20 seconds, triple-tap to start or end a segment' : 'Microphone off'}"></div>
    <div class="mic-action">
      ${M.active ? `<button class="btn mic-stop" data-act="mic-stop" ${M.stopping ? 'disabled' : ''}>${ic('x', 's18')} ${M.stopping ? 'Saving audio…' : 'Stop microphone & save'}</button>`
        : `<button class="btn mic-start" data-act="mic-start">${ic('mic', 's18')} Start microphone</button>`}
      <p>${M.active ? 'Tap while the phone stays unlocked. Stop microphone to review your saved clips.' : 'You choose when the microphone starts. Double-tap to save the previous 20 seconds; triple-tap to bracket a longer moment.'}</p>
    </div>`;
  renderZone();
  updateListenLive();
}
function renderZone() {
  const z = $('#zone'); if (!z) return;
  z.className = 'zone ' + (L.zone === 'moment' ? 'moment' : L.zone === 'recording' ? 'recording' : '');
  if (isAmbient() && !M.active) {
    z.innerHTML = `<div class="mic-empty">${ic('mic')}<h2>Microphone off</h2><p>Tap Start microphone below to begin capturing surrounding sounds.</p></div>`;
    return;
  }
  if (L.zone === 'moment' && L.lastSnip) {
    const s = snip(L.lastSnip);
    if (!s) { L.zone = 'idle'; return renderZone(); }
    const ss = sentIn(s.ep, s.start, s.end), last = ss[ss.length - 1];
    z.innerHTML = `<div class="state">
      <div class="check">${ic('check')}</div>
      <div class="big">Snipped.</div>
      <div class="mono">${fmt(s.start)} → ${fmt(s.end)} · ${S.settings.leadIn} s before your tap</div>
      ${last ? `<div class="heard"><span class="label">Heard in this snip</span><p>“…${esc(last.t)}”</p></div>` : ''}
      <div class="pillrow">
        <span class="pill out">${ic('vibrate', 's16')} ${canVibrate && S.settings.haptics ? 'One short buzz' : S.settings.sound ? 'One soft tick' : 'Saved'}</span>
        <button class="pill ink" data-act="undo-snip">${ic('undo', 's16')} Undo</button>
      </div></div>`;
  } else if (L.zone === 'recording' && L.rec) {
    z.innerHTML = `<div class="state">
      <div class="rec"><i></i><span class="label">Recording segment</span></div>
      <div class="timer" id="rtimer">0:00</div>
      <div class="livebars" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<span style="animation-delay:${(i * 97 % 900) / 1000}s"></span>`).join('')}</div>
      <div>Started at ${fmt(L.rec.start)} — ${S.settings.leadIn} s lead-in included</div>
      <div class="pillrow"><span class="pill outw">Triple-tap to end</span><button class="pill outw" data-act="end-seg">End segment</button></div></div>`;
  } else {
    z.innerHTML = `
      <div class="rings" aria-hidden="true"><div class="core">${ic('tap')}</div></div>
      <div class="gest">
        <div><span class="key">2×</span> Snip the last ${S.settings.leadIn} seconds</div>
        <div><span class="key c">3×</span> Start / end a longer segment</div>
      </div>
      <div class="alt"><button data-act="btn-snip">Snip</button><button data-act="btn-seg">Start segment</button></div>
      <div class="caption" id="caption" aria-hidden="true"></div>`;
  }
}
function renderTape() {
  const t = $('#tape'); if (!t) return;
  const e = EP[curEp()], D = e.duration;
  const marks = S.snips.filter(s => s.ep === e.id && s.status !== 'removed').map(s => s.kind === 'moment'
    ? `<i class="mk" style="left:${(s.end / D) * 100}%"></i>`
    : `<i class="sg" style="left:${(s.start / D) * 100}%;width:${Math.max(1, ((s.end - s.start) / D) * 100)}%"></i>`).join('');
  t.innerHTML = `<div class="played" id="tplayed"></div><div class="ticks"></div>${marks}<i class="sg live" id="tlive" style="display:none"></i><div class="ph" id="tph"></div>`;
}
function updateListenLive() {
  if (TAB !== 'listen') return;
  if (isAmbient()) {
    const mt = $('#mic-time'); if (mt) mt.textContent = fmt(micElapsed());
    const rt = $('#rtimer'); if (rt && L.rec) rt.textContent = fmt(micElapsed() - L.rec.start);
    return;
  }
  const e = EP[curEp()];
  const t = A.mode === 'listen' && A.ep === e.id ? now() : (S.listen.pos[e.id] || 0);
  const pct = (t / e.duration) * 100;
  const pl = $('#tplayed'), ph = $('#tph');
  if (pl) pl.style.width = pct + '%';
  if (ph) ph.style.left = `calc(${pct}% - 1px)`;
  const lt = $('#ltime'); if (lt) lt.textContent = `${fmt(t)} / ${fmt(e.duration)}`;
  const tp = $('#tape'); if (tp) tp.setAttribute('aria-valuenow', Math.round(t));
  const b = $('#lplay');
  if (b) { const p = listenPlaying(); if (b.dataset.p !== String(p)) { b.dataset.p = p; b.innerHTML = ic(p ? 'pause' : 'play', 'f'); b.setAttribute('aria-label', p ? 'Pause' : 'Play'); } }
  const lab = $('#screen-listen .np .label'); if (lab) lab.textContent = (listenPlaying() ? 'Now playing' : 'Paused') + ' · First Listen';
  const cap = $('#caption');
  if (cap) {
    if (!S.settings.captions) cap.textContent = '';
    else {
      const s = e.sentences.find(x => t >= x.s - 0.2 && t <= x.e + 0.4);
      const html = s && (listenPlaying() || t > 0) ? `<b>${esc(s.sp)}:</b> ${esc(s.t)}` : (t < 1 ? 'Press play. Tap anywhere here — no need to look.' : 'Tap anywhere here — no need to look.');
      if (cap.dataset.h !== html) { cap.dataset.h = html; cap.innerHTML = html; }
    }
  }
  if (L.zone === 'recording' && L.rec) {
    const live = $('#tlive');
    if (live) { live.style.display = 'block'; live.style.left = (L.rec.start / e.duration) * 100 + '%'; live.style.width = Math.max(0.5, ((t - L.rec.start) / e.duration) * 100) + '%'; }
    const rt = $('#rtimer'); if (rt) rt.textContent = fmt(t - L.rec.start);
  }
}
function listenPlay() {
  const ep = curEp();
  if (A.mode === 'player') closePlayer(true);
  if (listenPlaying()) { audio.pause(); return; }
  const pos = S.listen.pos[ep] || 0;
  const start = pos >= EP[ep].duration - 1 ? 0 : pos;
  A.mode = 'listen';
  loadEp(ep);
  seekTo(start);
  playAudio();
  keepAwake(true);
  mediaSession(EP[ep].title, EP[ep].show);
  // a user gesture is a good moment to unlock the feedback sound
  if (S.settings.sound && !actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
}
function listenTime() { return isAmbient() ? micElapsed() : (A.mode === 'listen' && A.ep === curEp() ? now() : (S.listen.pos[curEp()] || 0)); }
function captureMoment() {
  if (isAmbient() && (!M.active || M.stopping)) { toast('Start the microphone before capturing nearby sounds.'); return null; }
  const t = listenTime(), ep = isAmbient() ? M.id : curEp();
  if (t < 1) { toast(isAmbient() ? 'Microphone is warming up — try again in a second.' : 'Press play first — a snip saves what you just heard.'); return null; }
  const s = { id: uid(), kind: 'moment', ep, start: Math.max(0, t - S.settings.leadIn), end: t, created: Date.now(), status: 'queue', tags: [], ...(isAmbient() ? { ambient: true } : {}) };
  S.snips.push(s); save();
  L.lastSnip = s.id; L.zone = 'moment';
  buzz(40); beep('snip');
  renderZone(); if (!isAmbient()) renderTape(); updateBadge();
  announce(`Snipped ${fmt(s.start)} to ${fmt(s.end)}.`);
  clearTimeout(L.flashTimer);
  L.flashTimer = setTimeout(() => { if (L.zone === 'moment') { L.zone = 'idle'; renderZone(); updateListenLive(); } }, 4500);
  return s;
}
function startSegment() {
  if (isAmbient() && (!M.active || M.stopping)) { toast('Start the microphone first.'); return; }
  const t = listenTime();
  if (t < 1) { toast(isAmbient() ? 'Microphone is warming up — try again in a second.' : 'Press play first, then triple-tap to start a segment.'); return; }
  clearTimeout(L.flashTimer);
  L.rec = { start: Math.max(0, t - S.settings.leadIn), ep: isAmbient() ? M.id : curEp() };
  L.zone = 'recording';
  buzz([30, 60, 30]); beep('start');
  renderZone(); updateListenLive();
  announce('Recording segment. Triple-tap to end.');
}
function endSegment(auto) {
  if (!L.rec) return;
  const ep = L.rec.ep;
  let end = EP[ep]?.ambient ? micElapsed() : (A.mode === 'listen' && A.ep === ep ? now() : (S.listen.pos[ep] || 0));
  if (end - L.rec.start < 5 && !EP[ep]?.ambient) end = Math.min(EP[ep].duration, L.rec.start + 5);
  if (end - L.rec.start < 1 && EP[ep]?.ambient) end = L.rec.start + 1;
  const s = { id: uid(), kind: 'segment', ep, start: L.rec.start, end, created: Date.now(), status: 'queue', tags: [], ...(EP[ep]?.ambient ? { ambient: true } : {}) };
  S.snips.push(s); save();
  L.rec = null; L.zone = 'idle'; L.lastSnip = s.id;
  buzz([40, 80, 40]); beep('end');
  renderZone(); if (!isAmbient()) renderTape(); updateBadge(); updateListenLive();
  toast(`Segment saved · ${fmt(durOf(s))}${auto ? ' (episode ended)' : ''}`, 'Undo', () => removeSnipHard(s.id));
  announce(`Segment saved, ${fmt(durOf(s))} long.`);
}
function removeSnipHard(id) {
  const oldEp = snip(id)?.ep;
  S.snips = S.snips.filter(s => s.id !== id);
  S.albums.forEach(a => (a.items = a.items.filter(r => !(r.type === 'snip' && r.id === id))));
  save(); updateBadge();
  if (L.lastSnip === id) { L.lastSnip = null; if (L.zone === 'moment') L.zone = 'idle'; }
  if (oldEp && EP[oldEp]?.ambient) removeAmbientIfOrphaned(oldEp);
  if (TAB === 'listen') { renderZone(); if (!isAmbient()) renderTape(); updateListenLive(); }
}
function onZoneTap(e) {
  if (isAmbient() && (!M.active || M.stopping)) return;
  if (e.target.closest('button')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const t = performance.now();
  L.taps = t - L.lastTap < TAP_WINDOW ? L.taps + 1 : 1;
  L.lastTap = t;
  const z = $('#zone'); z.classList.add('pulse'); setTimeout(() => z.classList.remove('pulse'), 120);
  if (L.zone === 'recording') {
    if (L.taps === 3) { L.taps = 0; endSegment(); }
    else if (L.taps === 1) setTimeout(() => { if (L.taps === 1 && L.zone === 'recording' && performance.now() - L.lastTap >= TAP_WINDOW) toast('Triple-tap to end the segment'); }, TAP_WINDOW + 20);
    return;
  }
  if (L.taps === 2) {
    // confirm the snip immediately; a third tap upgrades it to a segment
    const s = captureMoment();
    L.pending = s ? s.id : null;
  } else if (L.taps === 3) {
    if (L.pending) { const id = L.pending; L.pending = null; S.snips = S.snips.filter(x => x.id !== id); save(); updateBadge(); renderTape(); }
    L.taps = 0;
    startSegment();
  } else if (L.taps === 1) {
    setTimeout(() => {
      if (L.taps === 1 && performance.now() - L.lastTap >= TAP_WINDOW && L.zone === 'idle' && Date.now() - L.singleHintAt > 6000) {
        L.singleHintAt = Date.now(); toast('Double-tap to snip · triple-tap for a segment');
      }
    }, TAP_WINDOW + 20);
  }
}
function tapeSeek(e) {
  const t = $('#tape'), r = t.getBoundingClientRect(), ep = curEp();
  const x = clamp((e.clientX - r.left) / r.width, 0, 1) * EP[ep].duration;
  S.listen.pos[ep] = x;
  if (A.mode === 'listen' && A.ep === ep) seekTo(x);
  updateListenLive();
}
function switchEpisode(id) {
  if (L.rec) endSegment();
  if (A.mode === 'listen') { S.listen.pos[curEp()] = now(); audio.pause(); }
  S.listen.ep = id; save();
  L.zone = 'idle'; L.lastSnip = null;
  closeSheet(); renderListen();
  toast(`Switched to ${EP[id].title}`, 'Play', () => listenPlay());
}

/* =====================================================================
   REVIEW — tonight's session
   ===================================================================== */
const partOfDay = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
function clipRow(s, opts = {}) {
  const k = s.kind === 'segment' ? 's' : '';
  const status = opts.status ? `<span class="st">${s.status === 'removed' ? 'Removed' : 'Kept'}</span>` : `<span class="dur">${fmt(durOf(s))}</span>`;
  return `<div style="display:flex;align-items:center;gap:6px">
    <button class="clip" data-act="${opts.act || 'open-queue'}" data-id="${s.id}" ${opts.extra || ''}>
      <span class="bdg ${k}" aria-hidden="true">${s.kind === 'segment' ? '3×' : '2×'}</span>
      <span class="tx"><span class="tt">${esc(titleOf(s))}</span><span class="mono">${fmt(s.start)}–${fmt(s.end)} · ${esc(epLabel(s.ep))}</span>${mwave(s)}</span>
      ${status}
    </button>${opts.more ? `<button class="more" data-act="item-menu" data-type="snip" data-id="${s.id}" data-album="${opts.album || ''}" aria-label="More options for ${esc(titleOf(s))}">${ic('more')}</button>` : ''}</div>`;
}
function renderReview() {
  const q = queue(), total = q.reduce((t, s) => t + durOf(s), 0);
  const shows = [...new Set(q.map(s => epLabel(s.ep)))];
  const recent = S.snips.filter(s => s.status !== 'queue' && s.reviewedAt).sort((a, b) => b.reviewedAt - a.reviewedAt).slice(0, 4);
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long' });
  $('#screen-review').innerHTML = `
    <div class="hd"><div><div class="label muted">${esc(day)} ${partOfDay()}</div><h1>Second Listen</h1></div>
      <button class="iconbtn" data-act="settings" aria-label="Settings">${ic('settings')}</button></div>
    ${q.length ? `<section class="session" aria-label="Session">
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="label">Tonight's session</span><span class="mono" style="color:var(--mutedDark)">auto-built</span></div>
      <h2>${fmt(total)} · ${q.length} snip${q.length === 1 ? '' : 's'}</h2>
      <p>From ${esc(shows.join(', '))} — played back in the order you heard them. Nothing to name, no playlist to set up.</p>
      <div class="strip" aria-hidden="true">${q.map(s => `<i class="${s.kind === 'segment' ? 's' : ''}" style="flex:${Math.max(durOf(s), 12)}"></i>`).join('')}</div>
      <button class="btn session-play" data-act="play-session">${ic('play', 'f s18')} Play session</button>
    </section>
    <div class="sech"><h3>Queue</h3><span class="muted" style="font-size:13px">Tap one to start there</span></div>
    <div class="list">${q.map(s => clipRow(s)).join('')}</div>`
    : `<div class="empty"><h3>All caught up</h3><p>Snips you capture while listening land here, ready to play back in one sitting.</p><button class="btn tan" data-act="tab" data-tab="listen">${ic('headphones', 's18')} Go listen</button></div>`}
    ${recent.length ? `<div class="sech" style="margin-top:22px"><h3>Just reviewed</h3><span class="muted" style="font-size:13px">Removed ones can come back</span></div>
    <div class="list">${recent.map(s => clipRow(s, { status: true, act: s.status === 'removed' ? 'restore' : 'open-single' })).join('')}</div>` : ''}`;
}

/* =====================================================================
   PLAYER — plays snips / quotes back-to-back
   ===================================================================== */
const P = { list: [], i: 0, origin: 'review', albumId: null, quoting: false, anchor: null, sel: null, stats: { kept: 0, removed: 0, quotes: 0 }, done: false, rate: 1, lastWord: null };
const pItem = () => itemOf(P.list[P.i]);
// quotes play with a little context around the words; snips play exactly what was captured
const pRange = () => { const it = pItem(); return P.list[P.i].type === 'quote' ? { start: Math.max(0, it.start - 2.5), end: Math.min(EP[it.ep].duration, it.end + 1) } : { start: it.start, end: it.end }; };
function openPlayer(list, i = 0, origin = 'review', albumId = null) {
  if (M.active) { toast('Stop the microphone first to finish saving your audio.'); return; }
  if (!list.length) return;
  if (L.rec) endSegment();
  if (A.mode === 'listen') { S.listen.pos[curEp()] = now(); save(); }
  audio.pause();
  Object.assign(P, { list, i, origin, albumId, quoting: false, anchor: null, sel: null, done: false, stats: { kept: 0, removed: 0, quotes: 0 } });
  A.mode = 'player';
  $('#player').hidden = false; document.body.classList.add('player-open');
  keepAwake(false);
  playCurrent(true);
}
function closePlayer(silent) {
  audio.pause();
  A.mode = null;
  $('#player').hidden = true; document.body.classList.remove('player-open');
  if (!silent) setTab(TAB, false);
}
function playCurrent(autoplay) {
  const it = pItem();
  if (!it) return finishSession();
  P.quoting = false; P.anchor = null; P.sel = null; P.lastWord = null;
  if (it.ambient && !blobs[it.ep]) { toast('Microphone recording not available in browser storage.'); finishSession(); return; }
  loadEp(it.ep);
  seekTo(pRange().start);
  audio.playbackRate = P.rate;
  renderPlayer();
  if (autoplay) playAudio();
  mediaSession(P.list[P.i].type === 'quote' ? 'Quote' : titleOf(it), epLabel(it.ep));
}
function renderPlayer() {
  const el = $('#player');
  if (P.done) return renderDone();
  const ref = P.list[P.i], it = pItem(), isQ = ref.type === 'quote';
  const k = isQ ? 'q' : it.kind === 'segment' ? 's' : '';
  const kindLabel = isQ ? 'Quote' : it.kind === 'segment' ? '3× Segment' : '2× Moment';
  const head = P.origin === 'review' ? `Session · snip ${P.i + 1} of ${P.list.length}` : P.origin === 'album' ? `${esc(anyAlbum(P.albumId)?.name || 'Album')} · ${P.i + 1} of ${P.list.length}` : 'Playing';
  const pad = isQ ? 1.5 : 0;
  const ss = sentIn(it.ep, it.start - pad, it.end + pad);
  const microphone = !!it.ambient;
  const R0 = pRange(), bars = peaksFor(it.ep, R0.start, R0.end, 56);
  const inReview = P.origin === 'review';
  el.innerHTML = `
    <div class="topbar">
      <button class="iconbtn" data-act="close-player" aria-label="Close player">${ic('back')}</button>
      <span class="label">${head}</span>
      <button class="iconbtn" data-act="player-menu" aria-label="More options">${ic('more')}</button>
    </div>
    <div class="snipcard">
      <div class="row"><span class="kind ${k}">${kindLabel}</span><span class="mono muted">${esc(epLabel(it.ep))}</span></div>
      <h2>${isQ ? '“' + esc(it.text) + '”' : esc(titleOf(it))}</h2>
      ${!isQ && it.tags.length ? `<div class="tags">${it.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="wave" id="pwave" role="slider" tabindex="0" aria-label="Position in snip" aria-valuemin="0" aria-valuemax="${Math.round(durOf(it))}">${bars.map(v => `<i style="height:${Math.round(12 + v * 88)}%"></i>`).join('')}</div>
      <div class="times"><span class="mono" id="pcur">${fmt(R0.start)}</span><button class="speed" data-act="rate" aria-label="Playback speed">${P.rate}×</button><span class="mono muted" id="prem">−${fmt(R0.end - R0.start)}</span></div>
    </div>
      <div class="transcript ${P.quoting ? 'quoting' : ''}" id="ptx">
      <span class="label muted">${microphone ? 'Microphone recording' : P.quoting ? 'Tap the first and last word, or press and hold, then drag' : 'Transcript · tap a sentence to jump'}</span>
      ${microphone ? `<div class="mic-transcript-empty">${ic('mic', 's28')}<b>Sound from around you</b><p>Recorded with your phone microphone. Automatic transcription isn't available for these clips.</p></div>` : ''}
      ${ss.map(s => {
        const out = s.e < it.start + 0.3 || s.s > it.end - 0.3;
        let off = 0;
        const words = s.t.split(' ').map((w, wi) => { const span = `<span class="w" data-s="${s.i}" data-w="${wi}" data-o="${off}">${esc(w)}</span>`; off += w.length + 1; return span; }).join(' ');
        return `<p class="line ${out ? 'out' : ''}" data-s="${s.i}"><span class="sp">${esc(s.sp)}</span>${words}</p>`;
      }).join('')}
      ${!P.quoting && !isQ && !microphone ? `<div class="qhint">${ic('quote', 'f s16')} Want the exact words? Tap Quote, then tap the first and last word.</div>` : ''}
    </div>
    ${P.quoting ? `<div class="quotebar"><button class="btn card" data-act="quote-cancel">Cancel</button><button class="btn ink" data-act="quote-save" id="qsave" ${P.sel ? '' : 'disabled'}>${ic('quote', 'f s18')} Save quote</button></div>` : `
    <div class="ptrans">
      <button class="sm" data-act="p-prev" aria-label="Previous">${ic('prev', 'f s18')}</button>
      <button class="pp" data-act="p-toggle" id="ppbtn" aria-label="Pause">${ic('pause', 'f')}</button>
      <button class="sm" data-act="p-next" aria-label="Next">${ic('next', 'f s18')}</button>
    </div>
    <div class="acts ${isQ || !inReview ? 'three' : ''}">
      ${inReview && !isQ ? `<button class="act" data-act="p-remove">${ic('trash')}Remove</button><button class="act" data-act="p-keep">${ic('bookmark')}Keep</button>` : ''}
      ${!inReview && P.origin === 'album' && P.albumId !== 'kept' ? `<button class="act" data-act="p-unalbum">${ic('x')}Take out</button>` : ''}
      ${!isQ && !microphone ? `<button class="act" data-act="quote-start">${ic('quote', 'f qi')}Quote</button>` : isQ ? `<button class="act" data-act="share-quote" data-id="${it.id}">${ic('share')}Share</button>` : ''}
      <button class="act" data-act="album-sheet" data-type="${ref.type}" data-id="${it.id}">${ic('album')}Album</button>
      ${!microphone && !inReview && !(P.origin === 'album' && P.albumId !== 'kept') ? `<button class="act" data-act="p-goto">${ic('headphones')}Episode</button>` : ''}
    </div>`}`;
  if (P.quoting) paintSelection();
  updatePlayerLive(true);
}
function updatePlayerLive(force) {
  if (A.mode !== 'player' || P.done) return;
  const it = pItem(); if (!it) return;
  const R = pRange(), t = now();
  const prog = clamp((t - R.start) / (R.end - R.start), 0, 1);
  const bars = $$('#pwave i'), on = Math.round(prog * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < on));
  const c = $('#pcur'); if (c) c.textContent = fmt(t);
  const r = $('#prem'); if (r) r.textContent = '−' + fmt(R.end - t);
  const pb = $('#ppbtn');
  if (pb) { const p = !audio.paused; if (pb.dataset.p !== String(p) || force) { pb.dataset.p = p; pb.innerHTML = ic(p ? 'pause' : 'play', 'f'); pb.setAttribute('aria-label', p ? 'Pause' : 'Play'); } }
  if (P.quoting || it.ambient) return;
  // karaoke: highlight current sentence + word
  const sents = EP[it.ep].sentences, si = sents.findIndex(s => t >= s.s && t <= s.e + 0.25);
  $$('#ptx .line').forEach(l => { const on = +l.dataset.s === si; if (on && !l.classList.contains('cur')) { const box = $('#ptx'); if (box && box.scrollHeight > box.clientHeight) box.scrollTo({ top: Math.max(0, l.offsetTop - box.offsetTop - 40), behavior: 'smooth' }); } l.classList.toggle('cur', on); });
  let key = null;
  if (si >= 0) {
    const s = sents[si], ci = clamp((t - s.s) / (s.e - s.s), 0, 1) * s.t.length;
    const ws = $$(`#ptx .w[data-s="${si}"]`);
    let w = ws[0];
    ws.forEach(x => { if (+x.dataset.o <= ci) w = x; });
    if (w) key = si + ':' + w.dataset.w;
    if (key !== P.lastWord) { $$('#ptx .w.now').forEach(x => x.classList.remove('now')); if (w) w.classList.add('now'); P.lastWord = key; }
  }
}
function finishSession() {
  P.done = true; audio.pause(); renderDone();
}
function renderDone() {
  const left = queue().length;
  $('#player').innerHTML = `
    <div class="topbar"><button class="iconbtn" data-act="close-player" aria-label="Close">${ic('x')}</button><span class="label">${P.origin === 'review' ? 'Session complete' : 'Finished'}</span><span style="width:44px"></span></div>
    <div class="done">
      <div class="check" style="background:var(--ink)">${ic('check')}</div>
      <h2>${P.origin === 'review' ? 'That’s tonight’s listen.' : 'All played.'}</h2>
      ${P.origin === 'review' ? `<div class="stats"><div><b>${P.stats.kept}</b>kept</div><div><b>${P.stats.removed}</b>removed</div><div><b>${P.stats.quotes}</b>quotes</div></div>
      <p class="muted">${left ? `${left} snip${left === 1 ? '' : 's'} still waiting in your queue.` : 'Your queue is empty.'}</p>` : ''}
      <button class="btn ink" data-act="done-library">${ic('grid', 's18')} Open Library</button>
      <button class="btn card" data-act="close-player">Back</button>
    </div>`;
}
function decide(status) {
  const it = pItem(); if (!it || P.list[P.i].type !== 'snip') return;
  const prev = it.status;
  it.status = status; it.reviewedAt = Date.now(); save(); updateBadge();
  P.stats[status === 'kept' ? 'kept' : 'removed']++;
  const id = it.id, label = titleOf(it);
  toast(status === 'kept' ? `Kept “${label}”` : `Removed “${label}”`, 'Undo', () => {
    const s = snip(id); if (!s) return;
    s.status = prev; delete s.reviewedAt; save(); updateBadge();
    P.stats[status === 'kept' ? 'kept' : 'removed']--;
    const idx = P.list.findIndex(r => r.id === id);
    if (A.mode === 'player' && idx >= 0) { P.done = false; P.i = idx; playCurrent(true); }
    if (TAB === 'review') renderReview();
  });
  nextItem(true);
}
function nextItem(auto) {
  if (P.i < P.list.length - 1) { P.i++; playCurrent(true); }
  else finishSession();
}

/* ----- quotes ----- */
function wordTime(si, wi, endOf) {
  const s = EP[pItem().ep].sentences[si], words = s.t.split(' ');
  let off = 0; for (let k = 0; k < wi; k++) off += words[k].length + 1;
  const ci = endOf ? off + words[wi].length : off;
  return s.s + (s.e - s.s) * ci / s.t.length;
}
function paintSelection() {
  $$('#ptx .w').forEach(w => w.classList.remove('sel', 'anchor', 'now'));
  if (P.anchor && !P.sel) { const a = $(`#ptx .w[data-s="${P.anchor[0]}"][data-w="${P.anchor[1]}"]`); if (a) a.classList.add('anchor'); }
  if (P.sel) {
    const [a, b] = P.sel, key = w => [+w.dataset.s, +w.dataset.w];
    $$('#ptx .w').forEach(w => { const k = key(w); const ge = k[0] > a[0] || (k[0] === a[0] && k[1] >= a[1]); const le = k[0] < b[0] || (k[0] === b[0] && k[1] <= b[1]); if (ge && le) w.classList.add('sel'); });
  }
  const sv = $('#qsave'); if (sv) sv.disabled = !P.sel;
}
function selText() {
  const it = pItem(), [a, b] = P.sel, out = [];
  for (let si = a[0]; si <= b[0]; si++) {
    const words = EP[it.ep].sentences[si].t.split(' ');
    const from = si === a[0] ? a[1] : 0, to = si === b[0] ? b[1] : words.length - 1;
    out.push(words.slice(from, to + 1).join(' '));
  }
  return out.join(' ').replace(/^[“"'(]+/, '').replace(/[,;:”"')]+$/, '');
}
const wordKey = w => [+w.dataset.s, +w.dataset.w];
const orderSel = (a, k) => (k[0] < a[0] || (k[0] === a[0] && k[1] < a[1]) ? [k, a] : [a, k]);
function onWordTap(w) {
  const k = wordKey(w);
  if (!P.anchor || P.sel) { P.anchor = k; P.sel = null; }
  else P.sel = orderSel(P.anchor, k);
  paintSelection();
}
/* drag across words to select a quote; a plain tap still goes through onWordTap.
   Touch: press and hold a word (~350ms) to start, so an ordinary swipe still scrolls the transcript.
   Mouse: dragging starts immediately (it never scrolls). */
const HOLD_MS = 350, HOLD_SLOP = 10;
const QD = { id: null, start: null, active: false, moved: false, x0: 0, y0: 0, x: 0, y: 0, raf: 0, timer: 0, suppressClick: false };
function quoteDragStart(e, w) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  quoteDragStop();
  Object.assign(QD, { id: e.pointerId, start: wordKey(w), active: false, moved: false, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY });
  // touch pointers are implicitly captured by the word; release so elementFromPoint tracking is clean
  if (w.hasPointerCapture?.(e.pointerId)) w.releasePointerCapture(e.pointerId);
  window.addEventListener('pointermove', quoteDragMove);
  window.addEventListener('pointerup', quoteDragEnd);
  window.addEventListener('pointercancel', quoteDragEnd);
  if (e.pointerType === 'mouse') quoteDragActivate(false);
  else QD.timer = setTimeout(() => quoteDragActivate(true), HOLD_MS);
}
function quoteDragActivate(byHold) {
  QD.active = true;
  if (byHold) {
    // the hold itself selects the pressed word, so letting go right away still gives a one-word quote
    P.anchor = QD.start; P.sel = [QD.start, QD.start]; QD.moved = true;
    paintSelection();
    navigator.vibrate?.(10);
  }
  QD.raf = requestAnimationFrame(quoteDragTick);
}
function quoteDragUpdate() {
  const w = document.elementFromPoint(QD.x, QD.y)?.closest('#ptx.quoting .w');
  if (!w) return;
  const k = wordKey(w);
  if (!QD.moved && k[0] === QD.start[0] && k[1] === QD.start[1]) return;
  QD.moved = true;
  P.anchor = QD.start; P.sel = orderSel(QD.start, k);
  paintSelection();
}
function quoteDragMove(ev) {
  if (ev.pointerId !== QD.id) return;
  QD.x = ev.clientX; QD.y = ev.clientY;
  if (!QD.active) {
    // moved before the hold finished: it's a scroll, let the browser have it
    if (Math.hypot(QD.x - QD.x0, QD.y - QD.y0) > HOLD_SLOP) quoteDragStop();
    return;
  }
  quoteDragUpdate();
}
// once a hold has started a selection, stop the finger from also scrolling the page
document.addEventListener('touchmove', e => { if (QD.active) e.preventDefault(); }, { passive: false });
// Android fires contextmenu on long-press; don't let it pop up over the transcript
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#ptx.quoting')) e.preventDefault(); });
function quoteDragTick() {
  if (!QD.active) return;
  // auto-scroll the transcript while the finger rests near its top or bottom edge
  const box = $('#ptx');
  if (box && QD.moved) {
    const r = box.getBoundingClientRect(), edge = 36;
    const dy = QD.y < r.top + edge ? -1 : QD.y > r.bottom - edge ? 1 : 0;
    if (dy) { box.scrollTop += dy * 6; quoteDragUpdate(); }
  }
  QD.raf = requestAnimationFrame(quoteDragTick);
}
function quoteDragStop() {
  clearTimeout(QD.timer); cancelAnimationFrame(QD.raf);
  window.removeEventListener('pointermove', quoteDragMove);
  window.removeEventListener('pointerup', quoteDragEnd);
  window.removeEventListener('pointercancel', quoteDragEnd);
  QD.id = null; QD.active = false;
}
function quoteDragEnd(ev) {
  if (ev.pointerId !== QD.id) return;
  // a hold or drag that set the selection shouldn't also count as a tap on the word it ended on
  if (QD.active && QD.moved) { QD.suppressClick = true; setTimeout(() => (QD.suppressClick = false), 400); }
  quoteDragStop();
}
function saveQuoteSheet() {
  const it = pItem(), text = selText(), [a, b] = P.sel;
  const draft = { text, ep: it.ep, start: wordTime(a[0], a[1], false), end: wordTime(b[0], b[1], true), albums: new Set(albumsWith('snip', it.id).map(x => x.id)) };
  const render = () => {
    openSheet(`
      <div class="sh"><h2>Save as quote</h2><span class="mono muted">from ${fmt(draft.start)}</span></div>
      <div class="qcard" style="background:var(--paper)">${ic('quote', 'f')}<blockquote>“${esc(draft.text)}”</blockquote><div class="foot"><span class="mono">${esc(epLabel(draft.ep))} · ${fmt(draft.start)}</span></div></div>
      <span class="label muted">Add to album</span>
      <div class="chips">${S.albums.map(al => `<button class="chip ${draft.albums.has(al.id) ? 'on' : ''}" data-qa="${al.id}" aria-pressed="${draft.albums.has(al.id)}">${draft.albums.has(al.id) ? ic('check', 's16') : ''}${esc(al.name)}</button>`).join('')}</div>
      <button class="btn ink" id="qconfirm">${ic('quote', 'f s18')} Save quote</button>`);
    $$('[data-qa]').forEach(b => (b.onclick = () => { const id = b.dataset.qa; draft.albums.has(id) ? draft.albums.delete(id) : draft.albums.add(id); render(); }));
    $('#qconfirm').onclick = () => {
      const q = { id: uid(), ep: draft.ep, start: draft.start, end: draft.end, text: draft.text, created: Date.now(), tags: [], from: it.id };
      S.quotes.push(q);
      draft.albums.forEach(id => album(id)?.items.push({ type: 'quote', id: q.id }));
      save(); closeSheet();
      P.quoting = false; P.anchor = null; P.sel = null; P.stats.quotes++;
      renderPlayer();
      toast('Quote saved', 'View', () => { closePlayer(true); LIB.view = 'home'; LIB.seg = 'quotes'; setTab('library'); });
    };
  };
  render();
}

/* ----- album sheet (snip or quote) ----- */
function albumSheet(type, id, onDone) {
  const it = type === 'quote' ? quoteById(id) : snip(id); if (!it) return;
  const ents = entsIn(it.ep, it.start - (type === 'quote' ? 1.5 : 0), it.end + (type === 'quote' ? 1.5 : 0));
  const loc = EP[it.ep].location;
  const sugg = [...ents.map(e => e.label)];
  if (loc && !sugg.includes(loc)) sugg.push(loc);
  const draft = { tags: new Set(it.tags || []), albums: new Set(albumsWith(type, id).map(a => a.id)), creating: false };
  const typeIcon = l => { const e = EP[it.ep].entities.find(x => x.label === l); return e ? { place: 'pin', food: 'food', person: 'users' }[e.type] || 'tag' : 'pin'; };
  const render = () => {
    openSheet(`
      <div class="sh"><div><h2>Add to album</h2><div class="mono muted">${type === 'quote' ? 'Quote' : it.kind === 'segment' ? 'Segment' : 'Snip'} · ${esc(type === 'quote' ? '“' + it.text.slice(0, 32) + (it.text.length > 32 ? '…' : '') + '”' : titleOf(it))}</div></div>
        <button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
      ${it.ambient ? `<p class="muted" style="margin:0;font-size:13px">A microphone recording has no automatic transcript or labels. You can still save it in any album.</p>` : `<div class="slabel c">${ic('sparkles', 's16')}<span class="label">Labels heard in this ${type === 'quote' ? 'quote' : 'snip'}</span></div>`}
      <div class="chips">${sugg.map(l => `<button class="chip sug ${draft.tags.has(l) ? 'on' : ''}" data-tag="${esc(l)}" aria-pressed="${draft.tags.has(l)}">${ic(draft.tags.has(l) ? 'check' : typeIcon(l), 's16')}${esc(l)}</button>`).join('')}</div>
      <span class="label muted">Albums</span>
      <div>
        ${S.albums.map(a => { const on = draft.albums.has(a.id); return `<button class="arow" data-al="${a.id}" role="checkbox" aria-checked="${on}">
          <span class="cover" style="${cv(a.colors)};width:48px;height:48px;border-radius:12px" aria-hidden="true"></span>
          <span class="tx"><b>${esc(a.name)}</b><small>${esc(albumMeta(a).text)}</small></span>
          <span class="ck ${on ? 'on' : ''}">${ic('check')}</span></button>`; }).join('')}
      </div>
      ${draft.creating ? `<form class="field" id="newalb"><input id="newname" placeholder="Album name" maxlength="40" aria-label="New album name" autocomplete="off"><button class="btn ink" style="width:auto">Add</button></form>`
        : `<button class="btn ghost" id="mknew">${ic('plus', 's18')} New album</button>`}
      <button class="btn ink" id="aldone">${doneLabel()}</button>`);
    $$('[data-tag]').forEach(b => (b.onclick = () => { const t = b.dataset.tag; draft.tags.has(t) ? draft.tags.delete(t) : draft.tags.add(t); render(); }));
    $$('[data-al]').forEach(b => (b.onclick = () => { const a = b.dataset.al; draft.albums.has(a) ? draft.albums.delete(a) : draft.albums.add(a); render(); }));
    const mk = $('#mknew'); if (mk) mk.onclick = () => { draft.creating = true; render(); setTimeout(() => $('#newname')?.focus(), 50); };
    const f = $('#newalb'); if (f) f.onsubmit = ev => {
      ev.preventDefault(); const name = $('#newname').value.trim(); if (!name) return;
      const a = { id: uid(), name, colors: COLORS[S.albums.length % COLORS.length], created: Date.now(), items: [] };
      S.albums.push(a); draft.albums.add(a.id); draft.creating = false; save(); render();
    };
    $('#aldone').onclick = () => {
      it.tags = [...draft.tags];
      S.albums.forEach(a => {
        const has = a.items.some(r => r.type === type && r.id === id);
        if (draft.albums.has(a.id) && !has) a.items.push({ type, id });
        if (!draft.albums.has(a.id) && has) a.items = a.items.filter(r => !(r.type === type && r.id === id));
      });
      save(); closeSheet();
      const names = S.albums.filter(a => draft.albums.has(a.id)).map(a => a.name);
      onDone && onDone(names);
    };
  };
  const doneLabel = () => { const n = S.albums.filter(a => draft.albums.has(a.id)); return n.length ? `Done · in ${n.length === 1 ? esc(n[0].name) : n.length + ' albums'}` : 'Done'; };
  render();
}

/* =====================================================================
   LIBRARY — albums & quotes
   ===================================================================== */
const LIB = { view: 'home', seg: 'albums', id: null, filter: 'all', q: '' };
const SMART = { places: ['Places', 'pin', 'place'], food: ['Food', 'food', 'food'], people: ['People', 'users', 'person'], shows: ['By show', 'headphones', null] };
function tile(a) {
  const m = albumMeta(a);
  return `<button class="tile" data-act="open-album" data-id="${a.id}">
    <div class="stack"><div class="art" style="${cv(a.colors)}"><div class="tapeband" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="height:${20 + Math.abs(Math.sin(i * 1.7 + a.name.length)) * 60}%"></i>`).join('')}</div></div></div>
    <b>${esc(a.name)}</b><small>${esc(m.text)}${m.secs ? ' · ' + fmt(m.secs) : ''}</small></button>`;
}
function quoteCard(q, dark) {
  return `<button class="qcard ${dark ? 'dark' : ''}" data-act="open-quote" data-id="${q.id}">${ic('quote', 'f')}<blockquote>“${esc(q.text)}”</blockquote><div class="foot"><span class="mono">${esc(epLabel(q.ep))} · ${fmt(q.start)}</span>${ic('share', 's18')}</div></button>`;
}
const MQ_COLORS = ['butter', 'card', 'cobaltSoft', 'tangerineSoft', 'sage', 'card'];
function libHeader() {
  return `<div class="hd"><h1>Library</h1><div class="hstack">
      <button class="iconbtn" data-act="lib-search" aria-label="Search snips and quotes">${ic('search')}</button>
      <button class="iconbtn ink" data-act="new-album" aria-label="New album">${ic('plus')}</button></div></div>
    <div class="seg" role="group" aria-label="Library view">
      <button data-act="lib-seg" data-seg="albums" aria-pressed="${LIB.seg === 'albums'}">Albums</button>
      <button data-act="lib-seg" data-seg="quotes" aria-pressed="${LIB.seg === 'quotes'}">Quotes</button></div>`;
}
function renderLibrary() {
  const el = $('#screen-library');
  if (LIB.view === 'album') return renderAlbum(el);
  if (LIB.view === 'smart') return renderSmart(el);
  if (LIB.view === 'search') return renderSearch(el);
  if (LIB.seg === 'quotes') {
    const qs = [...S.quotes].sort((a, b) => b.created - a.created);
    const [first, ...rest] = qs, cols = [[], []];
    rest.forEach((q, i) => cols[i % 2].push(`<button class="mq ${MQ_COLORS[i % MQ_COLORS.length] === 'card' ? 'plain' : ''}" style="--c:var(--${MQ_COLORS[i % MQ_COLORS.length]})" data-act="open-quote" data-id="${q.id}"><blockquote>“${esc(q.text)}”</blockquote><span class="mono">${esc(epLabel(q.ep))}</span></button>`));
    el.innerHTML = libHeader() + `
      <div class="sech"><h3>${qs.length} saved quote${qs.length === 1 ? '' : 's'}</h3><span class="muted" style="font-size:13px">Newest first</span></div>
      ${first ? quoteCard(first, true) + `<div class="masonry"><div>${cols[0].join('')}</div><div>${cols[1].join('')}</div></div>`
        : `<div class="empty"><h3>No quotes yet</h3><p>While playing a snip in Second Listen, tap Quote and pick the words you loved.</p></div>`}`;
    return;
  }
  el.innerHTML = libHeader() + `
    <div class="chips" style="margin-bottom:18px">${Object.entries(SMART).map(([k, [l, i]]) => `<button class="chip" data-act="open-smart" data-id="${k}">${ic(i, 's16')}${l}</button>`).join('')}</div>
    <div class="sech"><h3>Your albums</h3><span class="muted" style="font-size:13px">${S.albums.length + 1} albums</span></div>
    <div class="grid">${tile(keptAlbum())}${[...S.albums].sort((a, b) => b.created - a.created).map(tile).join('')}
      <button class="tile new" data-act="new-album"><div class="stack"><div class="art">${ic('plus', 's28')}</div></div><b>New album</b><small>Group snips & quotes</small></button></div>`;
}
function itemRow(ref, albumId) {
  const it = itemOf(ref); if (!it) return '';
  if (ref.type === 'quote') return `<div style="display:flex;gap:6px;align-items:flex-start"><div style="flex:1">${quoteCard(it)}</div><button class="more" data-act="item-menu" data-type="quote" data-id="${it.id}" data-album="${albumId || ''}" aria-label="More options for quote">${ic('more')}</button></div>`;
  return clipRow(it, { act: 'play-in-album', more: true, album: albumId, extra: `data-album="${albumId || ''}"` });
}
function renderAlbum(el) {
  const a = anyAlbum(LIB.id);
  if (!a) { LIB.view = 'home'; return renderLibrary(); }
  const its = liveItems(a), m = albumMeta(a);
  const shown = its.filter(r => LIB.filter === 'all' || (LIB.filter === 'snips' ? r.type === 'snip' : r.type === 'quote'));
  const desc = a.virtual ? 'Everything you’ve kept, newest first. Fills itself as you review.' : `Created ${when(a.created)}.`;
  el.innerHTML = `
    <div class="hero" style="${cv(a.colors)}">
      <div class="topbar"><button class="iconbtn" data-act="lib-back" aria-label="Back to Library">${ic('back')}</button>
        ${a.virtual ? '<span></span>' : `<button class="iconbtn" data-act="album-menu" aria-label="Album options">${ic('more')}</button>`}</div>
      <div class="label" style="margin-top:14px">${a.virtual ? 'Automatic album' : 'Album'}</div>
      <h1>${esc(a.name)}</h1>
      <p>${esc(desc)}<br>${esc(m.text)}${m.secs ? ' · ' + fmt(m.secs) : ''}</p>
      <div class="hstack"><button class="btn ink" data-act="play-album" ${its.length ? '' : 'disabled'}>${ic('play', 'f s16')} Play album</button>
        <button class="btn card" data-act="share-album" ${its.length ? '' : 'disabled'}>${ic('share', 's16')} Share</button></div>
    </div>
    <div class="sheetlist">
      <div class="chips" style="margin-bottom:12px">${[['all', 'All · ' + its.length], ['snips', 'Snips'], ['quotes', 'Quotes']].map(([k, l]) => `<button class="chip ${LIB.filter === k ? 'on' : ''}" data-act="album-filter" data-f="${k}" aria-pressed="${LIB.filter === k}">${l}</button>`).join('')}</div>
      <div class="list">${shown.length ? shown.map(r => itemRow(r, a.id)).join('') : `<div class="empty"><h3>Nothing here yet</h3><p>${its.length ? 'Try another filter.' : 'Add snips from the Review player with the Album button.'}</p></div>`}</div>
    </div>`;
}
function smartGroups(kind) {
  const items = [...kept().map(s => ({ type: 'snip', it: s })), ...S.quotes.map(q => ({ type: 'quote', it: q }))];
  const groups = new Map();
  const put = (k, v) => { if (!groups.has(k)) groups.set(k, []); if (!groups.get(k).some(x => x.it.id === v.it.id)) groups.get(k).push(v); };
  items.forEach(x => {
    if (kind === 'shows') return put(EP[x.it.ep].show, x);
    const want = SMART[kind][2];
    const pad = x.type === 'quote' ? 1.5 : 0;
    entsIn(x.it.ep, x.it.start - pad, x.it.end + pad).filter(e => e.type === want).forEach(e => put(e.label, x));
    (x.it.tags || []).forEach(t => { const e = EP[x.it.ep].entities.find(z => z.label === t); if ((e && e.type === want) || (!e && want === 'place' && t === EP[x.it.ep].location)) put(t, x); });
  });
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}
function renderSmart(el) {
  const [label, icon] = SMART[LIB.id], groups = smartGroups(LIB.id);
  el.innerHTML = `
    <div class="topbar" style="margin-bottom:12px"><button class="iconbtn" data-act="lib-back" aria-label="Back to Library">${ic('back')}</button><span class="label muted">Smart album</span><span style="width:44px"></span></div>
    <div class="hd" style="margin-bottom:6px"><h1 style="display:flex;align-items:center;gap:10px">${ic(icon, 's28')}${label}</h1></div>
    <p class="muted" style="margin:0 0 6px;font-size:14px">Built automatically from what was said in everything you’ve kept.</p>
    ${groups.length ? groups.map(([g, xs]) => `<div class="group"><h3>${esc(g)}</h3><span class="mono muted">${xs.length}</span></div>
      <div class="list">${xs.map(x => (x.type === 'quote' ? quoteCard(x.it) : clipRow(x.it, { act: 'open-single' }))).join('')}</div>`).join('')
      : `<div class="empty" style="margin-top:16px"><h3>Nothing yet</h3><p>Keep a few snips and they’ll be sorted here.</p></div>`}`;
}
function searchResults() {
  const q = LIB.q.trim().toLowerCase();
  const textOf = it => sentIn(it.ep, it.start, it.end).map(s => s.t).join(' ');
  const hits = !q ? [] : [
    ...S.snips.filter(s => s.status !== 'removed' && (titleOf(s) + ' ' + textOf(s) + ' ' + EP[s.ep].show + ' ' + (s.tags || []).join(' ')).toLowerCase().includes(q)).map(s => clipRow(s, { act: 'open-single' })),
    ...S.quotes.filter(x => (x.text + ' ' + EP[x.ep].show).toLowerCase().includes(q)).map(x => quoteCard(x)),
  ];
  const box = $('#sresults'); if (!box) return;
  box.innerHTML = q ? (hits.length ? hits.join('') : `<div class="empty"><h3>No matches</h3><p>Search looks through transcripts too — try “coffee” or “market”.</p></div>`)
    : `<p class="muted" style="font-size:14px">Searches titles, transcripts, labels and quotes. Try “coffee”, “Rosa” or “market”.</p>`;
}
function renderSearch(el) {
  el.innerHTML = `
    <div class="topbar" style="margin-bottom:12px"><button class="iconbtn" data-act="lib-back" aria-label="Back to Library">${ic('back')}</button><span class="label muted">Search</span><span style="width:44px"></span></div>
    <form class="search" id="sform" role="search">${ic('search', 's18')}<input id="sinput" type="search" placeholder="Search everything you saved" value="${esc(LIB.q)}" aria-label="Search snips and quotes" autocomplete="off"></form>
    <div class="list" id="sresults" aria-live="polite"></div>`;
  const inp = $('#sinput');
  inp.oninput = () => { LIB.q = inp.value; searchResults(); };
  $('#sform').onsubmit = e => { e.preventDefault(); inp.blur(); };
  searchResults();
}
function newAlbumSheet(after) {
  const d = { name: '', colors: COLORS[S.albums.length % COLORS.length] };
  openSheet(`<div class="sh"><h2>New album</h2><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    <form id="naf" style="display:flex;flex-direction:column;gap:14px">
      <input id="nan" class="field" style="min-height:48px;border-radius:14px;border:1px solid var(--line);padding:0 14px;background:var(--paper)" placeholder="e.g. Weekend ideas" maxlength="40" aria-label="Album name" autocomplete="off">
      <span class="label muted">Cover</span>
      <div class="swatches">${COLORS.map((c, i) => `<button type="button" class="sw" style="${cv(c)}" data-sw="${i}" aria-label="Cover ${i + 1}" aria-pressed="${i === S.albums.length % COLORS.length}"></button>`).join('')}</div>
      <button class="btn ink" type="submit">Create album</button></form>`);
  $$('[data-sw]').forEach(b => (b.onclick = () => { d.colors = COLORS[+b.dataset.sw]; $$('[data-sw]').forEach(x => x.setAttribute('aria-pressed', x === b)); }));
  setTimeout(() => $('#nan')?.focus(), 60);
  $('#naf').onsubmit = e => {
    e.preventDefault(); const name = $('#nan').value.trim();
    if (!name) { $('#nan').focus(); toast('Give the album a name'); return; }
    const a = { id: uid(), name, colors: d.colors, created: Date.now(), items: [] };
    S.albums.push(a); save(); closeSheet();
    if (after) after(a); else { LIB.view = 'album'; LIB.id = a.id; LIB.filter = 'all'; renderLibrary(); toast(`Created “${name}”. Add snips from the Review player.`); }
  };
}
function quoteSheet(id) {
  const q = quoteById(id); if (!q) return;
  const ins = albumsWith('quote', id);
  openSheet(`<div class="sh"><span style="color:var(--tangerine)">${ic('quote', 'f s28')}</span><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    <p class="bigquote">“${esc(q.text)}”</p>
    <div class="mono muted">${esc(epLabel(q.ep))} · ${esc(EP[q.ep].title)} · ${fmt(q.start)}</div>
    ${ins.length ? `<div class="chips">${ins.map(a => `<span class="chip">${ic('album', 's16')}${esc(a.name)}</span>`).join('')}</div>` : ''}
    <button class="btn ink" data-act="play-quote" data-id="${id}">${ic('play', 'f s16')} Hear it in context</button>
    <div class="hstack"><button class="btn card" data-act="share-quote" data-id="${id}">${ic('share', 's16')} Share</button><button class="btn card" data-act="quote-album" data-id="${id}">${ic('album', 's16')} Album</button></div>
    <button class="btn" style="color:#B3261E" data-act="delete-quote" data-id="${id}">${ic('trash', 's16')} Delete quote</button>`);
}

/* ---------- share / copy ---------- */
async function shareText(text, title) {
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Copied — paste it anywhere'); return; } catch (e) {}
  openSheet(`<div class="sh"><h2>Share</h2><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    <p class="muted" style="margin:0">Select and copy this text:</p><textarea readonly style="min-height:160px;border-radius:14px;border:1px solid var(--line);padding:12px;font:15px/1.4 var(--body);background:var(--paper)">${esc(text)}</textarea>`);
}
const quoteShareText = q => `“${q.text}”\n— ${EP[q.ep].show}, Ep. ${EP[q.ep].number} (${EP[q.ep].title}) at ${fmt(q.start)}\nSaved with Second Listen`;
function albumShareText(a) {
  const lines = liveItems(a).map(r => { const it = itemOf(r); return r.type === 'quote' ? `• “${it.text}” — ${epLabel(it.ep)} at ${fmt(it.start)}` : `• ${titleOf(it)} — ${epLabel(it.ep)}, ${fmt(it.start)}–${fmt(it.end)}`; });
  return `${a.name} (Second Listen album)\n${lines.join('\n')}`;
}

/* ---------- sheets & dialogs ---------- */
let sheetReturn = null;
function openSheet(html) {
  const root = $('#sheet-root');
  if (!root.innerHTML) sheetReturn = document.activeElement;
  clearToast();
  root.innerHTML = `<div class="backdrop" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab" aria-hidden="true"></div>${html}</div>`;
  const first = root.querySelector('.sheet button, .sheet input'); if (first && !first.matches('input')) first.focus({ preventScroll: true });
}
function closeSheet() { $('#sheet-root').innerHTML = ''; try { sheetReturn && sheetReturn.focus({ preventScroll: true }); } catch (e) {} sheetReturn = null; }
function confirmDialog(title, body, okLabel, onOk) {
  const root = $('#sheet-root');
  root.insertAdjacentHTML('beforeend', `<div class="backdrop top" id="dlgb"></div><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlgt" id="dlg"><h2 id="dlgt">${esc(title)}</h2><p>${esc(body)}</p><div class="hstack"><button class="btn card" id="dlgno">Cancel</button><button class="btn ink" id="dlgok">${esc(okLabel)}</button></div></div>`);
  const close = () => { $('#dlg')?.remove(); $('#dlgb')?.remove(); };
  $('#dlgno').onclick = close; $('#dlgb').onclick = close;
  $('#dlgok').onclick = () => { close(); onOk(); };
  $('#dlgok').focus();
}
function renameDialog(title, value, onOk) {
  openSheet(`<div class="sh"><h2>${esc(title)}</h2><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    <form id="rnf" style="display:flex;flex-direction:column;gap:12px"><input id="rni" style="min-height:48px;border-radius:14px;border:1px solid var(--line);padding:0 14px;background:var(--paper)" value="${esc(value)}" maxlength="60" aria-label="Name" autocomplete="off"><button class="btn ink">Save</button></form>`);
  const i = $('#rni'); setTimeout(() => { i.focus(); i.select(); }, 60);
  $('#rnf').onsubmit = e => { e.preventDefault(); onOk(i.value.trim()); closeSheet(); };
}

/* ---------- edit a saved snip's time boundaries without changing its ID or albums ---------- */
function editSnipSheet(id) {
  const s = snip(id);
  if (!s) return;
  const ep = EP[s.ep];
  if (!ep) return;
  // The editing sheet never alters the original file or its transcript timestamps.
  // Pausing prevents the current player from advancing while the user adjusts the range.
  if (A.mode === 'player') audio.pause();
  const minimum = 1; // each saved clip must contain at least one second of audio
  const draft = { start: s.start, end: s.end };
  openSheet(`<div class="sh"><h2>Adjust saved clip</h2><button class="iconbtn" data-act="close-sheet" aria-label="Cancel editing">${ic('x', 's18')}</button></div>
    <p class="muted" style="margin:0">${s.ambient ? 'Trim the microphone recording within the time your mic was on. Audio before you started the mic cannot be recovered.' : 'Moved the capture too late or too early? Adjust the clip boundaries to include the full sentence. The original podcast is unchanged.'}</p>
    <div class="trim-field"><label for="trim-start"><b>Start</b><output id="trim-start-time" for="trim-start">${fmt(draft.start)}</output></label>
      <input id="trim-start" type="range" min="0" max="${Math.max(0, ep.duration - minimum)}" step="0.5" value="${draft.start}" aria-label="Clip start time">
      <div class="trim-nudge"><button type="button" id="trim-start-minus">−5 s</button><button type="button" id="trim-start-plus">+5 s</button></div></div>
    <div class="trim-field"><label for="trim-end"><b>End</b><output id="trim-end-time" for="trim-end">${fmt(draft.end)}</output></label>
      <input id="trim-end" type="range" min="${minimum}" max="${ep.duration}" step="0.5" value="${draft.end}" aria-label="Clip end time">
      <div class="trim-nudge"><button type="button" id="trim-end-minus">−5 s</button><button type="button" id="trim-end-plus">+5 s</button></div></div>
    <p class="mono" id="trim-duration" aria-live="polite" style="margin:0"></p>
    <div class="trim-context" id="trim-context"></div>
    <div class="hstack"><button class="btn card" type="button" data-act="close-sheet">Cancel</button><button class="btn ink" type="button" id="trim-save">Save changes</button></div>`);
  const start = $('#trim-start'), end = $('#trim-end');
  const roundHalf = v => Math.round(v * 2) / 2;
  const contextAt = t => {
    const ss = ep.sentences;
    const hit = ss.find(x => t >= x.s && t < x.e) || ss.find(x => x.s >= t) || ss[ss.length - 1];
    return hit ? hit.t : (s.ambient ? 'No transcript for microphone audio' : '');
  };
  const repaint = () => {
    start.value = draft.start; end.value = draft.end;
    $('#trim-start-time').textContent = fmt(draft.start);
    $('#trim-end-time').textContent = fmt(draft.end);
    $('#trim-duration').textContent = `Selected ${fmt(draft.start)}–${fmt(draft.end)} · ${fmt(draft.end - draft.start)} long`;
    $('#trim-context').innerHTML = `<div><strong>Near start</strong><p>${esc(contextAt(draft.start))}</p></div><div><strong>Near end</strong><p>${esc(contextAt(draft.end))}</p></div>`;
    $('#trim-start-minus').disabled = draft.start <= 0;
    $('#trim-start-plus').disabled = draft.start >= draft.end - minimum;
    $('#trim-end-minus').disabled = draft.end <= draft.start + minimum;
    $('#trim-end-plus').disabled = draft.end >= ep.duration;
  };
  const setStart = value => { draft.start = roundHalf(clamp(value, 0, draft.end - minimum)); repaint(); };
  const setEnd = value => { draft.end = roundHalf(clamp(value, draft.start + minimum, ep.duration)); repaint(); };
  start.addEventListener('input', () => setStart(Number(start.value)));
  end.addEventListener('input', () => setEnd(Number(end.value)));
  $('#trim-start-minus').onclick = () => setStart(draft.start - 5);
  $('#trim-start-plus').onclick = () => setStart(draft.start + 5);
  $('#trim-end-minus').onclick = () => setEnd(draft.end - 5);
  $('#trim-end-plus').onclick = () => setEnd(draft.end + 5);
  $('#trim-save').onclick = () => {
    if (!(draft.start >= 0 && draft.end <= ep.duration && draft.end - draft.start >= minimum)) {
      toast('Clip must be at least one second long and inside the episode'); return;
    }
    s.start = draft.start; s.end = draft.end;
    save(); closeSheet();
    if (A.mode === 'player' && !P.done && P.list[P.i]?.type === 'snip' && P.list[P.i].id === id) {
      seekTo(s.start); renderPlayer(); // player remains paused, ready to play the edited range
    }
    if (TAB === 'review') renderReview();
    if (TAB === 'library') renderLibrary();
    toast(`Clip updated · ${fmt(s.start)}–${fmt(s.end)}`);
  };
  repaint();
}

/* ---------- settings & onboarding ---------- */
function settingsSheet() {
  const s = S.settings;
  const tg = (k, label, sub) => `<div class="set"><div><b>${label}</b><small>${sub}</small></div><button class="toggle" role="switch" aria-checked="${s[k]}" data-set="${k}" aria-label="${label}"></button></div>`;
  openSheet(`<div class="sh"><h2>Settings</h2><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    <div class="set"><div><b>Snip lead-in</b><small>How much a double-tap reaches back</small></div><div class="segs" role="group" aria-label="Snip lead-in">${[10, 20, 30].map(v => `<button data-lead="${v}" aria-pressed="${s.leadIn === v}">${v} s</button>`).join('')}</div></div>
    ${tg('haptics', 'Vibrate on capture', canVibrate ? 'A short buzz confirms each snip' : 'This browser can’t vibrate (iPhone Safari) — the tick below covers it')}
    ${tg('sound', 'Soft tick on capture', 'A quiet tone so you know it saved without looking')}
    ${tg('captions', 'Live captions', 'Show the line being spoken under the capture area')}
    <button class="btn card" data-act="show-onb">How Second Listen works</button>
    <button class="btn" style="color:#B3261E" data-act="reset">${ic('replay', 's16')} Reset demo data</button>
    <p class="muted" style="font-size:12px;margin:0">Slow Roads and Field Notes are fictional demo shows voiced with synthetic speech. Everything you save stays on this device.</p>`);
  $$('[data-set]').forEach(b => (b.onclick = () => { s[b.dataset.set] = !s[b.dataset.set]; save(); b.setAttribute('aria-checked', s[b.dataset.set]); if (TAB === 'listen') { renderZone(); updateListenLive(); } }));
  $$('[data-lead]').forEach(b => (b.onclick = () => { s.leadIn = +b.dataset.lead; save(); $$('[data-lead]').forEach(x => x.setAttribute('aria-pressed', x === b)); if (TAB === 'listen') renderListen(); }));
}
const ONB = [
  { h: 'Snip without stopping', p: 'Your hands are busy and the podcast keeps going. Double-tap anywhere to keep the last 20 seconds. Triple-tap to bracket a longer story.',
    pic: `<div class="rings" style="width:200px"><div class="core">${ic('tap')}</div></div>` },
  { h: 'Hear it again tonight', p: 'Everything you snipped plays back as one short session, in the order you heard it. For each one: keep it, or let it go.',
    pic: `<div class="demo-tape"><div class="tape" style="pointer-events:none"><div class="played" style="width:62%"></div><div class="ticks"></div><i class="mk" style="left:14%"></i><i class="sg" style="left:28%;width:10%"></i><i class="mk" style="left:47%"></i><i class="mk" style="left:58%"></i><div class="ph" style="left:62%"></div></div></div>` },
  { h: 'Keep the words that matter', p: 'Pull exact quotes from the transcript and sort snips into albums — like photo albums for things you heard.',
    pic: `<div class="demo-q"><blockquote>“The map was wrong; the coffee was right.”</blockquote><span class="mono" style="color:var(--muted)">Slow Roads · Ep. 12</span></div>` },
];
function showOnboarding(step = 0) {
  closeSheet();
  const o = ONB[step], last = step === ONB.length - 1;
  let el = $('#onb'); if (!el) { el = document.createElement('div'); el.id = 'onb'; el.className = 'onb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Welcome'); $('#app').appendChild(el); }
  el.innerHTML = `<button class="skip" data-act="onb-done">Skip</button><div class="pic">${o.pic}</div>
    <div class="dots" aria-hidden="true">${ONB.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>
    <h1>${o.h}</h1><p>${o.p}</p>
    <button class="btn tan" data-act="${last ? 'onb-done' : 'onb-next'}" data-step="${step + 1}">${last ? 'Start listening' : 'Next'}</button>`;
  el.querySelector('.btn').focus();
}

/* =====================================================================
   EVENTS
   ===================================================================== */
const ACT = {
  'source-podcast': () => {
    if (M.active) { toast('Stop microphone first to finish saving audio.'); return; }
    S.listen.source = 'podcast'; L.zone = 'idle'; L.rec = null; save(); renderListen();
  },
  'source-mic': () => {
    if (M.active || M.stopping) return;
    if (L.rec) { toast('Finish your podcast segment before switching sources.'); return; }
    if (A.mode === 'listen') { S.listen.pos[curEp()] = now(); audio.pause(); A.mode = null; save(); }
    S.listen.source = 'ambient'; L.zone = 'idle'; L.rec = null; save(); renderListen();
  },
  'mic-start': () => { void startMic(); },
  'mic-stop': () => { void stopMic(); },
  tab: el => { closeSheet(); if (A.mode === 'player') closePlayer(true); if (el.dataset.tab === 'library' && TAB === 'library') { LIB.view = 'home'; } setTab(el.dataset.tab); },
  episodes: () => openSheet(`<div class="sh"><h2>Episodes</h2><button class="iconbtn" data-act="close-sheet" aria-label="Close">${ic('x', 's18')}</button></div>
    ${EPS.map(e => { const p = S.listen.pos[e.id] || 0, done = p >= e.duration - 2; const n = S.snips.filter(s => s.ep === e.id && s.status !== 'removed').length; return `<button class="arow" data-act="pick-ep" data-id="${e.id}" ${e.id === curEp() ? 'aria-current="true"' : ''}>
      <span class="cover" style="${cv(e.cover)};width:52px;height:52px" aria-hidden="true"></span>
      <span class="tx"><b>${esc(e.title)}</b><small>${esc(e.show)} · Ep. ${e.number} · ${fmt(e.duration)} · ${done ? 'played' : p > 1 ? fmt(p) + ' in' : 'new'}${n ? ` · ${n} snip${n === 1 ? '' : 's'}` : ''}</small></span>
      ${e.id === curEp() ? `<span class="ck on">${ic('check')}</span>` : ''}</button>`; }).join('')}`),
  'pick-ep': el => (el.dataset.id === curEp() ? closeSheet() : switchEpisode(el.dataset.id)),
  'listen-play': () => listenPlay(),
  skip: el => {
    const ep = curEp(), d = +el.dataset.by;
    const t = clamp(listenTime() + d, 0, EP[ep].duration);
    S.listen.pos[ep] = t; if (A.mode === 'listen' && A.ep === ep) seekTo(t);
    updateListenLive();
  },
  'undo-snip': () => { const id = L.lastSnip; if (!id) return; removeSnipHard(id); toast('Snip removed'); },
  'btn-snip': () => captureMoment(),
  'btn-seg': () => startSegment(),
  'end-seg': () => endSegment(),
  settings: () => settingsSheet(),
  'close-sheet': () => closeSheet(),
  'play-session': () => openPlayer(queue().map(s => ({ type: 'snip', id: s.id })), 0, 'review'),
  'open-queue': el => { const q = queue(); openPlayer(q.map(s => ({ type: 'snip', id: s.id })), Math.max(0, q.findIndex(s => s.id === el.dataset.id)), 'review'); },
  'open-single': el => openPlayer([{ type: 'snip', id: el.dataset.id }], 0, 'single'),
  restore: el => { const s = snip(el.dataset.id); if (!s) return; s.status = 'queue'; delete s.reviewedAt; save(); updateBadge(); renderReview(); toast(`“${titleOf(s)}” is back in the queue`); },
  'close-player': () => closePlayer(),
  'p-toggle': () => { const R = pRange(); if (audio.paused) { if (now() >= R.end - 0.15 || now() < R.start - 0.5) seekTo(R.start); playAudio(); } else audio.pause(); updatePlayerLive(true); },
  'p-prev': () => { const R = pRange(); if (now() - R.start > 2 || P.i === 0) { seekTo(R.start); playAudio(); } else { P.i--; playCurrent(true); } },
  'p-next': () => nextItem(),
  'p-keep': () => decide('kept'),
  'p-remove': () => decide('removed'),
  'p-unalbum': () => {
    const a = album(P.albumId), ref = P.list[P.i]; if (!a) return;
    a.items = a.items.filter(r => !(r.type === ref.type && r.id === ref.id)); save();
    toast(`Taken out of ${a.name}`, 'Undo', () => { a.items.push(ref); save(); });
    P.list.splice(P.i, 1);
    if (!P.list.length) finishSession(); else { P.i = Math.min(P.i, P.list.length - 1); playCurrent(true); }
  },
  'p-goto': () => { const it = pItem(); if (it.ambient) { toast('Microphone clips have no podcast episode.'); return; } S.listen.ep = it.ep; S.listen.pos[it.ep] = it.start; save(); closePlayer(true); setTab('listen'); toast(`Jumped to ${fmt(it.start)} in ${EP[it.ep].title}`, 'Play', () => listenPlay()); },
  rate: () => { P.rate = P.rate === 1 ? 1.25 : P.rate === 1.25 ? 1.5 : 1; audio.playbackRate = P.rate; $('[data-act=rate]').textContent = P.rate + '×'; },
  'quote-start': () => { P.quoting = true; P.anchor = null; P.sel = null; audio.pause(); renderPlayer(); },
  'quote-cancel': () => { P.quoting = false; P.anchor = null; P.sel = null; renderPlayer(); },
  'quote-save': () => P.sel && saveQuoteSheet(),
  'album-sheet': el => {
    const inReview = P.origin === 'review' && el.dataset.type === 'snip';
    albumSheet(el.dataset.type, el.dataset.id, names => {
      if (inReview && names.length) {
        const s = snip(el.dataset.id); s.status = 'kept'; s.reviewedAt = Date.now(); save(); updateBadge(); P.stats.kept++;
        toast(`Added to ${names.length === 1 ? names[0] : names.length + ' albums'}`);
        nextItem(true);
      } else { if (A.mode === 'player') renderPlayer(); toast(names.length ? `In ${names.length === 1 ? names[0] : names.length + ' albums'}` : 'Saved'); }
    });
  },
  'player-menu': () => {
    const ref = P.list[P.i], it = pItem();
    openSheet(`<div class="menu">
      ${ref.type === 'snip' ? `<button class="arow" data-act="edit-snip" data-id="${it.id}">${ic('settings', 's18')}Adjust clip start & end</button><button class="arow" data-act="rename-snip" data-id="${it.id}">${ic('pencil', 's18')}Rename snip</button>` : ''}
      ${!it.ambient ? `<button class="arow" data-act="p-goto">${ic('headphones', 's18')}Open in episode at ${fmt(it.start)}</button>` : ''}
      <button class="arow" data-act="p-restart">${ic('replay', 's18')}Play from the start</button>
      ${ref.type === 'snip' ? `<button class="arow danger" data-act="delete-snip" data-id="${it.id}">${ic('trash', 's18')}Delete snip</button>` : ''}</div>`);
  },
  'p-restart': () => { closeSheet(); seekTo(pRange().start); playAudio(); },
  'edit-snip': el => editSnipSheet(el.dataset.id),
  'rename-snip': el => { const s = snip(el.dataset.id); renameDialog('Rename snip', titleOf(s), v => { s.name = v || undefined; save(); if (A.mode === 'player') renderPlayer(); if (TAB === 'library') renderLibrary(); if (TAB === 'review') renderReview(); }); },
  'delete-snip': el => confirmDialog('Delete this snip?', 'It will be removed from every album. This can’t be undone.', 'Delete', () => {
    const id = el.dataset.id; closeSheet(); removeSnipHard(id);
    if (A.mode === 'player') { const idx = P.list.findIndex(r => r.id === id); if (idx >= 0) { P.list.splice(idx, 1); if (!P.list.length) finishSession(); else { P.i = Math.min(P.i, P.list.length - 1); playCurrent(true); } } }
    if (TAB === 'library') renderLibrary(); toast('Snip deleted');
  }),
  'done-library': () => { closePlayer(true); LIB.view = 'home'; setTab('library'); },
  'lib-seg': el => { LIB.seg = el.dataset.seg; renderLibrary(); },
  'lib-back': () => { LIB.view = 'home'; renderLibrary(); $('#screen-library').scrollTop = 0; },
  'lib-search': () => { LIB.view = 'search'; renderLibrary(); setTimeout(() => $('#sinput')?.focus(), 50); },
  'open-album': el => { LIB.view = 'album'; LIB.id = el.dataset.id; LIB.filter = 'all'; renderLibrary(); $('#screen-library').scrollTop = 0; },
  'open-smart': el => { LIB.view = 'smart'; LIB.id = el.dataset.id; renderLibrary(); $('#screen-library').scrollTop = 0; },
  'album-filter': el => { LIB.filter = el.dataset.f; renderLibrary(); },
  'play-album': () => { const a = anyAlbum(LIB.id); const its = liveItems(a).map(r => ({ type: r.type, id: r.id })); openPlayer(its, 0, 'album', a.id); },
  'play-in-album': el => { const a = anyAlbum(el.dataset.album); const its = liveItems(a).map(r => ({ type: r.type, id: r.id })); openPlayer(its, Math.max(0, its.findIndex(r => r.id === el.dataset.id)), 'album', a.id); },
  'share-album': () => { const a = anyAlbum(LIB.id); shareText(albumShareText(a), a.name); },
  'album-menu': () => {
    const a = album(LIB.id);
    openSheet(`<div class="menu"><button class="arow" data-act="rename-album">${ic('pencil', 's18')}Rename album</button><button class="arow danger" data-act="delete-album">${ic('trash', 's18')}Delete album</button></div>
      <p class="muted" style="font-size:13px;margin:0">Deleting an album keeps its snips and quotes.</p>`);
    void a;
  },
  'rename-album': () => { const a = album(LIB.id); renameDialog('Rename album', a.name, v => { if (v) { a.name = v; save(); renderLibrary(); } }); },
  'delete-album': () => { const a = album(LIB.id); confirmDialog(`Delete “${a.name}”?`, 'The snips and quotes inside stay in your library.', 'Delete', () => { S.albums = S.albums.filter(x => x.id !== a.id); save(); closeSheet(); LIB.view = 'home'; renderLibrary(); toast('Album deleted'); }); },
  'new-album': () => newAlbumSheet(),
  'open-quote': el => quoteSheet(el.dataset.id),
  'play-quote': el => { closeSheet(); openPlayer([{ type: 'quote', id: el.dataset.id }], 0, 'single'); },
  'share-quote': el => shareText(quoteShareText(quoteById(el.dataset.id)), 'Quote'),
  'quote-album': el => { closeSheet(); albumSheet('quote', el.dataset.id, names => { toast(names.length ? `In ${names.join(', ')}` : 'Saved'); renderLibrary(); }); },
  'delete-quote': el => confirmDialog('Delete this quote?', 'It will be removed from every album.', 'Delete', () => {
    const id = el.dataset.id; S.quotes = S.quotes.filter(q => q.id !== id); S.albums.forEach(a => (a.items = a.items.filter(r => !(r.type === 'quote' && r.id === id)))); save(); closeSheet(); renderLibrary(); toast('Quote deleted');
  }),
  'item-menu': el => {
    const { type, id, album: alb } = el.dataset, canOut = alb && alb !== 'kept';
    openSheet(`<div class="menu">
      <button class="arow" data-act="${type === 'quote' ? 'play-quote' : 'open-single'}" data-id="${id}">${ic('play', 's18')}Play</button>
      ${type === 'snip' ? `<button class="arow" data-act="edit-snip" data-id="${id}">${ic('settings', 's18')}Adjust clip start & end</button><button class="arow" data-act="rename-snip" data-id="${id}">${ic('pencil', 's18')}Rename</button>` : `<button class="arow" data-act="share-quote" data-id="${id}">${ic('share', 's18')}Share</button>`}
      <button class="arow" data-act="${type === 'quote' ? 'quote-album' : 'snip-album'}" data-id="${id}">${ic('album', 's18')}Albums & labels</button>
      ${canOut ? `<button class="arow" data-act="take-out" data-type="${type}" data-id="${id}" data-album="${alb}">${ic('x', 's18')}Take out of this album</button>` : ''}
      <button class="arow danger" data-act="${type === 'quote' ? 'delete-quote' : 'delete-snip'}" data-id="${id}">${ic('trash', 's18')}Delete</button></div>`);
  },
  'snip-album': el => { closeSheet(); albumSheet('snip', el.dataset.id, names => { toast(names.length ? `In ${names.join(', ')}` : 'Saved'); renderLibrary(); }); },
  'take-out': el => { const a = album(el.dataset.album); a.items = a.items.filter(r => !(r.type === el.dataset.type && r.id === el.dataset.id)); save(); closeSheet(); renderLibrary(); toast(`Taken out of ${a.name}`); },
  'show-onb': () => showOnboarding(0),
  'onb-next': el => showOnboarding(+el.dataset.step),
  'onb-done': () => { $('#onb')?.remove(); S.onboarded = true; save(); setTab('listen'); },
  reset: () => confirmDialog('Reset demo data?', 'This clears everything you captured and restores the starting library.', 'Reset', () => {
    if (M.active) { toast('Stop microphone first.'); return; }
    (S.ambientSessions || []).forEach(m => { if (blobs[m.id]) URL.revokeObjectURL(blobs[m.id]); delete blobs[m.id]; delete EP[m.id]; void recordingDelete(m.id); });
    audio.pause(); A.mode = null; A.ep = null; L.zone = 'idle'; L.rec = null; L.lastSnip = null;
    S = seed(); S.onboarded = true; save(); closeSheet(); updateBadge(); LIB.view = 'home'; LIB.seg = 'albums'; setTab('listen'); toast('Demo data restored');
  }),
};

document.addEventListener('click', e => {
  const w = e.target.closest('#ptx.quoting .w');
  if (w) { if (QD.suppressClick) { QD.suppressClick = false; return; } return onWordTap(w); }
  const line = e.target.closest('#ptx:not(.quoting) .line:not(.out)');
  if (line && A.mode === 'player' && !P.done) {
    const it = pItem();
    const sentence = EP[it.ep].sentences[Number(line.dataset.s)];
    if (sentence) {
      const R = pRange();
      seekTo(clamp(sentence.s, R.start, Math.max(R.start, R.end - 0.1)));
      if (audio.paused) playAudio();
      updatePlayerLive(true);
    }
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('pointerdown', e => {
  if (e.target.closest('#zone')) onZoneTap(e);
  const qw = e.target.closest('#ptx.quoting .w');
  if (qw) quoteDragStart(e, qw);
  const tape = e.target.closest('#tape');
  if (tape) {
    tapeSeek(e);
    const move = ev => tapeSeek(ev), up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  const wave = e.target.closest('#pwave');
  if (wave && A.mode === 'player') {
    const R = pRange(), r = wave.getBoundingClientRect();
    seekTo(R.start + clamp((e.clientX - r.left) / r.width, 0, 1) * (R.end - R.start)); if (audio.paused) playAudio();
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if ($('#dlg')) { $('#dlg').remove(); $('#dlgb')?.remove(); } else if ($('#sheet-root').innerHTML) closeSheet(); else if (A.mode === 'player') closePlayer(); return; }
  const z = e.target.closest && e.target.closest('#zone');
  if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (L.zone === 'recording') endSegment(); else captureMoment(); }
  const tape = e.target.closest && e.target.closest('#tape');
  if (tape && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); ACT.skip({ dataset: { by: e.key === 'ArrowLeft' ? -15 : 15 } }); }
});

audio.addEventListener('play', () => { document.body.classList.toggle('playing-listen', A.mode === 'listen'); if (A.mode === 'listen' && TAB === 'listen') updateListenLive(); });
audio.addEventListener('pause', () => {
  document.body.classList.remove('playing-listen');
  if (A.mode === 'listen') { S.listen.pos[A.ep] = now(); save(); keepAwake(false); }
  if (TAB === 'listen') updateListenLive();
  updatePlayerLive(true);
});
audio.addEventListener('ended', () => {
  if (A.mode === 'listen') { S.listen.pos[A.ep] = EP[A.ep].duration; save(); if (L.rec) endSegment(true); toast('Episode finished', 'Review snips', () => setTab('review')); }
  if (A.mode === 'player' && !advancing && !P.done) nextItem(true);
});

/* main loop: keeps progress, captions and snip boundaries in sync */
let lastSave = 0, advancing = false;
function loop() {
  if (M.active && isAmbient()) {
    if (EP[M.id] && !M.stopping) EP[M.id].duration = Math.max(1, micElapsed());
    updateListenLive();
    if (!M.stopping && micElapsed() >= 10 * 60) { toast('10-minute microphone session limit reached. Saving clips…'); void stopMic(); }
  }
  if (A.mode === 'listen' && !audio.paused) {
    updateListenLive();
    if (performance.now() - lastSave > 3000) { S.listen.pos[A.ep] = now(); save(); lastSave = performance.now(); }
  } else if (A.mode === 'player' && !P.done) {
    const it = pItem();
    if (it && !audio.paused && now() >= pRange().end && !advancing) {
      audio.pause(); advancing = true;
      setTimeout(() => { advancing = false; if (A.mode === 'player' && !P.quoting && !$('#sheet-root').innerHTML) nextItem(true); }, 700);
    }
    updatePlayerLive();
  }
  requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && A.mode === 'listen' && !audio.paused) keepAwake(true);
  if (document.hidden && M.active) toast('Keep the phone screen awake while capturing microphone audio.', null, null, 7500);
});
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (t && t !== TAB && ['listen', 'review', 'library'].includes(t)) { if (M.active) { history.replaceState(null, '', '#listen'); toast('Stop microphone first.'); return; } if (A.mode === 'player') closePlayer(true); setTab(t, false); } });

/* ---------- boot ---------- */
async function boot() {
  try {
    const res = await fetch('data/episodes.json');
    EPS = await res.json();
  } catch (e) {
    $('#loading').innerHTML = '<p style="max-width:260px;text-align:center">Couldn’t load the episodes. Check your connection and reload.</p>';
    return;
  }
  EPS.forEach(e => (EP[e.id] = e));
  const stored = load();
  S = stored && stored.v === 1 && stored.snips ? stored : seed();
  S.settings = { leadIn: 20, haptics: true, sound: true, captions: true, ...S.settings };
  S.listen.source = S.listen.source || 'podcast';
  await hydrateAmbient();
  save();
  preloadAll();
  $('#loading').classList.add('gone');
  updateBadge();
  const h = location.hash.slice(1);
  setTab(['listen', 'review', 'library'].includes(h) ? h : 'listen');
  if (!S.onboarded) showOnboarding(0);
  requestAnimationFrame(loop);
}
boot();
}
