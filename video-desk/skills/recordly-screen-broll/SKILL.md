---
name: "recordly-screen-broll"
description: "Use Recordly (open-source Screen Studio alternative on the Mac, repo in ~/repos/Recordly) to record polished screen demos and bring them into a reel or clip as b-roll, with click data for live markup."
---

> **This person's setup:** read `~/.video-desk/config.json` first (written by the video-desk setup skill). `<library>` below is its `library` folder; companies, their brands and content types are listed there. No config yet → run the **video-desk-setup** skill first.

# Recordly screen b-roll

Recordly records the screen or one window and polishes it: auto-zoom on activity, smooth cursor, click effects, webcam bubble, styled frame, 9:16 export. Use it for "here's how it works" beats: the product, Claude Code / Cowork demos, the edit pipeline itself. The recording becomes a `broll` shot in the shortform-editor plan, and its click log can drive the live-markup skill.

## Where things are
- **App:** `/Applications/Recordly.app` (installed by video-desk-setup from the latest GitHub release; notarized). Open it with Desktop Commander: `open -a Recordly`.
- **Source:** `~/repos/Recordly` (shallow clone of github.com/webadderallorg/Recordly, AGPL-3.0). Useful files: `README.md`, `EXTENSIONS.md` (extension API: render hooks, cursor effects, frames/wallpapers, installed via Extensions > Open Directory in the app), `src/components/video-editor/projectPersistence.ts` (`.recordly` project format), `electron/ipc/cursor/telemetry.ts` (click log). Update: `git -C ~/repos/Recordly pull --depth 1`. Use it as reference only; don't copy its code into shortform-editor (AGPL).
- **Raw recordings:** `~/Library/Application Support/Recordly/recordings/recording-<timestamp>.mp4`, plus beside each:
  - `recording-<ts>.mp4.cursor.json`: `{version, samples: [{timeMs, cx, cy, interactionType}]}`, cx/cy 0-1 of the recorded area, types `move | click | double-click | right-click | mouseup`;
  - `recording-<ts>.system.wav|m4a`, `.mic.wav` audio when enabled.
  If the folder is empty he set a custom recordings folder: `mdfind -name .mp4.cursor.json | tail` finds it.
- **Projects:** `.recordly` files are JSON (`version`, `videoPath`, `editor` with `zoomRegions`, `trimRegions`, `speedRegions`, `annotationRegions`, `aspectRatio`, cursor/webcam settings). Read them to see what he set up; don't edit them while the app has the project open.
- **Exports** go wherever he picks in the export dialog. Ask him to export into the project's `broll/` folder; otherwise look in `~/Downloads` and `~/Movies` (newest `.mp4`).

## What Claude can and can't do
Recordly is a GUI app: Claude can't press record or drive its timeline. Claude's part is the brief, the settings, and everything after the file exists. Keep the brief short and concrete.

## 1. Brief (before he records)
Tell him in one message:
- **What to show**, step by step, matching the script lines it will sit under (one action per sentence, about 2-4 s each).
- **Capture:** a single window if possible (cleaner crops); clean desktop, notifications off, app/browser zoom up so text reads on a phone.
- **First launch only:** macOS asks for Screen Recording (required), Accessibility (cursor and click capture) and Microphone. Grant them in System Settings > Privacy & Security, then reopen Recordly.
- **Two ways to export, pick per beat:**
  - **Polished (default):** keep auto-zoom and cursor smoothing, aspect **9:16** for full-screen b-roll (`fit: cover`) or **4:5 / 16:9** to sit inside the frame (`fit: contain`), MP4 high quality, into `<project>/broll/`. Place markup with `sf grid` (Recordly's zooms move things, so click positions don't apply).
  - **Raw + clicks (for live markup on clicks):** no export needed. Claude takes the raw `recording-<ts>.mp4` and its `.cursor.json` from the recordings folder. Positions from `sf clicks` are exact because nothing was zoomed.

## 2. Bring it into the project
Run on the Mac (Desktop Commander):
- Polished: check it landed in `<project>/broll/` (`ls -t <project>/broll | head`).
- Raw: `cp -n "$HOME/Library/Application Support/Recordly/recordings/recording-<ts>.mp4"{,.cursor.json} <project>/broll/` (newest: `ls -t "$HOME/Library/Application Support/Recordly/recordings/"*.mp4 | head -1`).
- `ffprobe` it once for size and duration if needed; don't look at frames yet.

## 3. Put it in the plan (reel-edit-local, step 2)
```json
{"at": 31, "broll": "broll/recording-1729456123.mp4", "fit": "contain", "from": 4.0, "until": 42}
```
- `from` = the second of the recording the shot starts at; it then plays in real time until the `until` word. Trim dead time in Recordly (trim/speed regions) or pick a later `from`.
- 9:16 polished export: `fit: cover`; anything wider: `fit: contain` (blurred fill behind).
- One recording can feed several shots with different `from` values.

## 4. Mark it up (live-markup skill)
- Raw + clicks: `sf clicks <dir> <b-roll shot no.>` lists every click inside that shot as `time, word id, {"kind": "circle", "pos": [x, y], "r": 70, "at": <id>}`. Paste the ones that matter into a `markup` overlay (swap `circle` for `box`/`underline` where it reads better), then `sf iterate`.
- Polished export: `sf grid <dir> <word id>` and place marks from the grid.
- Then continue with reel-edit-local: storyboard, render, review.

## Troubleshooting
- `sf clicks` says no cursor data: the `.cursor.json` wasn't copied, or the file is an export (exports have no click log).
- Clicks land off the target: the recording was cropped or zoomed in Recordly; use `sf grid` instead.
- Text unreadable on a phone: re-record with app/browser zoom at 150-200%, or export a tighter crop or higher zoom in Recordly.
- App won't open ("damaged" or blocked): it's notarized, so this means a bad download. Re-download the latest release (`gh release download -R webadderallorg/Recordly -p Recordly-arm64.dmg -p SHA256SUMS.txt`), check `shasum -a 256`, mount it, and `ditto` the app into /Applications.