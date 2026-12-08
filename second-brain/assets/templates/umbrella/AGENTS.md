# {Owner} brains

One brain per brand, plus the taste book they share. Each brand's folder is a complete brain with its own `AGENTS.md`; this file only says where to go. The umbrella in one screen is [CONTEXT.md](CONTEXT.md).

## Where things live

| Folder | Holds |
|---|---|
| `<Brand>/` | one complete brain per brand, listed in [_index.md](_index.md) |
| `taste/` | videos and ads the owner likes, tagged by brand or "any": [how it works](taste/CONTEXT.md) |
| `_tools/` | the scripts that work across brands: `index.py`, `todo.py`, `taste.py`, `links.py`, `viz.py` |

## Route by task

| Task | Go to |
|---|---|
| anything about one brand | `<Brand>/AGENTS.md`, then follow its routing |
| add a video or ad the owner likes | [taste/CONTEXT.md](taste/CONTEXT.md), then `python3 -I _tools/taste.py add` |
| what is outstanding, what is left to do | run `python3 -I _tools/todo.py`, then read `_todo.md` (every brand) |
| what are we working on, across brands | `_index.md`, then each brand's `work/_index.md` and `memory/now.md` |
| add a brand | copy the blank brain into `<Brand>/` here (without its `taste/`), run its questionnaire and `setup/`, then regenerate `_index.md` |

## Rules

- **Only the taste book is shared.** Facts, projects and memory stay inside the brand's folder, so a brand can be moved or handed over whole.
- **Regenerate `_index.md`** with `python3 -I _tools/index.py . --brands` after adding a brand or after any project changes status.
- **`_todo.md`** is regenerated each time someone asks what is outstanding.
