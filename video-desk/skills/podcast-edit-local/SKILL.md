---
name: "podcast-edit-local"
description: "Fully edit a StreamYard (or similar) multi-cam podcast on the Mac, then put it on the Video Desk in full with the clip picker, 5 titles and a timestamped description. Use when an episode lands in To Edit/<Company>/Podcasts or the owner asks to edit a podcast."
---

> **This person's setup:** read `~/.video-desk/config.json` first (written by the video-desk setup skill). `<library>` below is its `library` folder; companies, their brands and content types are listed there. No config yet → run the **video-desk-setup** skill first.

# Local podcast edit (autonomous, token-efficient)

You are the show's editor. Do the whole edit yourself, only stop if files are missing. The owner has two stops, both on the **Video Desk**: (1) the **cut check** (since 13 Nov 2026), after your editorial pass and before anything renders: he sees your proposed cut in Studio (transcript with the cuts struck through, the pauses, the waveform), trims or restores, then presses Approve, which starts the edit by itself (section 2b); (2) after the edit, the full episode, in the same visit as the clip picker (podcast-clips-local step 2). If the desk started you (auto-start), run `sf intake --started "<episode dir>"` first.

## Where things are
- **Tools:** `~/podcast-editor/` (pipeline.sh + Python scripts). Python `~/.podcast-venv/bin/python`.
- **Episode folder:** `<library>/To Edit/<Company>/Podcasts/<episode>/`, edited **in place**. Intake builds it from his drop:
  - everything dropped loose into `Podcast/` in one go, with any names, becomes ONE episode once the drop has been quiet for a minute;
  - StreamYard files dropped straight into the company folder (2+ files named after one broadcast) are moved into `Podcast/<broadcast>/`;
  - a folder per episode works too;
  - older episodes may sit straight in `To Edit/<Company>/<episode>/`.

  `<library>/Podcasts/` holds only older episodes. If `<library>` is on an external drive that isn't mounted, ask the owner to plug it in.
- **Who's who:** before the prep, intake opens a form on his Mac (`sf whoswho`, a page in his browser) with a still per file. It collects:
  - name and role per person (remembered for next time in `~/shortform-editor/dash/people.json`). Write the role as `Role @ Company` (or `Role, Company`): the company after the @ goes in the speaker's window title; a role without @/at/comma shows the name alone;
  - the episode title;
  - names/brands to spell right;
  - what each file is:
    - **camera**: one person;
    - **voice only**: a guest without camera; their own still video, e.g. a logo, stays as their tile, and a file with no picture at all gets a name card;
    - **mixed recording**: everyone; not a speaker, used to sync the others.

  The answer lands in `<episode>/_sf/whoswho.json`. With no answer in 10 min, the prep runs on the guesses (`confirmed: false`; the desk asks him to confirm them).
- **Brand material is never footage.** Intros and logos live in `<library>/Brands/` (and the library root). Never move or copy them into `To Edit`. Intake skips folders named like assets/guidelines/logos.
- **Show assets:** the background, intro and logo come from the podcast company's `<library>/Brands/<Company>/Guidelines/`:
  - `Podcast/` — the newest image with "background" in its name (e.g. `Podcast background.jpg`; if the logo is baked into it, no logo is laid on top);
  - `Video/` — the newest video with "intro" in its name;
  - `Logos/` — the newest .png with "logo".

  Drop a re-exported file there to change them. Without the drive the background and logo fall back to `~/podcast-editor/assets/` and the intro is skipped.
