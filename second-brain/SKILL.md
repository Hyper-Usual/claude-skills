---
name: second-brain
description: Build and run a brand's second brain as one ICM folder. It reads the whole website and the owner's brand guidelines, records the company, its positioning and voice, finds every inconsistency, and keeps the brandbook, a taste book of videos the owner likes, editing styles, the project board and memory that a video desk reads. Use for "set up a brain for this website", "refresh the brain", "what is outstanding", "what do I have left to do", "what are we working on", "add this to the taste book", "log this", "start a project", or before any task that needs the brand.
license: MIT
---

# Second brain

One folder per brand holds everything an agent needs to work on that brand:
- what the company is and how it positions itself
- how it looks
- the videos and ads the owner likes, and how each format is cut
- what has been done, and what is in progress

The folder is the brain. This skill builds it and keeps it current. A video desk, or any agent, reads it and writes its work back.

Method: [icm-architect](https://github.com/RinDig/icm-architect) (Interpretable Context Methodology, Van Clief & McDermott, arXiv:2603.16021, MIT). This skill follows the same layout:
- `SKILL.md`
- `references/`
- `assets/templates/`
- `scripts/`, which are copied into a brain's `_tools/`

It builds one fixed form, so there is nothing to design. A new brain is a copy of [assets/templates/brain/](assets/templates/brain/). Each folder in it carries its own contract (`CONTEXT.md`), so the rules travel with the brain.

## The invariants

The ten from icm-architect hold here; [references/core.md](references/core.md) has the detail:
1. one folder, one job
2. a small entry file (`AGENTS.md`)
3. numbering encodes order
4. a contract in every working folder
5. factory apart from product
6. every step ends at a check
7. load only what the step needs (under about 8,000 tokens)
8. plain linked text, one home per fact
9. status on disk, generated indexes
10. instantiate by copying

What a brain adds:
- **`brand/` holds only approved, cited facts.** Drafts wait in their stage's `output/`, and `_tools/approve.py` moves them in on the owner's word.
- **Every quote is checked.**
  - A fact from the site carries `"exact words" (page-slug)`, and `_tools/claims.py check` fails any quote that isn't on its page.
  - A fact from the owner carries `(owner, yyyy-mm-dd)`, and one from their guideline files carries `(guidelines/<file>)`.
- **The site is evidence, not truth.** Where it disagrees with itself, every version is listed and the owner decides. `brand/decisions.md` keeps the record.
- **One taste book per owner.** It is shared by every brand in an umbrella, and every editing style cites its items.
- **Every session that changes a file adds one line** to `memory/log/<yyyy-mm>.md`.

Where a brain breaks an icm-architect convention on purpose (its folder names), its root `CONTEXT.md` says why.

## The brain

```
<Brand> Brain/                  one brand          <folder>/            several brands: the umbrella
├─ AGENTS.md  CLAUDE.md         L0: route by task  ├─ AGENTS.md CONTEXT.md _index.md _todo.md
├─ CONTEXT.md                   L1: one screen     ├─ taste/            the shared taste book
├─ setup/  questionnaire.md, 01_crawl … 05_styles  ├─ _tools/
├─ brand/  the factory: approved files only        └─ <Brand>/          one complete brain each (no taste/)
├─ work/   one folder per project, the board
├─ memory/ now, learned, log/
├─ taste/  the taste book (one brand only)
├─ sources/ raw: site pages, guideline files, fonts, logos
├─ report/ findings reports (generated)
└─ _meta/ (schema, settings.json, keep-out) _templates/ _tools/
```

[references/brain.md](references/brain.md) maps each part to icm-architect's forms and lists the defining moves and failure modes. [references/video-desk.md](references/video-desk.md) is the contract with a video desk.

## Modes

**Set up.** Use it the first time. Ask before installing anything.

**How to ask.** Every question in setup goes to the owner through the agent's question tool (in Claude: `AskUserQuestion`), never as a list of questions in a message.
- Up to 4 questions per call, each with 2 to 4 choices, the recommended one first and marked "(Recommended)".
- The owner can always type their own answer, so add no "Other" option.
- Use a text box for open answers (a name, a website, a folder path), and allow several choices where several can be true (formats, likes).
- Say in a single sentence what you are about to ask, then call the tool. After the answers come back, write each one where it belongs before asking the next set.
- Only when the agent has no question tool: ask in plain text, one question at a time, and wait.
1. Ask, in one call: one brand or several (choices), each brand's name and website (text), and where to keep it (text, with the current folder offered as a choice).
2. Use exactly the folder the owner picks. Nothing goes anywhere else.
3. Install by copying. Never overwrite anything already in the folder; if a brand's folder already exists, stop and ask.
   - **One brand:** copy [assets/templates/brain/](assets/templates/brain/) into the chosen folder as `<Brand> Brain/`, and every file in [scripts/](scripts/) into its `_tools/`.
   - **Several brands:**
     1. Copy [assets/templates/umbrella/](assets/templates/umbrella/) into the chosen folder, and `index.py`, `todo.py`, `taste.py`, `links.py` and `viz.py` into its `_tools/`.
     2. Copy the brain template once per brand, as `<Brand>/`, without its `taste/` (the umbrella's is shared). Copy every script into each brand's `_tools/`.
   - Replace `{Brand}` (and `{Owner}` in an umbrella) in `AGENTS.md` and `CONTEXT.md`.
   - If the empty working folders (`setup/*/output/`, `sources/site/pages/`) did not come across, create them.
   - Run `python3 -I _tools/taste.py index`, then `python3 -I _tools/links.py`, which must pass. In an umbrella, also run `python3 -I _tools/index.py . --brands`.
4. Check the tools the scripts use: `curl`, `python3`, `ffmpeg` and `yt-dlp` (for links). If any are missing, ask with the question tool whether to install them (`brew install ffmpeg yt-dlp` on a Mac): "Install now (Recommended)" or "Not now". Wait for the answer.
5. For each brand, run [setup/questionnaire.md](assets/templates/brain/setup/questionnaire.md), then [setup/](assets/templates/brain/setup/CONTEXT.md), stage by stage, from that brand's folder. The contracts are already written. Stop at each check.
6. **Material that already exists** (a brand book, approved colours and rules, videos the owner already collected) comes in through the same doors. [references/brain.md](references/brain.md), "Bringing in what exists", says how.

**Add a brand later.**
- **Several brands already:** copy the brain template into the umbrella as `<Brand>/`, without `taste/`. Run its questionnaire and setup, then regenerate the umbrella's `_index.md`.
- **One brand so far:** ask with the question tool whether to turn the folder into an umbrella. If yes:
  1. Make a new umbrella folder beside the brain.
  2. Move the brain into it unchanged, after the owner says yes.
  3. Move the brain's `taste/` up to the umbrella, and re-run `taste.py index` there.

**Work.** Use it for every other session. Open the brain's `AGENTS.md` (or the umbrella's) and route by task.
- **"What is outstanding" or "what do I have left":** run `python3 -I _tools/todo.py` and answer from `_todo.md`. It lists:
  - the questionnaire and setup still to run
  - findings to settle
  - drafts waiting for approval
  - open projects, with their next step and due date
  - taste items that failed
  - blockers and questions
- **Projects:** starting, moving or closing one is in `work/CONTEXT.md`.
- **Memory:** the log, the focus and rules learned from feedback are in `memory/CONTEXT.md`.
- **The taste book:** adding something the owner likes is in the taste book's `CONTEXT.md`.

**Update.** At the start of a set up, and whenever the owner asks whether things are up to date, run `python3 -I scripts/update.py` from the skill, or `python3 -I _tools/update.py` from a brain.
- It compares each file with the latest copy in the skill's GitHub repo, and says what is new or changed.
- Ask with the question tool before running `--apply`. That updates only a brain's scripts and keeps the old ones in `_tools/_previous/`.
- A changed contract or template is listed for the owner to decide, never copied over: a brain is restructured only on their word.
- The skill itself is updated where it was installed.

**Refresh.** Use it when the site has changed: `setup/CONTEXT.md`, "Update from the website". Nothing in `brand/` changes until the owner approves.

## Walk test

Before handing a brain over, walk it cold, as an agent with no memory:

- From `AGENTS.md` alone, can you name the files for "edit a reel", "add a video I like" and "what are we working on"?
- Do `python3 -I _tools/claims.py check` and `python3 -I _tools/links.py` pass (in the umbrella too)?
- Can you state each stage's status from its `check.md`, each brand file's from where it sits, and each project's from the board?
- Does any line in `brand/` state a fact with no citation? Cite it, or move it to 03's inconsistencies as a gap.
- Does one task's reading list stay under about 8,000 tokens?
- Is any company named outside its own brain? Only the taste book is shared.

## Guardrails

- Quotes stay word for word. If a quote doesn't match its page, fix the quote and never the page.
- `sources/` is never edited, and the owner's own files are never moved or deleted. A file added to the taste book is copied; only the taste book's own inbox is emptied.
- Taste items are downloaded for studying only. They stay in the taste book and are never published or reused in an edit.
- Don't over-structure. Add no folder for a stage or a shelf nobody uses yet.
