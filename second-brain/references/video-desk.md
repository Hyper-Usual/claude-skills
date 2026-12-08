# The contract with a video desk

Read this when building or changing a tool that edits videos from a brain: a desk, an editor, a render pipeline. The brain and the desk share no code. The desk reads files, writes a few of its own lines, and runs the brain's scripts. It keeps no brand guidelines, taste or project list of its own.

## What the desk reads

| For | File |
|---|---|
| the companies | the umbrella's folders that hold an `AGENTS.md` (or the one brain), and `_index.md` |
| colours, fonts, logos | `brand/brand.json` and `brand/brandbook.md`, with the files in `brand/assets/` |
| how a format is cut | `brand/formats.md` and `brand/style-<format>.md` |
| captions, names and spellings, words never to use | `brand/voice.md` |
| rules from past feedback | `memory/learned.md` |
| videos and ads the owner likes | the taste book's `index.json` (and each item's folder) |
| projects | `work/*/CONTEXT.md` and the board, `work/_index.md` |
| where footage comes from, where videos go | `_meta/settings.json`: `footage_from`, `deliver_to`, `watch`; a project's own `deliver_to:` wins |

Approved only:
- The desk uses files in `brand/`, which are approved by definition.
- A brand with no approved brandbook or style yet gets a plain message ("no approved brandbook yet: stage 04"), never a guess.
- Drafts in `setup/*/output/` are not for rendering.

## What the desk writes

| When | It writes |
|---|---|
| the owner picks the folders the first time for a brand | `_meta/settings.json` |
| a new video is started from linked files | `work/yyyy-mm-<slug>/CONTEXT.md` copied from `_templates/project.md`, status `editing`, each file under Files with path, size and modified date; the board; a log line |
| the video is on the desk waiting for the owner | status `review`, a History line, a log line |
| it is rendered into `deliver_to` | status `ready`, the output path, a History line, a log line |
| the owner marks it posted | status `posted` |
| a note scoped "just here" or "this video" | the project's folder |
| a note scoped "this series" or "always" | `memory/learned.md`, with where it came from |
| the owner adds a video or ad they like | `python3 -I _tools/taste.py add <link or file> --format .. --brand .. --likes .. --note ".."`, then `taste.py study` |

After a status change it runs `python3 -I _tools/index.py work --board`, and `index.py . --brands` in an umbrella. It never writes `brand/`, `sources/` or a generated file.

## Linked files

A file the owner links (chosen in Finder, found by search, or dropped) stays where it is. The project records its path, size and modified date. On open, the desk checks each one, and when it has moved, it offers to find it again by name and size. If the drive holding the brain is not mounted, the desk says where it looked and stops; it never shows an empty desk.
