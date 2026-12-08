# The brain - its form, how it maps to icm-architect, and how it decays

Read this when you set up a brain, bring in material that already exists, or argue a structural call. The invariants are in `SKILL.md` and `core.md`; this file does not repeat them.

Contents: How it maps · Defining moves · Bringing in what exists · Failure modes

## How it maps

A brain is built from icm-architect's three primitives (a sequence, a shelf, a catalog), nested.

| Part of a brain | icm-architect form | Notes |
|---|---|---|
| `AGENTS.md`, root `CONTEXT.md` | catalog: L0 and L1 | route by task; the brain in one screen |
| `setup/questionnaire.md` | setup questionnaire | answers go to `_meta/settings.json`, `_meta/keep-out.txt`, `sources/guidelines/` and the taste book |
| `setup/01_crawl` to `03_reconcile` | Knowledge bundle from sources, as a Pipeline | the sources are web pages, so citations are `(page-slug)` and `claims.py` stands in for `quotes.py` |
| `setup/04_brandbook`, `05_styles` | Pipeline stages | each ends at the owner's yes, recorded by `approve.py` |
| `brand/` | the factory (icm-architect's `_shared/`) | approved only; L3 for every task |
| `work/` | Record library | one record per project; `status:` in its `CONTEXT.md`; a generated board |
| `memory/` | the log every bundle keeps, plus a focus note and learned rules | `learned.md` is factory; the log is append-only |
| the taste book | a shelf of same-shaped items | in an umbrella, the shared factory at the root |
| `sources/` | raw sources, never edited | not read by tasks |
| an umbrella | Umbrella | one catalog over several brains; the taste book is their shared shelf |

The names (`brand/`, `setup/`, `work/`) are kept from earlier versions of this skill. That is a deliberate break from icm-architect's `_shared/` and `stages/`, and each brain's `CONTEXT.md` says so.

## Defining moves

- **Drafts and approved files never share a folder.** A stage drafts in its `output/`, and `approve.py` moves the draft into `brand/` on the owner's word. A draft waiting in `output/` therefore always means "not approved yet", and `todo.py` lists it.
- **The owner is the check that matters.** Scripts check quotes, links and page counts. The owner settles findings and approves the brand files and each style. `approve.py` refuses while a finding has no answer in `decisions.md`.
- **Taste is the owner's, facts are the brand's.**
  - The taste book is shared, because one person's taste spans brands.
  - Facts, projects and memory never leave the brand's folder, so a brand can be moved or handed over whole.
  - A style in `brand/` cites taste items by id, and the brand's rules win over a reference.
- **Status is on disk:**
  - `check.md` per stage
  - where a brand file sits
  - `status:` per project and per taste item
  - generated `_todo.md`, `_index.md` and the taste book's `index.json`
- **Anyone can work through the same files.** A video desk, a chat or a person working by hand all write to the same projects, logs and taste book. Nobody keeps a copy.

## Bringing in what exists

Material the owner already has comes in through the same doors as new material, so nothing reaches `brand/` without the owner's yes, and nothing is stored twice.

| What exists | Where it goes |
|---|---|
| A brand book, logo pack, colour sheet, font files | copied into `sources/guidelines/`; 04_brandbook reads them beside the site and cites them `(guidelines/<file>)` |
| Brand data already approved somewhere else, such as a video desk's own brand file or style rules | written into the stage's `output/` as a draft, each value cited `(owner, yyyy-mm-dd)` or `(guidelines/<file>)`; the owner confirms; `approve.py` moves it in |
| Rules from past feedback ("never use the graphic", "captions under four words") | `memory/learned.md`, each with where it came from; a rule about the brand itself goes to `brand/` through `decisions.md` |
| Videos and ads the owner already collected | `taste.py add`, one by one, tagged with their brands and what the owner likes; an existing collection's notes become each item's note |
| Assets a video desk needs to render (frame backgrounds, thumbnail templates, logo variants) | with the brandbook in 04's `output/assets/`, then `brand/assets/` once approved |

Copy, check, then point the old consumer at the new home: the original stays where it was until whatever reads it reads the brain instead.

## Failure modes

- A fact written straight into `brand/` without a draft and an approval.
- A quote tidied until it no longer matches its page.
- Smoothing a disagreement on the site into one confident line instead of listing both versions.
- A second copy of the taste book, or of the brand files, kept by a tool "for speed".
- Reference videos stored in a brand's `sources/` instead of the taste book.
- Status kept in someone's head or in a chat instead of in the files.
- A hand-edited `_index.md`, `_todo.md` or `index.json`.
- A company's name in a template, a script or a skill.
