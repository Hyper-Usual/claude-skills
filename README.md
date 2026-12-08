# Claude Skills

Agent skills from Hyper Usual. Each folder here is one skill: a `SKILL.md` with the instructions, plus the references, templates and scripts it uses.

| Skill | What it does |
|---|---|
| [second-brain](second-brain/) | Builds and runs a brand's second brain as one folder. It reads the brand's website and guideline files, finds every inconsistency, and keeps the brandbook, a taste book of videos you like, editing styles, projects and memory for a video desk to work from. |
| [video-desk](video-desk/) | A Claude plugin that turns Claude into a video editor on your Mac: drop footage in To Edit/<Company>/Reels, Podcasts or Long Form and get finished on-brand reels, podcast episodes and clips, and 16:9 long form. Setup explains it, checks for second-brain and links the brand book, asks what you make and creates the folders. Install the whole folder as a plugin, not one skill at a time. |

## Install a skill

Keep the folder's name: a skill's name must match its folder.

| Agent | Put the skill's folder in |
|---|---|
| Claude Code | `~/.claude/skills/`, or `.claude/skills/` in a project |
| Claude apps | zip the folder (the folder itself is the zip root) and upload it under Customize → Skills |
| Codex | `~/.agents/skills/`, or `.agents/skills/` in a repo |
| Gemini CLI | `~/.gemini/skills/` or `~/.agents/skills/` |
| Other agents | give it the folder and say "use this skill", or paste `SKILL.md` and then each file it points to |

To copy one skill out of the repo:

```
git clone https://github.com/Hyper-Usual/claude-skills.git
cp -R claude-skills/second-brain ~/.claude/skills/
```

## Check for updates

Each package can check itself against this repo:
- second-brain: `python3 -I second-brain/scripts/update.py`, or `python3 -I _tools/update.py` inside a brain
  (`--apply` updates a brain's scripts)
- video-desk: `python3 -I video-desk/skills/video-desk-setup/scripts/update.py` (also checks the installed engine)

Or ask Claude to "check for updates". A private repo needs `gh auth login`.

## Rules for this repo

- One skill per folder, at the top level, named like the skill (lowercase, hyphens).
- Skills here are generic: no client or company names, no personal paths, and no brand data. A brain or a project made with a skill never goes in this repo.
- Each skill keeps its own `LICENSE`, and its `README.md` says where it came from.
