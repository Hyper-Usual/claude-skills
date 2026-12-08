---
name: "live-markup"
description: "Add live markup to a reel or podcast clip on the Mac: a marker pen that strikes, circles, boxes, highlights, writes and ticks things on screen as the speaker says them (shortform-editor markup graphic)."
---

> **This person's setup:** read `~/.video-desk/config.json` first (written by the video-desk setup skill). `<library>` below is its `library` folder; companies, their brands and content types are listed there. No config yet → run the **video-desk-setup** skill first.

# Live markup (edit style)

A felt-tip marker comes into frame and draws on whatever the viewer is looking at (a screenshot, a screen recording, a card, sometimes the speaker) exactly on the word that names the thing. It's the "Requirements ~~Video editing experience~~" / "highlight No. 1, write *you*, tick it" / "red box round the code" look from the reference reels (Justyn Berkovits, Rui Fu, Josh Blatchford; local copies in `~/shortform-editor/reference/markup_refs/`).

This skill is a layer on top of **reel-edit-local** (and podcast-clips-local). Follow that skill for prep, plan, storyboard, render and review, and its token rules. This one only covers the markup pass.

## Where things are
- Graphic: `{"type": "markup", ...}` in `plan.json` overlays, rendered by `~/shortform-editor/engine/web/markup.js`. Reference: the **Live markup** paragraph in `~/shortform-editor/docs/plan_reference.md`.
- Placement: `sf grid <dir> <word id|@sec|s<shot>> [...] [--clean]` builds the plan and writes `_sf/markup/grid_*.jpg` (the composited frame at that moment, 540x960, lines every 0.05, labels every 0.1, Instagram UI zone in red). Read coordinates off it; never guess them.
- Recordly recordings: `sf clicks <dir> <b-roll shot no.>` gives each click's output time, word id and frame x/y as a ready-made circle mark (see the recordly-screen-broll skill).
- Ink: brand `markup` block in `brands/<b>/brand.json` (e.g. `alert` pen, `accent` highlighter). Override per overlay with `ink` / `hl`, per mark with `color`.
- Worked example: `~/shortform-editor/_scratch/markup_test/plan.json` (strikes, highlight + write + check, box round code, scribble, Recordly clicks to circle, write + arrow on camera).

## When markup earns its place
One idea per markup, 1-4 marks, each on the word that names its target.
- "You don't need X / forget X": `strike` (or `scribble` for a harder no) across X.
- "This one / here / look at": `circle` or `box` round it; `arrow` when the thing is small.
- Lists and choices: `highlight` the row, `write` one or two words next to it, `check` it.
- A number or key phrase in a doc: `underline` (`double: true` for emphasis).
- Before and after: `cross` or `scribble` the old, `write` the new beside it.
- Screen walkthroughs (Recordly): `circle`/`box` what he clicks, as he clicks it.

Taste rules:
- Mark the picture, not the speaker: b-roll, screenshots, screen recordings and cards first. On camera only on medium/wide framing, next to the face (labels, arrows), never over it.
- Two or three markups per minute is plenty; skip it where the line has nothing visible to mark.
- `write` is 1-3 words in handwriting; longer text belongs in a card or the captions.
- Marks run one after another (one pen). Fast talker or many marks: `"speed": 1.3-1.8`, or fewer marks.

## Workflow (inside a reel edit, after the plan's cut and shots exist)
1. **Pick beats** from `_sf/transcript.txt` (already read): the lines above, plus anything already shown as b-roll or cards.
2. **Give the marks a still picture.** Image b-roll under marks needs `"kb": false` (Ken Burns slides it under the ink). Prefer `"fit": "contain"` for screenshots and recordings so the whole UI is visible. Over a card, start the marks at least 0.5 s after the card's `at` (it pops in first).
3. **Grid it once per markup:** `sf grid <dir> <first mark word id> [<another> ...]` (one call, several ids). Look at each grid image once and read the coordinates:
   - `from`/`to` = [x, y] of the line's ends (strike through the middle of the text line; underline just below it);
   - `box` = [x, y, w, h], top-left + size of the thing (the text line for highlight/circle/scribble; the block for box);
   - `pos` = [x, y] for check/cross (centre) and write (left-middle of the first letter, or `align: "center"`).
   Keep everything inside x 0.05-0.9, y 0.08-0.8 (the red zones are Instagram UI).
4. **Write the overlay** with `edit_block` in `plan.json`:
   ```json
   {"type": "markup", "at": 7, "until": 26, "marks": [
     {"kind": "strike", "from": [0.11, 0.423], "to": [0.44, 0.419], "at": 8},
     {"kind": "highlight", "box": [0.112, 0.468, 0.28, 0.026], "at": 21},
     {"kind": "write", "text": "yes", "pos": [0.42, 0.478], "size": 80, "at": 22},
     {"kind": "check", "pos": [0.56, 0.474], "at": 23},
     {"kind": "box", "box": [0.14, 0.551, 0.53, 0.02], "at": 24}
   ]}
   ```
   Other kinds: `underline` (from/to, `double`), `circle` (box, or pos + `r` px), `scribble` (box), `arrow` (from to, `bend`), `cross` (pos, `size`), `path` (`pts`). Per mark: `color`, `width`, `dur`, `dt`, `pen: false`, `sfx: false`. Overlay: `speed`, `rough`, `width`, `pen: false`, `pen_scale`, `across_cuts`.
5. **Iterate:** `sf iterate <dir>`. Fix the markup WARNs:
   - "mark(s) ... don't finish before the cut": set the `speed` it suggests, drop a mark, or extend the shot (`until`). The overlay is cut with the shot its first mark lands in, so ink never floats onto the next shot.
   - "reaches Instagram's UI zone": move the mark up or left.
   Then `sf peek <dir> changed`. If a mark misses its target, re-run `sf grid` for that word only and nudge the numbers.
6. Carry on with reel-edit-local (storyboard review, render, review page). Each mark gets a soft felt-tip scratch SFX automatically.

## Troubleshooting
- Marks drift off the text: the b-roll image still has Ken Burns (`"kb": false`), or it's a camera shot with jump-cut punch-ins (`"jump_zoom": false`, or move the markup to b-roll).
- Handwriting too small or large: `size` (px, default 96); it reads best at 70-110 on a 1080-wide frame.
- Pen covers the target too long: `pen_scale: 0.7`, or `pen: false` on that mark (the ink draws itself).
- Engine changes to the graphic follow `~/shortform-editor/CLAUDE.md` (`sf dev show engine/web/markup.js:<symbol>`, `sf dev check`, `sf dev golden check`; preview every mark kind with `sf gallery <brand>`).