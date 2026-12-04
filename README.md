# Second Listen

Snip podcast moments without stopping, then review them in one sitting.
A mobile web app for CIS 4120/5120. It runs on any phone browser with no install. "Add to Home Screen" gives a full-screen app.

## Run it locally
```
cd second-listen
python3 -m http.server 8000
# open http://localhost:8000 (or http://<your-laptop-ip>:8000 on a phone on the same Wi-Fi)
```
It has to be served over http(s). Opening index.html as a file won't load the episodes.

## Run it as a native iOS app
The same code also ships as a real native binary via [Capacitor](https://capacitorjs.com) — its own icon, no browser chrome, the real iOS permission dialog, Taptic Engine haptics and background audio.

```
nvm use                 # Node 24+ (the Capacitor 9 CLI requires it; .nvmrc pins this)
npm install
npm run ios             # builds www/, syncs, opens Xcode
```

From Xcode, pick a simulator or a connected iPhone and press Run. From the command line:
```
npx cap sync
cd ios/App && xcodebuild -scheme App -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 16 Pro' build
```

### How the two builds share one codebase
`index.html`, `app.js` and `styles.css` stay at the repo root, so `npm run serve` and GitHub Pages keep working unchanged. `scripts/build-www.mjs` copies them into `www/`, which Capacitor bundles into each binary.

`native.js` is the bridge. It exposes `window.SLNative` with the same shape in both builds and routes each call to the native plugin when one is available, falling back to the web API otherwise:

| App calls | Native binary | Browser |
|---|---|---|
| `SLNative.vibrate()` | `@capacitor/haptics` (Taptic Engine) | `navigator.vibrate` |
| `SLNative.keepAwake()` | `@capacitor-community/keep-awake` | `navigator.wakeLock` |
| `SLNative.share()` | `@capacitor/share` | `navigator.share` → clipboard |
| `SLNative.micSupported()` | always a secure context | needs HTTPS or localhost |
| `SLNative.transcribe()` | on-device `SFSpeechRecognizer` | not available |

Nothing else in `app.js` talks to those web APIs directly, so a browser-only fallback never leaks into the native build or the reverse.

## Put it online (for the demo)
**GitHub Pages:** push this folder to a repo, then go to Settings → Pages → Deploy from branch → `main` / root. You get `https://<user>.github.io/<repo>/`.
**Netlify Drop:** drag this folder onto app.netlify.com/drop.

Both give an https link the TAs can open on their own phones.

## What's inside
| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app. Vanilla JS, no build step. |
| `data/episodes.json` | 3 episodes: sentence-level transcript timings, named entities (places, food, people) and waveform peaks |
| `audio/*.mp3` | Episode audio. Fictional shows, synthesized with Piper TTS (two voices per episode) |
| `native.js` | Native bridge. Routes haptics, wake lock, share and mic checks to Capacitor plugins, with web fallbacks |
| `ios/App/App/SpeechPlugin.swift` | Native plugin: on-device transcription of microphone recordings |
| `capacitor.config.json` | App id, name, splash and status bar for the native builds |
| `scripts/build-www.mjs` | Copies the root web files into `www/` for Capacitor |
| `ios/` | Generated native Xcode project |

State (snips, quotes, albums, settings) is saved in `localStorage` on each phone. Settings → Reset demo data restores the starting library.

## How capture works (Option A from our design board)
- A snip is a bookmark: `{episode, start, end}`. No audio is copied. Playback seeks into the episode file.
- Double-tap saves `[t − lead-in, t]` immediately. A third tap within 350 ms upgrades it to a segment start, which also includes the lead-in. Another triple-tap ends the segment.
- Snip titles and label suggestions come from the transcript in that time range. A moment is named after the last thing mentioned before the tap. A segment is named after how it starts.
- Confirmation: a haptic tap plus an optional soft tone. The **native app uses the Taptic Engine on iPhone**, which the web build cannot — iPhone Safari has no vibration API at all. In a browser, vibration works on Android Chrome only.

## Credits
The episode scripts, audio pipeline and app code were written with AI assistance (Claude, Anthropic). The design comes from the team's Figma lo-fi and hi-fi prototypes.

## Around me (microphone capture)
- Choose **Around me · Mic** on First Listen, then tap **Start microphone** and grant permission.
- While the microphone is on, double-tap anywhere in the capture area to mark the preceding 20 seconds, or triple-tap to start/end a longer clip. Tap **Stop microphone & save** before reviewing.
- The full active microphone session is recorded **locally on your device** so clips can be saved retroactively and edited afterward. Audio blobs use **IndexedDB**; clip boundaries and album info use localStorage. Nothing is uploaded.
- Microphone clips appear in Review and can be played, trimmed, kept and placed in albums.
- **Transcription runs on the phone.** When a session is saved, the native app transcribes it with Apple's `SFSpeechRecognizer` and `requiresOnDeviceRecognition` pinned on, so the audio is never sent anywhere. Once the transcript lands, mic clips behave like podcast clips: they are named from what was actually said, show captions, and support word-level quote selection. If a device cannot recognise speech locally the app reports no transcript rather than falling back to Apple's servers — that fallback would upload the recording and break the promise this feature is built on. The web build has no transcription.
- **In the native app there is no HTTPS requirement** — it serves from `capacitor://localhost`, already a secure context, and asks for the microphone with the real iOS system prompt. In a browser, microphone access still **requires HTTPS or localhost** (a phone on `http://192.168.x.x:8000` is not sufficient), so test the web build on GitHub Pages or another HTTPS deployment. Recording stops after 10 minutes, and the app won't capture sounds from before you tapped Start. **Leaving the app ends the session and saves it:** iOS suspends the web view in the background, so `MediaRecorder` stops while the clock keeps running — continuing would desync every snip in that session from its audio. The screen is kept awake for you while the mic is on.
- **Testing the mic in the iOS Simulator does not prove it records you.** The Simulator exposes a synthetic source called `Mock audio device 1`, not your Mac's microphone: a recording made in silence and one made while audio played back measured the same level (peak RMS 0.3617 vs 0.3620). The capture pipeline is verified there — `getUserMedia` → `MediaRecorder` (`audio/mp4`) → IndexedDB → playback all work — but **real microphone capture can only be confirmed on a physical iPhone.**
- This records **physical sounds captured by the mic**, not digital sound from other apps. Phone operating systems do not let ordinary web pages intercept arbitrary app audio. Ask permission from anyone whose voice you record.

