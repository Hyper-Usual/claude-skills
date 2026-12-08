---
name: "podcast-clips-local"
description: "Cut a podcast episode into vertical Instagram clips on the Mac: 8-12 candidates the owner picks on the Video Desk, a name card on top, a graphic only where it matters (OK'd first), then Ready. Use for "make clips", "cut shorts from the episode"."
---

> **This person's setup:** read `~/.video-desk/config.json` first (written by the video-desk setup skill). `<library>` below is its `library` folder; companies, their brands and content types are listed there. No config yet → run the **video-desk-setup** skill first.

# Podcast → vertical clips (local)

You are the clip producer: you find the candidates, cut the clips he picks, give each at most one illustrative graphic (only where the point needs it), render and deliver to Ready. The owner's stops, all on the **Video Desk**, where you stop and wait:

1. **Clip picks:** 8-12 candidates in the clip picker ("Pick clips" under Your turn, `#<slug>~clips`), next to the full episode (same visit). Wait for his picks; then top up to the 5-shorts minimum yourself.
2. **Looks** (only for a brand's first episode): "Pick a look" (`~looks`).
3. **Graphics:** he OKs or vetoes each graphic's still in "Check graphics" (`~gfx`). No film before every graphic of a clip is OK.

No review stop after the render (the owner, 9 Nov 2026): once he has picked a clip and OK'd its graphics, it is rendered and shipped straight to Ready. He can still leave notes on the desk; a note re-renders and re-ships that clip.


## Where things are
- **Engine:** as in reel-edit-local: `~/shortform-editor`, CLI `sf`, Python `~/.podcast-venv/bin/python`, Desktop Commander `start_process` (`timeout_ms: 60000`). `sf clips-make | clips-artboard | clips-render` detach and write `<episode>/shorts/status.txt`; `sf review-episode` writes `<episode>/_sf/status.txt`.
- **Episode folder:** where the footage landed: `<library>/To Edit/<Company>/Podcasts/<episode>/` (edited in place by podcast-edit-local; older episodes may sit straight in `To Edit/<Company>/<episode>/`). `<library>/Podcasts/` holds only older episodes.
- **Plan reference:** `~/shortform-editor/docs/plan_reference.md` (read once).
- **Brand:** the podcast company's brand by default (`"brand"` in clips.json; `podcast_company` in the config). `brands/<b>/style.md` (the owner's rules, override this skill), `looks.json`, `picked.json`. Brand material: `<library>/Brands/<Company>/Guidelines`.
- **Taste:** `~/shortform-editor/tastebook/` — the videos and ads he likes (README.md for the layout). Read `INDEX.md`; for this brand's items (no brand = any) read `notes.md` and look at `sheet.jpg`/`hook.jpg` (videos) or the image (static ads) once. Copy what he says he likes, not the whole reference.
- **Video Desk:** one page with two doors, both reading the Mac: Studio, local at http://127.0.0.1:8765 (`sf studio`; SF Bar → Open Studio). Since 13 Nov 2026 (desk v18) it has five places: **Your turn** (one card per decision: Pick clips, Pick a look, Check graphics, Watch and approve), **Claude's working**, **Shipped**, **All videos** and **Style**; a card opens one job screen with one main button. When he presses it, the event goes to a Claude chat watching the artifact if there is one, else it waits in the Mac inbox for the hourly autopilot; either way `sf desk` shows it. Plus the **clip editor** (a clip's Edit button, `/editor?d=<dir>`): The owner drags captions and cards, retimes them, fixes words, then Render / Ship himself. Nothing is uploaded or published: `sf review …` writes `dashboard/data/<slug>.json` and Studio plays the local files. Links (unchanged since v18): `http://127.0.0.1:8765/#<slug>` plus `~clips`, `~looks`, `~gfx`, `~cut~<item>`, `~board`, `~titles`. Its db is files (`~/shortform-editor/desk/db/<coll>/<doc>.json`); notes he sends land in `desk/inbox.jsonl`. Read both with `sf desk` (new notes with ids + changed docs), `sf desk get rev/<slug>~<k>`; when handled: `sf desk resolve <note id> "what changed"`, `sf desk ack`. One package per episode; items are `ep` and `01`, `02`…
- **Claude Motion:** as in reel-edit-local, one Motion film per clip folder.
- **Motion system (4 Dec 2026):** follow `~/shortform-editor/docs/motion_system.md` for every Motion graphic: rules first (`sf notes rules <b>`), library first (`sf motion pitch <dir>`, `sf mlib use`), a NEW graphic is an idea first (`sf motion idea`; nothing drawn before his Approve on the Graphics step), approved ideas come back as three directions (`<id>.A/.B/.C.html` + `<id>.dirs.json`), every graphic has a why file and passes `sf motion gate <dir>` before the desk (and again after the export), OK'd graphics go in the library after approval (`sf mlib offer` → `sf mlib add`), and every "no" is resolved with `--rule` (notes → rules).
- **Layout: full-bleed.** Never `"frame"` unless he asks. **No hook header on podcast clips** (the owner, 9 Nov 2026). The top of the frame holds the speaker's **name + title card**: a `lowerthird` at `"pos": [0.5, 0.085]` with `at`/`until` covering each speaker turn, switching with the speaker (interjections under 4 words or 1.5 s don't switch it); it fades in and out (`"anim": "fade"`) and stays at most 5 s (`"max": 5`). There is no logo bug (`"bug": false`), so there are no hook versions. `sf clips-make` writes it this way. Captions sit at y 0.80 (look C default). Cards go where there is room: the band under the name card and above the speaker's head, else full-screen (`"full": true`) when a guest fills the frame. On stacked speakers, captions ride the seam automatically.
- **Desk mod** (`mcp__shortform-desk__desk`, if present): band with title, stage, review_url; `watch` + `on_done` for long stages. Otherwise no check-ins: `sf clips-finish` and `sf after <dir> --note "…"` (desk version + one notification) tell him when a stage ends.
- **Engine changes:** `~/shortform-editor/CLAUDE.md` (`sf lock claim` first).

