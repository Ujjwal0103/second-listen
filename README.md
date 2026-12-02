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

State (snips, quotes, albums, settings) is saved in `localStorage` on each phone. Settings → Reset demo data restores the starting library.

## How capture works (Option A from our design board)
- A snip is a bookmark: `{episode, start, end}`. No audio is copied. Playback seeks into the episode file.
- Double-tap saves `[t − lead-in, t]` immediately. A third tap within 350 ms upgrades it to a segment start, which also includes the lead-in. Another triple-tap ends the segment.
- Snip titles and label suggestions come from the transcript in that time range. A moment is named after the last thing mentioned before the tap. A segment is named after how it starts.
- Confirmation: vibration where the browser supports it (Android Chrome), plus an optional soft tone. iPhone Safari has no vibration API.

## Credits
The episode scripts, audio pipeline and app code were written with AI assistance (Claude, Anthropic). The design comes from the team's Figma lo-fi and hi-fi prototypes.

## Around me (microphone capture)
- Choose **Around me · Mic** on First Listen, then tap **Start microphone** and grant permission.
- While the microphone is on, double-tap anywhere in the capture area to mark the preceding 20 seconds, or triple-tap to start/end a longer clip. Tap **Stop microphone & save** before reviewing.
- The full active microphone session is recorded **locally on your device** so clips can be saved retroactively and edited afterward. Audio blobs use **IndexedDB**; clip boundaries and album info use localStorage. Nothing is uploaded.
- Microphone clips appear in Review and can be played, trimmed, kept and placed in albums. They have **no automatic transcript or quote extraction**.
- Microphone access **requires HTTPS or localhost** (phone on `http://192.168.x.x:8000` is not sufficient). Test on GitHub Pages or another HTTPS deployment. Keep the screen on and this app foregrounded while recording. Recording stops after 10 minutes; the app won't capture sounds before tapping Start.
- This records **physical sounds captured by the mic**, not digital sound from other apps. Phone operating systems do not let ordinary web pages intercept arbitrary app audio. Ask permission from anyone whose voice you record.

### AI attribution (team)
The December 1 additions (clickable transcript seeking, clip editing, capture icon, Review button styling) and December 2 microphone capture implementation were developed with OpenAI ChatGPT assistance and require team review and on-device testing. Original project code was authored with Claude assistance. The visual design remains the team's own.
