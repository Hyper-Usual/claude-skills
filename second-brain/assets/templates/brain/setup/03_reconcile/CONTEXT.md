# 03_reconcile - inconsistencies, then what the company is

One job: find every place the site disagrees with itself, is unclear, or has a mistake to fix, then draft the company, its positioning and its voice from the claims.

## Inputs
- Working (this run): `../02_extract/output/_flags.md`, `../02_extract/output/_by-topic.md`, and one topic file at a time from `../02_extract/output/topics/` (write them all with `python3 -I _tools/claims.py group`)
- Reference (every run): `../../_meta/schema.md`
- Reference (every run): `../../brand/company.md`, `../../brand/positioning.md`, `../../brand/voice.md` (their sections; on a refresh, the approved text)

Do NOT load: the batch files, several topic files at once, or `sources/site/pages/`. Open a single page only to read a quote in context.

## Process
1. Read `_flags.md` first. It is the script's list of topics where numbers, prices, names, contacts or taglines differ, lines that may be stale, and possible errors on the site itself.
2. Go through the topic files one at a time, in the order `_by-topic.md` lists them. Copy `../../_templates/inconsistencies.md` to `output/inconsistencies.md`, then write every contradiction, drift, stale line, gap, uncertainty and error into it.
   - Errors need a look in context. Words run together in the page code may be layout; test text left in a form is a real mistake.
   - For each item give every version, quoted and cited, its kind and severity, and a proposed truth marked "proposal".
   - Put high-severity items first.
3. Copy `../../brand/company.md`, `positioning.md` and `voice.md` into `output/`. Fill them section by section, using only cited claims, and set their `status:` to `draft`. Where an item isn't settled yet, write `(see inconsistencies #n)` instead of picking a version.
4. Run `python3 -I _tools/claims.py check`.

## Outputs
- `output/inconsistencies.md`
- `output/company.md`, `output/positioning.md`, `output/voice.md` (drafts)
- `work/yyyy-mm-website-fixes/CONTEXT.md`, once the owner has said which errors to fix

## Check
The owner goes through `inconsistencies.md` item by item and picks a version or states the truth.
- Ask with the question tool, high severity first, up to 4 items per call.
- Each item is one question: its title, with every version as a choice and the proposal first, marked "(Recommended)". The owner can type their own truth.
- Errors on the site ask "Fix (Recommended)", "Leave it".
- Approving the drafts is one more question: "Approve (Recommended)", "I want changes".
- Each answer goes into `brand/decisions.md`, and the drafts in `output/` are updated to match.
- Every error the owner says to `fix` becomes a line in `work/yyyy-mm-website-fixes/CONTEXT.md`. Copy `_templates/project.md` there the first time, with status `planned`, and list each fix under Next as `- [ ] page: what to change`. Then regenerate the board.
- When the owner approves the drafts, run `python3 -I _tools/approve.py 03_reconcile`. It fails while any item has no answer in `decisions.md` or `claims.py check` fails. Otherwise it moves the three drafts into `brand/` as approved and writes `check.md` here: `pass`, the date, and the number of items settled.
