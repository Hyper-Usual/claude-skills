# 05_styles - formats, and an editing style for each

One job: record which formats the brand makes, and how each should be cut, from the videos the owner likes in the taste book.

## Inputs
- Working (this run): the owner's answer to question 4 of `../questionnaire.md`
- Working (this run): `output/taste-<format>.md` for each format, written by `python3 -I _tools/taste.py list --brand <brand> --format <format> --out setup/05_styles/output/taste-<format>.md`
- Reference (every run): `../../_templates/style.md`, `../../brand/brandbook.md`

Do NOT load: `brand/company.md`, `brand/positioning.md`, the claim batches, the whole taste book.

## Process
1. Copy `../../brand/formats.md` to `output/formats.md` and fill it: each format the brand makes, its shape, and its style file.
2. For each format, the owner picks 1 to 5 taste items tagged for this brand or for any brand. Ask with the question tool, several choices allowed: each item's title and what the owner likes about it. Ask about approving each style the same way.
   - If there are none yet, they add some: `python3 -I _tools/taste.py add <link or file> --format <format> --brand <brand> --likes <what> --note "<why>"`, or from a video desk.
   - Links that want a login take `--cookies chrome` (or `safari`, `firefox`).
   - If a link still fails, ask the owner for the file.
3. Run `taste.py list ... --out ...` for the format. It lists the items with their numbers (cuts per minute, average shot, first cut), what the owner likes about each, and where their frame sheets are.
4. Look at each item's `sheet.jpg` and `hook.jpg` beside the numbers. Then copy `../../_templates/style.md` to `output/style-<format>.md` and fill it:
   - Say only what the frames, the numbers and the owner's likes show, and mark anything else "(guess)".
   - Copy what the owner says they like, not everything in a reference.
   - Cite each item by its id: `(taste <id>)`.
   - Sound is not analysed.

## Outputs
- `output/formats.md`, `output/style-<format>.md` (drafts), `output/taste-<format>.md`

## Check
The owner approves each style, or marks the format skipped in `formats.md`. Run `python3 -I _tools/approve.py 05_styles [style-<format>.md ...]` to move the approved files into `brand/`. `check.md` passes once every format in `formats.md` has an approved style or is marked skipped.