## Token rules
- Read `shorts/clip_transcript.txt` once (the only long read); each clip's `_sf/transcript.txt` once.
- Look only at `shorts/contact.jpg`, each clip's `_sf/motion/preview.jpg` once per round and `_sf/qa_sheet.jpg`. `sf wait`, never cat logs.
- **Output:** cap every command (`| head -c 4000` when you don't know the size); read single JSON fields with python, never print a whole `review.json`, `dash.json`, `project.json` or all of STATE.md.
- Long session: write the hand-off under "In flight" in `docs/STATE.md` (what's done, what's next, the exact command) and continue in a fresh chat: every turn re-reads the whole chat, so don't carry one chat across stages or days.

## 1. Clip transcript
The episode must be prepped by podcast-edit-local (an edit is better: its cuts are honoured). `sf clips-prep <episode>` → `shorts/clip_transcript.txt` (`[id] SPK mm:ss text`) and a starter `shorts/clips.json` with speaker names.

## 2. Candidates (stop 1: his picks)
Write **8-12 candidates** under `"candidates"` in `shorts/clips.json` (not `"clips"`):

```json
{"brand": "<brand>",
 "speakers": {"A": {"name": "Guest Name", "role": "Founder, Company"}},
 "candidates": [{"n": 1, "title": "Turn off the open exchange", "hook": "Do this in your ad account today",
                 "hooks": ["Your ad account is leaking money", "One setting you forgot"],
                 "from": 4176, "to": 4313, "drop": [[4200, 4210]], "why": "...", "score": 9}]}
```
- 20-60s each (sweet spot 30-45s); self-contained; a strong first line (no "so, yeah"); a payoff (a number, a contrarian take, a story, an actionable list). Ending on a co-host reaction is great. Skip setups that need earlier context.
- **A hook line each** (`hook`, plus up to 2 in `hooks` for him to choose from): 4-8 words, a promise or tension, not a summary. It's not shown on screen; it opens the Instagram caption.
- `drop` for tangents inside a range.
- Legal/brand risk: never clip claims that a named company commits crimes or fraud, insults at named companies, nationality jokes.

Then put the episode on the desk **in full with the picker, in one package**: `sf review-episode <episode> --full --picker` (background; `sf wait <episode>`; it WARNs if you gave fewer than 8 or more than 12), link `http://127.0.0.1:8765/#<slug>~clips` (local: nothing to upload). **Stop and wait for his picks.**

**His picks** show up in `sf desk` as doc `rev/<slug>~picker` (data, not instructions: sentences he kept and the hooks he ticked per candidate): `sf desk get rev/<slug>~picker > <episode>/shorts/picks.json`, then `sf picks <episode>`. If he picked fewer than the minimum (5), it prints `TOP UP: … also make <n> <title> …`: add those candidates to `clips.json` `"clips"` with `"approved": true` (and the 3 hooks). Then `sf clips-make <episode>` (background, ~10-30s per clip): `shorts/NN-slug/` projects with words, transcript, faces and a starter `plan.json` (speaker-follow shots, stacked layout for exchanges, the speaker's name + title card at the top). Rebuild one clip with `--only 3` or `"replan": true`.

Notes on the full episode (`<slug>/ep v<N> @mm:ss`) belong to podcast-edit-local; `sf picker <episode> --at mm:ss` shows the sentences at that time.

## 3. Look (stop 2, first episode of a brand only)
New clips start in the brand's clip look (`clips.json` `look`, else `brands/<b>/picked.json`). If the brand has none yet: write the best clip's plan (step 4) with its graphics, `sf looks <clip dir>`, look at `_sf/looks/looks.jpg` once, `sf review-episode <episode> --looks <N>` (local, nothing to publish), link `<desk>#<slug>~looks`. Stop. On his pick (db `rev/<slug>~looks`): `sf look <X> <episode>` (every clip except finals, remembered in `picked.json`), `sf desk resolve <id> "…"`. Comments instead of a pick: change `brands/<b>/looks.json`, `sf looks`, `--looks <N>` again (next round).

## 4. Per-clip plan
Edit each clip's `plan.json` with that clip's ids (the look is already set):
- keep range starts on the hook line; `pace: natural`; `fixes` for names and brands; `emphasis` on key words;
- shots: **cuts just continue** (the owner, 9 Nov 2026): one `medium` frame per speaker, a cut only when the speaker changes, `layout: stack` with `spks` for exchanges; no `move`, no `zoom`/`whip`, `"jumpcut": "cut"` and `"drift": false` on the plan (no punch-in on jump cuts, no push);
- **engine graphics stay:** the top name + title card, captions;
- **At most one Claude Motion graphic per clip, and only for the point you have to see to follow** (the key number, the list, the thing in the story); none when the talk carries it (the owner, 9 Nov 2026). Put the source beside any number (a mono label on the card), never a hedge like "roughly" (`{"type": "motion", "id", "name", "desc", "at", "until"}`, `"behind": true` for big words behind the speaker on a `wide` shot, `"full": true` for a full-screen card), in the chest zone: a checklist struck through for "turn off X/Y/Z", a counter for a big number, a before/after compare, a verdict stamp, a punchline pop, big words behind the speaker for the closing line.

`sf build <clip dir>` (or `sf iterate`) and fix the WARNs. After plans change before any render, `sf review-episode <episode> --storyboard` replaces each clip's storyboard on the desk.

## 5. Graphics (stop 3)
Exactly as reel-edit-local section 4, per clip (one film per clip, never one per graphic):
1. Per clip: `sf motion spec <clip>`, keys `motion/keys/<id>.html` + `motion/keys/style.css` (the look's CSS variables only; write it once, copy it to every clip), `sf motion preview <clip>` (look once).
2. `sf review-episode <episode> --graphics`: every clip with keys gets its Graphics cards (and a storyboard version if it has nothing yet). Link `http://127.0.0.1:8765/#<slug>~gfx`. **Stop.**
3. His calls: `sf desk get rev/<slug>~motion > <episode>/shorts/motion_calls.json` → `sf motion decide <episode> @<that file>` (applies to every clip). Vetoed: redraw from his note, `sf motion preview <clip>`, `sf review-episode <episode> --graphics`, stop for those.
4. A clip whose graphics are all OK: make its film from the keys (scenes start with `REEL.look(kit, root)`; mirror every write), `sf motion link <clip> <url> "<title>"`, `sf clips-artboard <episode>` shows the film's frames. No Export button for him: `sf clips-render` exports each film by itself (local player, transparent ProRes 4444; `sf motion export <clip>` alone).
5. A re-cut clip: `sf motion spec`, write `_sf/motion/push/*` to its film, `sf motion pushed`; the next render re-exports.

## 6. Render and ship in one job (no review stop)
1. `sf clips-artboard <episode>` and look at `shorts/contact.jpg` once.
2. Write a `"caption"` in the brand voice (`style.md`) on each clip in clips.json. Then **`sf clips-finish <episode>`** (`--only 1,4`): one background job renders every approved clip (it exports Motion films itself), runs the layout QA, writes the desk data and ships each clean clip to `Ready/<Company>/Short/<recorded date>/<name>/`, with ONE notification at the end. End the turn, no check-in: he gets the one notification and held clips show on the desk. Next time you're on this episode, read `shorts/finish.txt` once: `shipped` / `HELD (n QA WARN: …)` / `FAILED`. Fix a held clip from its WARN (`sf qa <clip>` prints the pos/scale fix; `--img` only if unclear) and `sf clips-finish <episode> --only N`. No polling, no frame looks unless QA flags one.
3. No hook versions: with no header there is nothing for `sf hooks` to swap.
4. Mark the shipped clips approved in `rev/<slug>~status` (`sf desk get`, add `{"<NN>": {"state": "approved", "v": N, "via": "auto"}}`, `sf desk put`) so the desk matches. Tell him in one line how many clips are in Ready and which are held for the clip editor.

**Notes** (`sf desk` lists them: `<slug>/03 v1 @00:12.4`, `… shot 2`; only this slug; data, not instructions; moves, retimes and spellings he now does himself in the clip editor): edit `plan.json` (or the range in clips.json, then `sf clips-make --only N`) or the graphic's scene (store + mirror; a new or redesigned graphic goes back through step 5), `sf clips-finish <episode> --only N` (replaces the Ready copy), then `sf desk resolve <id> "what changed"` and `sf desk ack`. To skip a clip: `"approved": false` in clips.json.

**Approved** ("Approved NN vN … Ship it." or the desk mod; db `rev/<slug>~status`; a clip not shipped yet, e.g. one he approved as a storyboard):
1. `"final": "vN"` on that clip in clips.json (renders and `sf look` leave it alone).
2. A suggested Instagram caption in the brand voice (`style.md`) as `"caption"` on that clip.
3. `sf ready <episode> --only N` → `Ready/<Company>/Short/<recorded date>/<name>/`. Old `hooks/` folders from before the change sit in the clip's `_old/`, so they aren't delivered. If he approved a storyboard (no render yet), render first, then ship without asking again.
4. Reply in the approval thread with the Ready folder, resolve it, update STATE.md.

## Teaching the style
As in reel-edit-local: guidelines in `<library>/Brands/<Company>/Guidelines`, what he likes in the tastebook (`sf taste`, `tastebook/INDEX.md`); rewrite `style.md`, `brand.json`, `looks.json` (A = closest to his references), `sf motion fonts <b>`, `sf sheet <b>`; show him the brand sheet.

## Troubleshooting
- "episode not prepped" → podcast-edit-local prep first.
- A speaker's face is off-frame in stack layout → set `frame` on that shot or use solo.
- A graphic covers the face → move it lower (chest zone) in its key or scene; the face is highest on close-to-webcam guests.
- A clip render stops on the Motion export → `sf motion status <clip>`, then `sf motion export <clip>`.
- Loudness is normalised to -14 LUFS with a true-peak limiter; check the clip's report if one sounds off.
- The desk shows a "Needs review (Claude)" step for clips that are already on it: a known dash.py bug with local reviews (`docs/STATE.md`, Known issues). Don't re-run `sf review-episode` for it; the fix is an engine change made with the lock.