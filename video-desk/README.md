# Video Desk

A Claude plugin (setup + six editing skills + the engine they drive). Install the whole folder as a plugin: zip it with the folder's contents at the zip root, rename the zip to `video-desk.plugin`, and add it in the Claude desktop app; or put it in `~/.claude/plugins/` for Claude Code. The skills need the engine, so copying one skill out on its own won't work.

Claude edits your videos on your Mac. Drop raw footage in a folder, make a few calls on one board, get finished videos.

- **Reels**: direct to camera, 9:16, captions, 3 hook versions, brand graphics.
- **Podcasts**: the full multi-camera episode (StreamYard and similar), titles and description, then 8–12 vertical clips you pick.
- **Long form**: 16:9 one camera, cuts, angles cropped from one shot, burned captions, graphics where they help.

## Start
Say **"set up the video desk"**. Setup explains the system, checks for the second-brain skill and your brand book,
asks what you'll make and for which companies, creates the folders and installs the tools.

```
<your folder>/
  To Edit/<Company>/Reels/        drop reels here
  To Edit/<Company>/Podcasts/     drop podcast recordings here (one folder per episode)
  To Edit/<Company>/Long Form/    drop long videos here
  Ready/<Company>/…               finished videos land here
  Brands/<Company>/Guidelines/    logos, fonts, colours, brand book
```

## Needs
A Mac with Apple silicon, the Claude desktop app with the Desktop Commander extension, Homebrew, Xcode command line
tools, and about 5 GB free for the tools (plus room for footage). Optional: the second-brain skill (brand book from your
website), Claude Code CLI (autopilot), Codex CLI (HD thumbnails), Recordly (screen b-roll).

## Skills
| Skill | Does |
|---|---|
| video-desk-setup | First launch, adding a company, checking the install |
| reel-edit-local | Edits a direct-to-camera reel |
| podcast-edit-local | Edits a full multi-cam podcast episode |
| podcast-clips-local | Cuts vertical clips from an episode |
| longform-edit-local | Edits a 16:9 one-camera video |
| live-markup | Marker-pen markup on screen as you speak |
| recordly-screen-broll | Screen recordings as b-roll |

The engine (`engine/video-desk-engine.tar.gz`) installs to `~/shortform-editor` and `~/podcast-editor`; settings live in
`~/.video-desk/config.json`. Recordly is downloaded from its own GitHub releases (AGPL-3.0), not bundled. Fonts bundled
are open-licence (Inter, Geist, Plus Jakarta Sans, DM Mono, Anton, Caveat, Instrument Serif, JetBrains Mono, Mona Sans).

## Not included
- Podcast thumbnails need a per-brand template (`brands/<brand>/thumbnail/template.svg`); without one, the episode ships without a thumbnail.
- Your own brand rules: each company starts from a neutral look until its brand book (Second Brain or brand guide) is linked.

## Where it came from
Hyper Usual's own video system (Nov–Dec 2026), made generic for this repo: no company names, brand data or personal paths. Fonts keep their own open licences (OFL). MIT licensed.
