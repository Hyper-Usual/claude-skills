---
name: video-desk-setup
description: "Set up the Video Desk on this Mac: explains what it does, checks for the second-brain skill and where the brand book lives, asks what content will be made, creates the To Edit/<Company>/Reels · Podcasts · Long Form folders, installs the editing engine and links each company's brand. Use on first launch, for \"set up the video desk\", \"install the video desk\", \"add a company\", whenever an editing skill finds no ~/.video-desk/config.json, or \"check the video desk for updates\"."
---

# Video Desk setup

Get a new person from nothing to "drop footage in a folder and Claude edits it". The plugin bundles the engine
(`engine/video-desk-engine.tar.gz`: shortform-editor for reels, podcast clips and long form + podcast-editor for full
episodes) and its installer (`engine/install.sh`). Everything runs on the person's Mac.

Keep every message to the person short and plain: no paths, no command names, unless they ask.

**How to ask.** Every question in setup goes to the person through the question tool (`AskUserQuestion`), never as a
list of questions in a message.
- Up to 4 questions per call, each with 2 to 4 choices, the recommended one first and marked "(Recommended)".
- The person can always type their own answer, so add no "Other" option.
- Use a text box for names and paths, and allow several choices where several can be true.
- Say in one sentence what you're about to ask, then call the tool.
- Only without a question tool: ask in plain text, one question at a time, and wait.

## 0. Already set up?

Run on the Mac (step 1 says how): `test -f ~/.video-desk/config.json && cat ~/.video-desk/config.json`.
- Config exists and the person asked to **add a company** → ask steps 3–4 for the new company only, then run 7–8 for it.
- Config exists and nothing to add → run `install.sh check`, report gaps, then check for updates (below) and stop.
- **Check for updates** (also whenever the person asks): run `python3 -I <plugin>/skills/video-desk-setup/scripts/update.py`
  on the Mac. It compares this plugin with the latest copy in its GitHub repo, and the installed engine with the repo's
  engine package. If anything is behind, tell the person what changed in plain words and ask with the question tool
  whether to update. The plugin is updated where it was installed; an installed engine may hold local changes, so it is
  never replaced without their yes.
- `~/shortform-editor` or `~/podcast-editor` exists but no config → this Mac already has an engine (likely the author's own).
  Never overwrite it. Ask with the question tool: "Use the existing engine (Recommended)" or "Stop".

## 1. Reach the Mac

The engine needs macOS on Apple silicon, and every command runs on the Mac itself. Use, in order:
1. A Desktop Commander tool (`start_process`, `timeout_ms: 60000`) — the editing skills use it too.
2. Otherwise a device shell that runs on the Mac. A Linux VM shell is **not** the Mac: it can create folders in connected
   folders but can't install or run the engine.
If neither reaches the Mac, say the Video Desk needs the Claude desktop app with the Desktop Commander extension
(Settings → Extensions) and stop.

## 2. Explain, briefly

Send [references/welcome.md](references/welcome.md) in your own words, about 6 lines. Then continue in the same turn.

## 3. The brand: Second Brain or not

Check the skills listed in this session for one named `second-brain` (any prefix).

- **It's there.** Ask with the question tool where their brain folder is, each folder you find as a choice:
  `mdfind -onlyin ~ 'kMDItemFSName == "AGENTS.md"' | xargs -n1 dirname | head -20` and keep the folders that have a `brand/`
  subfolder. Then (after step 6) `sf brainlink --find "<folder>"` lists each brain with its brand.json status and style files.
  - A brain whose `brand.json` is `stub` has no approved brandbook yet: ask with the question tool, "Set up the brain
    first (Recommended)" or "Start with the starter brand" (link the brain later with `sf brainlink`).
  - No brain yet for a company: ask the same way, "Make a brain from the website (Recommended)" or "Start with the
    starter brand".
- **It isn't there.** Say the desk can still start: each company gets a neutral starter look, and the brand comes from
  the brand guide they drop in `Brands/<Company>/Guidelines` (logos, fonts, colours, a PDF). Mention that the
  second-brain skill can build the brand book from their website if they want it later.

## 4. Ask what they'll make

One AskUserQuestion call (the person can type anything):
1. **Content types** (multiSelect): Reels (direct to camera, 9:16) · Podcasts (multi-cam episodes + vertical clips) ·
   Long form (16:9, one camera). Ask per company if they named several and the answer could differ.
2. **Companies / brands** (text): every company they make videos for. Default to the brand names found in step 3.
3. **Where the folders go** (choice): `~/Video Desk` (Recommended) · an external drive · somewhere else (text).
   Video is big: a 1-hour podcast is 20–40 GB of raw footage. Suggest an external drive if their Mac is short on space.
4. **Their first name** (text): the desk and skills address the owner by it.

Write `~/.video-desk/config.json` (shape in [references/config.md](references/config.md)). Brand slug = the company
name lowercased with dashes.

## 5. Check and install the tools

Copy the plugin's `engine/` to the Mac first (see [references/install.md](references/install.md) for both cases: a
desktop session that can read the plugin folder directly, or a cloud session that has to send the files over).
Then run `install.sh check` and tell the person what's missing in one short list. Ask once with the question tool
("Install now (Recommended)" or "Not now"); then run:
`install.sh brew` → `install.sh python` (about 3 GB and 5–10 minutes: say so) → `install.sh path`.
Missing Homebrew or Xcode command line tools: the person installs these themselves (give the one-line command), then re-run.