- **Caption name fixes:** show-wide glossary `~/podcast-editor/glossary.json`.
- **Running things:** Desktop Commander `start_process` with `timeout_ms: 60000`; launch long stages with `nohup … &`.
- **Waiting:** don't poll or sleep. Start the stage, run `sf after "<episode dir>" --no-review` (the Mac waits for free and sends him one notification when it ends) and end the turn. A `send_later` check-in only when the next step is yours and nobody will restart you: one per stage (~3 min after prep, ~15 min after edit), never repeated. Then `sf wait "<episode dir>"` once: `DONE`/`FAILED`/`RUNNING` + the report path (`prep_report.txt`, `report.txt`).
- **Video Desk:** one page with two doors, both reading the Mac: Studio (http://127.0.0.1:8765, `sf studio`; SF Bar → Open Studio). Nothing is uploaded or published (reel-edit-local section 7); his notes and calls come in through `sf desk`. Since 13 Nov 2026 (desk v18) it has five places: **Your turn** (one card per decision), **Claude's working**, **Shipped**, **All videos** and **Style**. A card opens one job screen with one main button; "the clip picker", "the Titles screen" and "the Review player" below are those job screens, and the deep links are unchanged (`#<slug>~clips`, `~titles`, `~cut~ep`). When he presses a button, the event goes to a Claude chat watching the artifact if there is one, else it waits in the Mac inbox for the hourly autopilot; either way `sf desk` shows it. The episode is item `ep`, in 3-minute parts.
- **State:** note the episode in `~/shortform-editor/docs/STATE.md` at each milestone.

## Token rules
Every turn re-sends the whole conversation: fewer turns, smaller outputs.
- Read only `prep_report.txt`, `transcript.txt` (once) and `report.txt`, each once.
- **Never** cat or tail progress logs or `status.txt`: use `sf wait`.
- No `sleep` loops, at most one check-in per stage, never one just to see whether it's done.
- **Output:** cap every command (`| head -c 4000` when you don't know the size); read single JSON fields with python, never print a whole `review.json`, `dash.json`, `project.json` or all of STATE.md.
- Don't look at images: `qa_video.py` checks the video. If QA fails, one small crop at most (`crop=1920:330:0:600,scale=960:-1`).
- Verify with `joins.txt` and `caption_sync.py`, not by re-reading the transcript. Patch `cuts.json` with `edit_block`.

## Episode folder
- one file per person: StreamYard `*-webcam-..ms-StreamYard.mp4`, or any per-person recordings (mp4/mov/m4v/mkv);
- a voice-only guest's file (a blank or logo video, or audio only);
- optionally the mixed recording;
- optionally a background image (any png/jpg without "logo" in its name). It overrides the brand's podcast background for this episode only, and the logo overlay comes back because that image has no badge.

Output beside them: `<show> (edited).mp4` (starting with the show intro) and an `.srt`.

## 1. Prep
Usually done by intake after the who's-who form (`sf wait "<episode dir>"` says `PREP DONE`). Otherwise:
- If `_sf/whoswho.json` is missing, run `sf whoswho "<episode dir>" --then-prep`: the form opens on his Mac, then the prep runs.
- If he already gave you the names, run `zsh ~/podcast-editor/pipeline.sh "<episode dir>" prep` in the background and `sf after "<episode dir>" --no-review` (see Waiting), then `sf wait`.

The prep creates `_work/`:
- **setup_episode.py:**
  - names, roles, kinds and the title from the form;
  - offsets from StreamYard file names, else **synced by audio to the mixed recording** (~10 ms; the report's `sync:` line gives each offset and how sure; with no mixed recording, the files are assumed to start together);
  - audio;
  - auto-excludes anyone who speaks < 3% **unless he confirmed them in the form** (`--keep name` overrides);
  - face crops (a voice-only guest's still video is centre-cropped like a camera; a name card `card_<name>.png` only without a picture);
  - rounded mask, `episode.json` (`display`, `role`, `voice`, `video` per speaker, `hints`).
- **transcribe.py:** mlx-whisper large-v3-turbo per mic, word timestamps (cached). The names and spellings from the form go in as hints.
- **align_fa.py:** forced alignment (~20ms; Whisper's start kept as `ws`, ids stable).
- **build_edl.py:** `transcript.txt`, condensed (fillers, tics, stutters, backchannels and invented "Thank you"s removed). Filler "like", "you know" and "I mean" go by themselves when it's clear (`fillers.py`: "Right? Like we…", "from like the…", "you know we…"). Meaningful uses stay: "I like", "feel like", "was like" (quoting), "things like that", "do you know", "you know what…". The ones it isn't sure about are listed in `fillers.txt`.

Check the prep report:
- the `names:` line says whether he confirmed the names or they were guessed;
- the speaker lines show who's in and who's `EXCLUDED`;
- the `sync:` line flags any offset that is "too unsure".

Tell him in one line if any of these is off. If he corrects names or kinds later, update `_sf/whoswho.json` (or reopen it with `sf whoswho "<episode dir>"`) and run the prep again (the transcripts stay cached; spelling changes need `_work/*.words.json` deleted first).

## 2. Editorial pass (the only full read)
Read `prep_report.txt` and `transcript.txt` once (`[id] A 02:16 text`). Write `_work/cuts.json`:
```json
{"keep_ids": [], "keep_repeats": [],
 "cuts": [ {"from": 0, "to": 28},
           {"at": 397, "spk": "A", "text": "context [words to delete] context"} ],
 "fixes": {"misheard phrase": "correct phrase"}}
```
- `from`/`to` deletes a range of word ids; `at`/`spk`/`text` deletes only the [bracketed] words (context must match); `cut_ids` deletes single words by id; `fixes` corrects captions only.
- **Fillers (the owner wants them gone):** read `fillers.txt` (one line per possible filler: ids, speaker, time, context). Put the ids of every filler use in `"cut_ids": [...]`, and both ids for "you know" and "I mean". Cuts are usually "like" as a hedge or pause, "you know", "I mean", "basically", "literally", and a tag "right?" when it recurs. Keep a word that carries meaning: a comparison ("it's like quantum physics"), an example ("sites like ESPN", "Pixar-like advertising"), a quote ("like, hey, we have to…"), "kind of" when it softens a claim on purpose, or a real question.

Cut: pre/post-roll ("can we stop recording"); off-topic tangents, blank-outs and recoveries; behind-the-scenes talk; recaps; restarts, false starts and leftover tics ("kind of", "I guess", "so I mean"); the intro mention of anyone excluded.
Cut for legal/brand risk: claims that a named company committed crimes or fraud; insults at named companies; nationality or ethnicity jokes.
Keep: jokes that land, banter, idioms.

**Titles + description, same read** (for YouTube and the podcast networks). Write `_work/titles.json`:
```json
{"titles": ["…5 titles…"],
 "summary": "2-4 sentences: who's on, what they get into, why listen",
 "chapters": [{"at": 58, "title": "Welcome: <guest> of <company>"},
              {"at": 428, "title": "Can you prove a real person saw a mobile ad?"}],
 "thumbnail": {"title": "Ad Blockers, Scams & AI Agents", "box": "Why Your Best Customers Are Invisible"}}
```
- **5 titles**, each a different angle: a question, a bold claim, a number, the guest's name, a line from the episode. ≤70 characters (search cuts longer ones; 100 is YouTube's limit). Only promises the episode pays off.
- **summary** in plain words. The "With Name (Role, Company) …" line is built from the who's-who and the brand footer (`brands/<brand>/podcast_footer.txt`: subscribe links etc.) is added after the chapters; `"people"` replaces the With line, `"links"` adds lines.
- **chapters**: 8-14 for a 30-45 min episode, where the topic turns (every 2-4 min); start on the question, not the answer. `at` is a word id: a line's `[id]`, or a word inside a line (one-line python on `_work/kept_words.json`: `id`, `w`, `s`). Ids in a cut move to the next kept word; the first chapter becomes 00:00 and covers the intro. No times: they come from the finished file.
- **thumbnail**: the YouTube thumbnail's two lines in the brand template: `title` = the topics in 3-5 words (white, top; fits ~26 characters at full size), `box` = the promise (green box, ~35 characters). After the render, `sf after --episode` runs `sf thumbnail` in the background: the best webcam frame of each person on this episode (Apple Vision), made HD by Codex CLI, the main host big, the others cut out -> `<show> (thumbnail).jpg` + editable `.svg` beside the edit, and `sf ready --episode` takes the jpg into Ready. Redo by hand: `sf thumbnail "<episode dir>" [--pick <host>=<s>] [--text "Title|Box"] [--no-hd]`. Look at it before calling it done: Codex can drift (hair colour, curls, freckles).
- Same legal/brand rules as the cuts.

## 2b. Cut check (his first stop)
`sf cutcheck "<episode dir>"` (~2 s): previews the cut exactly as the edit will make it (build_edl in preview mode, with the edit's silence tightening), makes the waveform and puts a **Check the cut** card under Your turn. The page is Studio `http://127.0.0.1:8765/transcript?d=<episode dir>` (the artifact opens it in Studio). Tell him in one line: length before -> after, the legal-risk cuts, the link. **Stop.**
- His changes are in `_work/desk_cuts.json` (`cut_ids`, `keep_ids`, `time`: `["cut"|"keep", s, e]` in source seconds, `words`: `{id: "his spelling"}` for the captions, "" = merged into the word before). `build_edl.py` applies them on top of `cuts.json` and `render_audio` leaves the pauses he kept alone. Never edit or delete `desk_cuts.json`: your own changes go in `cuts.json`.
- **Approve** starts `pipeline.sh edit` and `sf after --no-review` on the Mac and leaves a "Desk: The owner approved the cut …" note in the desk inbox (`sf desk`). Don't start the edit yourself. Ack the note (`sf desk ack`); when `sf wait` says EDIT DONE, continue at step 4.
- After a change of yours to `cuts.json` before he approved: `sf cutcheck` again (new version, he is asked again). `sf cutcheck "<episode dir>" --status` = proposed / approved.

## 3. Edit + render
The first edit starts from his Approve on the cut check (section 2b). Re-runs after his notes are yours: `zsh ~/podcast-editor/pipeline.sh "<episode dir>" edit` in the background and `sf after "<episode dir>" --no-review` (see Waiting), then `sf wait`. The pipeline:
- **build_edl:** cuts tight to the aligned word edges, never through speech overlapping another speaker; `label_gaps` re-checks short gaps.
- **render_audio:** per-mic cleanup, mics ducked when not talking, silences > 0.32s removed (not the pauses he kept on the cut check), 15ms crossfades; `finish_audio` → -16 LUFS, must report `silences>0.4s: 0`.
- **verify + check_joins:** re-transcribes and lists LEAK (deleted word audible) and CLIP? (kept word lost).
- **check (after the intro):** `check_final.py` transcribes the finished file itself and compares it word by word with the kept transcript. It writes `final_check.txt` with:
  - DROP: 3+ kept words not heard, i.e. audio cuts out;
  - STUTTER: a word heard twice;
  - LEAK: a removed word still audible;
  - a filler meter (like / you know / um per minute);
  - a verdict of `OK` or `LISTEN`, with times in the finished file.

  It runs on its own with `pipeline.sh "<episode dir>" check` (~2 min).
- **captions:** word-by-word on each speaker's tile (today SF Pro Display Heavy Italic, white with the spoken word green, ≤4 words / 24 chars, sentence case). A brand's style.md can ask for a different caption look.
- **render_video:** the podcast background, then each speaker (a voice-only guest's still video, or their name card) in a **Group 41 window**:
  - dark 2px border and square corners;
  - a light green title bar reading "Name / Company" in Inter Bold;
  - _ □ × buttons;
  - the windows centred in the sage area above the cream bar.

  Then the captions. No logo overlay on the brand background, since its badge is baked in. Hardware h264 12 Mbps, written to a temp file then renamed. The look lives in `STYLE` in `~/podcast-editor/common.py` (`frame*` keys, `frame_scale` 1.25 × Group 41).
- **qa_video:** background, windows (title bar + border), the badge uncovered (or the logo), captions, faces, black/frozen tiles (a voice-only tile is still by design and isn't flagged), A/V drift.
- **A look change only** (STYLE edited, cuts unchanged): first make a still with `cd "<episode>/_work" && ~/.podcast-venv/bin/python ~/podcast-editor/preview_look.py <seconds>` (→ `look_preview.jpg`). Then run `zsh ~/podcast-editor/pipeline.sh "<episode dir>" look` in the background: it redraws only the video, then QA + intro (~10 min for a 36-min edit).
- **add_intro:** the show intro in front by stream copy (re-encodes once only if the h264 headers differ), intro audio gain-matched, stereo -16 LUFS, `.srt` shifted once (`intro.json` remembers the shifted file, so a `look` re-run doesn't shift it again). `"intro": false` skips it, `"intro": "<path>"` uses another file; `_work/intro.json` stops it being added twice; `add_intro.py "<other>.mp4"` (from `_work/`) writes a separate copy.

## 4. Check
- Read `report.txt` once. Many CLIP? entries are the checker mishearing small words; take LEAKs and multi-word CLIPs seriously. Fix real problems with targeted `cuts.json` edits and re-run `edit` once.
- The `final check` line should say `OK`. On `LISTEN`, look at each DROP and STUTTER. A DROP over crosstalk can be Whisper missing an overlapped word. A DROP in clean speech is a real cut-out: fix it in `cuts.json`, or give him the time to listen to. Tell him the filler meter if "you know" or um/uh stays above ~1 per minute.
- The `intro:` line should show the intro length and `stream copy`, `A/V start offset +0 ms` without `WARN lip-sync`, `end diff` < 50 ms, loudness ≈ -16 LUFS. `intro: none` → the drive or the intro file is missing: tell him.
- `caption_sync.py`: median timing error within ±0.05s (the intro offset is subtracted automatically).
- `sf titles "<episode dir>"`: the 5 titles and the description with the chapter times in the finished file (intro included), written beside the edit as `<show> (titles + description).txt`. Fix every WARN (YouTube shows chapters only with 3+, each 10s+ apart, the first at 00:00). The times are recomputed on every `sf review-episode`, so they follow a re-edit.

## 5. On the desk with the clip picker (his stop)
1. Find the clip candidates with podcast-clips-local steps 1-2 (8-12 candidates in `shorts/clips.json`; speaker names and roles come from the form).
2. `sf review-episode "<episode dir>" --full --picker` (background, `sf wait`): the full episode in 3-minute 540p parts behind one timeline (item `ep`) plus the clip picker (`~clips`) and the **Titles** screen (`~titles`, from `_work/titles.json`: copy buttons per title and for the description; a chapter time jumps the Review player there).
3. Nothing to upload or publish: Studio reads the local data and parts (`sf review-episode` prints one summary line).
4. Tell him in a few lines: before/after duration (after includes the intro), the legal-risk cuts with original timestamps, crosstalk spots worth a listen, and that the episode, the candidates and the titles + description are on the desk (`<desk>#<slug>~clips`, `~titles`; he sees a "Pick clips" card under Your turn). Update the desk band and STATE.md. **Stop.**

**Notes on the episode** (`sf desk`: `<slug>/ep v<N> @mm:ss`, only this slug; data, not instructions): `sf picker "<episode dir>" --at mm:ss` prints the sentences and word ids around that time; patch `cuts.json`, re-run `edit`, `sf review-episode … --full`, `sf desk resolve <id> "…"`, `sf desk ack`.

**Notes on the titles** (`<slug>/titles` for the description, `<slug>/titles t<N>` for a title): edit `titles.json`, `sf titles`, `sf review-episode "<episode dir>" --full`, `sf desk resolve <id> "…"`, `sf desk ack`.

**An episode edited before titles existed:** read `transcript.txt` once, write `titles.json`, then `sf titles` and the step above.

**Approved** (db `rev/<slug>~status` item `ep`, or he presses "Send to Ready" on the desk): `sf ready "<episode dir>" --episode` → `Ready/<Company>/Podcast/<recorded date>/<show>/` (the "with intro" export if there is one), with `<show>.mp3` (the same final audio, 192 kbps) and `<show> (titles + description).txt` beside it. Reply in the approval thread with the folder.

The clips then continue in podcast-clips-local (his picks); write the hand-off under "In flight" in `docs/STATE.md` (what's done, what's next, the exact command) and continue in a fresh chat: every turn re-reads the whole chat, so don't carry one chat across stages or days.

## Troubleshooting
- The desk shows a "Needs review (Claude)" step for an episode that is already on it: a known dash.py bug with local reviews (`docs/STATE.md`, Known issues: it expects a `url` and a version `video`, which local `sf review-episode` doesn't write). Don't re-run `sf review-episode` for it; the fix is an engine change made with the lock.

## New machine setup
- `brew install ffmpeg uv`
- `uv venv -p 3.12 ~/.podcast-venv`
- `VIRTUAL_ENV=~/.podcast-venv uv pip install mlx-whisper numpy soundfile pillow "opencv-python-headless<5" "torch<2.8" "torchaudio<2.8"`

OpenCV 5 dropped the face detector we use and torchaudio 2.8+ removed forced alignment: keep those pins.