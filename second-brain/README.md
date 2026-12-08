# second-brain

An agent skill that builds and runs a brand's second brain as one ICM folder:
- it reads the whole website and the owner's brand guidelines
- it records the company's name, offer, positioning and voice, and finds every inconsistency
- it keeps the brandbook, a taste book of videos the owner likes, editing styles, the project board and memory

A video desk, or any agent, works from the brain and writes its work back. The skill is generic: it names no company, and every brand it holds is the owner's.

It follows the layout of [icm-architect](https://github.com/RinDig/icm-architect) by Jake Van Clief (MIT, commit `8bc2f56`), which implements Interpretable Context Methodology ([arXiv:2603.16021](https://arxiv.org/abs/2603.16021), Van Clief & McDermott). The license and its copyright notice are kept in `LICENSE`.

## What changed from icm-architect, and why

| icm-architect | second-brain | Why |
|---|---|---|
| Build mode: interview, pick one of five forms, scaffold | One fixed brain in `assets/templates/brain/`, copied whole | Every brand's brain has the same shape, so nothing needs designing, and one video desk can read them all |
| Contracts written per workspace | Every contract pre-written inside the brain (`setup/*/CONTEXT.md`, `brand/`, `work/`, `memory/`, `sources/`, the taste book) | The rules travel with the folder |
| `_shared/` for the factory, `stages/` for the pipeline | `brand/` and `setup/`, said in each brain's `CONTEXT.md` | Names people and tools already use |
| Knowledge bundle from transcripts, cited by timestamp | Claims from every web page, cited by page slug; `claims.py` in place of `quotes.py`, with the same negation rule | The source is the brand's own site |
| One reading of the sources | Whole site in batches, a script that groups claims and flags numbers, prices, names and errors on the site | Hundreds of pages never meet in one context |
| The person checks each output | Drafts wait in each stage's `output/`; `approve.py` moves them into `brand/` on the owner's word and refuses while a finding is unsettled | `brand/` only ever holds approved files |
| One workspace at a time | One brain, or an umbrella of brains with a shared taste book and a generated overview | Several brands, one taste, one place to see what is in progress |
| No to-do view, no project tracking, no memory | `todo.py`, `work/` with a status lifecycle and a board, `memory/` (now, learned, a monthly log) | "What do I have left?" has one answer, rebuilt each time |
| No media | `taste.py`: videos and ads the owner likes, downloaded or copied, measured, with frame sheets; editing styles cite them | Styles come from what the owner actually likes |
| Restructure mode, context and system maps | Removed | Not used by a brand brain |

Kept from icm-architect:
- `AGENTS.md` as a small catalog, with a root `CONTEXT.md`
- a contract per folder, and checks that stop a run
- status on disk and generated indexes
- one home per fact
- quotes checked word for word, and the keep-out list
- `links.py` and `viz.py` unchanged, and `index.py` extended

## Install

Keep the folder named `second-brain`: a skill's name must match its folder.

| Agent | Put the `second-brain/` folder in |
|---|---|
| Claude Code | `~/.claude/skills/` or `.claude/skills/` in a project |
| Claude apps | zip the folder (the folder itself is the zip root) and upload it under Customize → Skills |
| Codex | `~/.agents/skills/` or `.agents/skills/` in a repo |
| Gemini CLI | `~/.gemini/skills/` or `~/.agents/skills/` |
| Cursor, GitHub Copilot and other Agent Skills clients | that client's skills folder |
| Any other agent or model | give it the folder and say "use this skill", or paste `SKILL.md` and then each file it points to |

Then ask your agent to "set up a second brain for <website>".

## What's inside

- `VERSION`: this copy's version.
- `SKILL.md`: the method and the modes. Load it first; it routes to the rest.
- `references/`: `core.md` (icm-architect's detail, unchanged), `brain.md` (the form, bringing in what exists, failure modes), `video-desk.md` (the contract with a video desk).
- `assets/templates/`: `brain/`, the blank brain (a new brain is a copy), and `umbrella/`, the top folder for several brands with the shared taste book.
- `scripts/`: standard-library Python 3, copied into a brain's `_tools/`. They also need `curl`, `ffmpeg` and `yt-dlp`, and Chrome for the PDF report.
  - `site.py`: crawl, import, batches, tokens
  - `claims.py`: check, group, and the error scan
  - `approve.py`
  - `taste.py`
  - `todo.py`
  - `report.py`
  - `index.py` (with `--board` and `--brands`)
  - `update.py`: compares the skill, or a brain's scripts, with the latest copy in the repo
  - `links.py`, `viz.py`

MIT licensed.