## 6. Install the engine

`install.sh engine "<library>"`. It refuses to overwrite an existing engine. Then `install.sh verify`. Record which
package it came from: `git hash-object <engine folder>/video-desk-engine.tar.gz` into the config as `engine_package`
(the update check compares it with the repo).

## 7. Folders and brands, per company

For each company:
1. `install.sh folders "<library>" "<Company>" "<types>"` (types: comma list of reels, podcasts, longform). This creates
   `To Edit/<Company>/Reels`, `/Podcasts`, `/Long Form` (only the chosen ones), plus `Ready/` and
   `Brands/<Company>/{Guidelines,Inspiration}`.
2. `sf brainlink <slug> --name "<Company>"` plus `--brain "<that company's brain folder>"` when there is one.
   Read its `MISSING:` lines and pass them on in plain words (e.g. "add a transparent PNG logo to the brand folder").
3. With a brain: read `brands/<slug>/brain/style-*.md` and `formats.md`, then fill the matching sections of
   `brands/<slug>/style.md` (Reels / Podcast clips / Long form; captions, pacing, never → instead) **only from what those
   files say**. Never invent brand rules: leave `_not set yet_` where the brain is silent.
4. Set the first company with podcasts as `podcast_company` in the config. Run `sf brand <slug>` for the company they'll
   edit first (the default brand for new projects).

## 8. The Video Desk pane (optional)

The desk can show as a pane inside Claude. Its mod needs this Mac's home folder written in, so it is packaged per
person: follow [references/desk-mod.md](references/desk-mod.md). Ask with the question tool in the same call as step 9:
"Add the pane" or "Skip".

## 9. Background helpers

One question-tool call with several choices allowed, each with what it does; "Watch the folders" first, marked
(Recommended):

- **Watch the folders** (`sf intake --install-agent`): new footage is prepped as soon as it lands. Recommended.
- **Studio at login** (`sf studio --install`): the desk at http://127.0.0.1:8765 without a terminal.
- **Autopilot** (`sf runner --install`): prepped footage nobody started gets edited by Claude Code headless. Only if the
  `claude` CLI is installed and they want edits to start without them.
- **Recordly** (`install.sh recordly`): screen recordings as b-roll. Only if they make product or software demos.

## 10. Finish

Run `install.sh check` once more. Then tell the person, in a few lines:
- where to drop footage (the folder path, once, in plain words);
- how to start: "drop a video in Reels, then ask me to edit it" (or just wait for the intake if the watcher is on);
- where decisions show up: the Video Desk (`sf studio --open`, or the pane);
- what's still missing for each brand (from step 7).
Append the install to `~/shortform-editor/docs/STATE.md` under Decisions (date, companies, types, library).
