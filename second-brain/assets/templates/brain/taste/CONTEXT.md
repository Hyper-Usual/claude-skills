# Taste book - videos and ads the owner likes

In an umbrella the taste book sits beside the brands and every brand shares it. In a one-brand brain it sits inside the brain.

Any agent making a video, an ad, a thumbnail or a caption style reads the items for its brand and format. It copies what the owner says they like, not everything in a reference. The brand's own files (`brand/brandbook.md`, `brand/style-<format>.md`) win over a reference.

## Shelves

- **`short-form/`, `long-form/`, `ads-video/`, `ads-static/`:** one folder per item, `<id>-<slug>/`, holding:
  - `notes.md`: the frontmatter (id, format, brands, likes, source, added, status), **What I like** in the owner's words, and **Study**, which the script writes
  - the media: `video.<ext>` or `image.<ext>`
  - for videos: `sheet.jpg` (one frame per shot), `hook.jpg` (the first 6 s, every 0.5 s), `study.json` (length, shape, shots, cuts per minute, average shot, first cut)
  - for images: `preview.jpg`, `study.json` (size, shape, main colours)
- **`inbox/<format>/`:** drop files here, then run `taste.py study`.
- **`_index.md`** (for people and agents) and **`index.json`** (for a video desk) are generated from the notes. Never edit them.
- **`_removed/`:** items taken out. They are kept but not used.

## Add, change, remove

Run from the folder that holds `_tools/` (a brain, or the umbrella). The script finds the taste book itself.
- `python3 -I _tools/taste.py add <link|file> --format short-form --brand <brand>|any --likes hook,pacing --note "what I like"`
  - Add `--cookies chrome` for a link that wants a login.
- `taste.py study`: takes in the inbox and studies anything not studied yet
- `taste.py tag <id> --brand .. --likes ..`, `taste.py note <id> "<text>"`, `taste.py remove <id>`
- `taste.py list [--brand B] [--format F] [--out FILE]`

A video desk adds items by calling `taste.py add`. It keeps no copy of its own.

Likes: look, captions, effects, graphics, hook, pacing, sound, copy, layout, angle, product, cta.

## Check

`taste.py study` writes a study for every item. An item whose link could not be downloaded keeps `status: failed` with the reason, and `todo.py` lists it. Downloads are for studying only: they are never published or reused in an edit.
