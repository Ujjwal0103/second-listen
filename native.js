/* Second Listen — native bridge.
   Exposes window.SLNative with the same shape whether the app is running as a
   Capacitor native binary or as a plain web page. Every method degrades to the
   web API it replaces, so index.html still works from `python3 -m http.server`. */
(function () {
  'use strict';

  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const platform = (Cap && Cap.getPlatform && Cap.getPlatform()) || 'web';
  const plugin = name => (Cap && Cap.Plugins && Cap.Plugins[name]) || null;

  /* ---------- haptics ----------
     Web `navigator.vibrate` does not exist on iOS Safari at all. On native iOS
     this reaches the Taptic Engine, so capture confirmation finally works there. */
  const Haptics = () => plugin('Haptics');
  const IMPACT = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY' };

  function vibrate(pattern) {
    const h = Haptics();
    if (isNative && h) {
      // A web vibrate pattern is [buzz, pause, buzz, ...]; map it to discrete impacts.
      const bursts = Array.isArray(pattern) ? pattern.filter((_, i) => i % 2 === 0) : [pattern];
      bursts.forEach((ms, i) => {
        const style = ms >= 40 ? IMPACT.heavy : ms >= 20 ? IMPACT.medium : IMPACT.light;
        setTimeout(() => { try { h.impact({ style }); } catch (e) {} }, i * 110);
      });
      return true;
    }
    if ('vibrate' in navigator) { try { navigator.vibrate(pattern); return true; } catch (e) {} }
    return false;
  }

  // On native iOS haptics always exist; on web they may not.
  const canVibrate = isNative ? !!Haptics() : ('vibrate' in navigator);

  function notify(type) {
    const h = Haptics();
    if (isNative && h) { try { h.notification({ type: type || 'SUCCESS' }); return true; } catch (e) {} }
    return vibrate(type === 'ERROR' ? [60, 60, 60] : 30);
  }

  /* ---------- keep the screen awake ----------
     navigator.wakeLock is unavailable in iOS WKWebView; the native plugin is not. */
  const KeepAwake = () => plugin('KeepAwake');
  let webLock = null;

  async function keepAwake(on) {
    const k = KeepAwake();
    if (isNative && k) {
      try { on ? await k.keepAwake() : await k.allowSleep(); return true; } catch (e) { return false; }
    }
    try {
      if (on && !webLock && navigator.wakeLock) {
        webLock = await navigator.wakeLock.request('screen');
        webLock.addEventListener('release', () => (webLock = null));
      }
      if (!on && webLock) { await webLock.release(); webLock = null; }
      return true;
    } catch (e) { webLock = null; return false; }
  }

  /* ---------- share ---------- */
  const ShareP = () => plugin('Share');
  const ClipboardP = () => plugin('Clipboard');

  async function share(text, title) {
    const s = ShareP();
    if (isNative && s) {
      try { await s.share({ title, text, dialogTitle: title }); return 'shared'; }
      catch (e) {
        const msg = String((e && e.message) || e);
        if (/cancel/i.test(msg)) return 'cancelled';
      }
    } else if (navigator.share) {
      try { await navigator.share({ title, text }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    }
    if (await copy(text)) return 'copied';
    return 'unsupported';
  }

  async function copy(text) {
    const c = ClipboardP();
    if (isNative && c) { try { await c.write({ string: text }); return true; } catch (e) {} }
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    return false;
  }

  /* ---------- microphone ----------
     In a native binary the WKWebView/Android WebView is a secure context, so the
     "needs HTTPS" restriction that applies to http://192.168.x.x simply does not
     exist here. Permission is the real iOS/Android system prompt. */
  const secureEnough = () => isNative || window.isSecureContext;

  function micSupported() {
    return !!(secureEnough() && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }

  function micBlockedReason() {
    if (!secureEnough()) return 'insecure';
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return 'unsupported';
    if (!window.MediaRecorder) return 'norecorder';
    return null;
  }

  /* ---------- on-device transcription ----------
     Backed by SFSpeechRecognizer with requiresOnDeviceRecognition pinned on, so
     microphone audio is never uploaded. If the device cannot do it locally we
     return null and the app simply has no transcript, rather than sending the
     recording to a server behind the user's back. */
  const SpeechP = () => plugin('Speech');
  const FsP = () => plugin('Filesystem');

  async function speechStatus() {
    const sp = SpeechP();
    if (!isNative || !sp) return { supported: false, onDevice: false, authorized: false };
    try { return await sp.available(); }
    catch (e) { return { supported: false, onDevice: false, authorized: false }; }
  }

  async function speechRequest() {
    const sp = SpeechP();
    if (!isNative || !sp) return false;
    try { const r = await sp.requestPermission(); return !!(r && r.authorized); }
    catch (e) { return false; }
  }

  const blobToBase64 = blob => new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });

  /* Returns [{s, e, t, sp, line}] in the same shape as the scripted episodes, or null. */
  async function transcribe(blob, name) {
    const sp = SpeechP(), fs = FsP();
    if (!isNative || !sp || !fs || !blob || !blob.size) return null;
    const path = 'transcribe/' + (name || 'clip') + '.m4a';
    let wrote = false;
    try {
      const data = await blobToBase64(blob);
      if (!data) return null;
      await fs.writeFile({ path, data, directory: 'CACHE', recursive: true });
      wrote = true;
      const { uri } = await fs.getUri({ path, directory: 'CACHE' });
      const res = await sp.transcribe({ path: uri });
      return (res && Array.isArray(res.sentences) && res.sentences.length) ? res.sentences : null;
    } catch (e) {
      console.warn('Transcription unavailable', e);
      return null;
    } finally {
      if (wrote) { try { await fs.deleteFile({ path, directory: 'CACHE' }); } catch (e) {} }
    }
  }

  /* ---------- app lifecycle ---------- */
  const AppP = () => plugin('App');

  // Real backgrounding only. Capacitor's 'pause' comes from
  // didEnterBackgroundNotification, so a system permission alert, an incoming
  // call banner or Control Center does not trigger it. Do not use
  // appStateChange here: it fires on willResignActive, which all of those do.
  function onPause(fn) {
    const a = AppP();
    if (isNative && a) { a.addListener('pause', () => fn()); return; }
    document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
  }

  // Any loss of focus, backgrounding included. Only for work that is safe to
  // repeat and harmless if the app comes straight back.
  function onBlur(fn) {
    const a = AppP();
    if (isNative && a) { a.addListener('appStateChange', st => { if (!st.isActive) fn(); }); return; }
    document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
  }

  function onBack(fn) {
    const a = AppP();
    if (isNative && a) { a.addListener('backButton', fn); return true; }
    return false;
  }

  /* ---------- chrome ---------- */
  async function ready() {
    if (!isNative) return;
    const sb = plugin('StatusBar');
    const splash = plugin('SplashScreen');
    try { sb && await sb.setStyle({ style: 'DARK' }); } catch (e) {}
    try { splash && await splash.hide({ fadeOutDuration: 220 }); } catch (e) {}
  }

  window.SLNative = {
    isNative, platform,
    canVibrate, vibrate, notify,
    keepAwake, share, copy,
    speechStatus, speechRequest, transcribe,
    micSupported, micBlockedReason,
    onPause, onBlur, onBack, ready,
  };
})();
