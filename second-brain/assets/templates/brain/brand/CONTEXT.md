# brand - the factory every task reads

Approved files only. Every line cites where it came from:
- a page of the site: `"exact words" (page-slug)`
- the owner: `(owner, yyyy-mm-dd)`
- the owner's guideline files: `(guidelines/<file>)`
- the site's stylesheets: `(tokens)`
- a taste item: `(taste <id>)`

| File | Holds | Filled by |
|---|---|---|
| [company.md](company.md) | name, what it does, products, offer, people, places | 03_reconcile |
| [positioning.md](positioning.md) | one line, category, audience, problem, value props, alternatives, proof | 03_reconcile |
| [voice.md](voice.md) | tone, phrases, calls to action, names and spellings, never say | 03_reconcile |
| [decisions.md](decisions.md) | every finding and which version is true | the owner, during 03 and 04 |
| [brandbook.md](brandbook.md), `brand.json` | colours, fonts, image style, logo; `brand.json` is the same, as data for a video desk | 04_brandbook |
| `assets/` | the approved logo and font files | 04_brandbook |
| [formats.md](formats.md), `style-<format>.md` | the formats made, and how each is cut | 05_styles |

## How a file gets here

1. Its stage drafts it in `setup/<stage>/output/`.
2. The owner reads it, edits it if they like, and says yes.
3. `python3 -I _tools/approve.py <stage> [file ...]` copies it here with `status: approved` and the date, writes the stage's `check.md`, and adds a log line.

Until then the files here are stubs: their sections, and no facts.

## Changing an approved file

- **On the owner's word:** edit it here, record why in `decisions.md`, and add a log line.
- **A change the website shows:** it goes through 03_reconcile again (`setup/CONTEXT.md`, "Update from the website").
- **A rule from feedback that is about the brand itself** (a colour, a claim, a name): it moves here from `memory/learned.md` through `decisions.md`.
