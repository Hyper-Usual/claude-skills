# Work - one folder per project

A project is anything with an outcome: a video, a series, a batch of clips, a campaign. The board, [_index.md](_index.md), is generated from each project's `status:` line. Never edit it by hand.

## Start a project
1. Copy `../_templates/project.md` to `work/yyyy-mm-<slug>/CONTEXT.md`.
2. Fill in the frontmatter (status `idea` or `planned`, format, owner, due date if there is one) and the brief.
3. Run `python3 -I _tools/index.py work --board`, and add a log line.

## Move a project
Change its `status:` only on the owner's word or a passed check, such as an approval on a video desk. Add a dated line under History saying why, regenerate the board, and add a log line.

## Inside a project
- **What it makes:** everything goes in its folder: `script.md`, `hooks.md`, `edit-notes.md`, the paths to its exports.
- **Brand files:** it links to `brand/` files and never copies them.
- **Next:** the single next action is always under Next.
- **Files:** footage it uses lives wherever the owner keeps it. The project lists each file under Files with its path, size and modified date, so a moved file can be found again.
- **Delivery:** `deliver_to:` in the frontmatter overrides `deliver_to` in `_meta/settings.json` for this project only.

## A video desk
A video desk works through the same files.
- It writes the status, History lines, the Files list and a log line at each stage.
- It never writes `brand/`.
- Its statuses map like this:
  - files linked and being prepared: `editing`
  - on the desk, waiting for the owner's OK: `review`
  - rendered into `deliver_to`: `ready`
  - the owner marks it posted: `posted`

## Close a project
Set the status to `posted` or `dropped` and add a one-line outcome under History. Anything learned that should change future work goes to `../memory/learned.md`.
