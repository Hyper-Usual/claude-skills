# {Brand} brain - the brain in one screen

The flow: the owner answers the questionnaire once; setup fills `brand/` from the website and the owner's own guideline files; then every task works from `brand/`, the taste book and memory, and records its work in `work/`.

| Step | Job | Check |
|---|---|---|
| [questionnaire](setup/questionnaire.md) | website, guideline files, formats, footage folders, names to keep out | the owner answers |
| [01_crawl](setup/01_crawl/CONTEXT.md) | read every page of the site | script |
| [02_extract](setup/02_extract/CONTEXT.md) | every page into cited claim lines | script |
| [03_reconcile](setup/03_reconcile/CONTEXT.md) | findings; draft company, positioning, voice | the owner settles each finding and approves |
| [04_brandbook](setup/04_brandbook/CONTEXT.md) | colours, fonts, image style, logo, from the site and the guidelines | the owner approves |
| [05_styles](setup/05_styles/CONTEXT.md) | formats, and an editing style for each from the taste book | the owner approves each style |

- **Factory** (stable, read by tasks): `brand/` (approved only), `memory/learned.md`, the taste book.
- **Product** (new each run): each stage's `output/`, each project's folder, `report/`.
- **Raw** (never edited, never read by tasks): `sources/`.

Status is what is on disk:
- a stage is done when its `check.md` starts with `pass`
- a brand file is approved when it sits in `brand/` with `status: approved`
- a project's status is the `status:` line in its `CONTEXT.md`

`python3 -I _tools/todo.py` collects all of it into `_todo.md`.

## Where this breaks from icm-architect, on purpose

- **Folder names.** `brand/` is the factory icm-architect calls `_shared/`. `setup/` holds the pipeline it puts in `stages/`, beside the questionnaire. `work/` is a record shelf. The names stay because people and video desks already use them.
- **The taste book.** In an umbrella the taste book sits beside the brands, as their shared factory. Nothing else about a brand lives outside its brain.
