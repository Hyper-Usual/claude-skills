# Schema - the rules of this brain

How facts are cited, how the site is broken into claims, what counts as an inconsistency, and how brand files, taste items and projects move. When practice and this file disagree, reconcile them the same day.

## Citations

- From the site: `"exact words" (page-slug)`. The slug is a file name in `sources/site/pages/` without `.md`. Navigation and footer lines are in `_boilerplate`.
- From the owner: the fact, then `(owner, yyyy-mm-dd)`.
- From the owner's guideline files: the value, then `(guidelines/<file>)`, a file in `sources/guidelines/`. These are the owner's word: no quote check.
- From the site's stylesheets: the value, then `(tokens)` (`sources/site/tokens.json`).
- From the taste book: `(taste <id>)`, an item's id.
- Cut a quote with `...`, and never change a word inside the marks. `_tools/claims.py check` fails a quote that isn't on its page, or a cut that drops a negation.

## Claim lines (setup/02_extract)

`- topic: "exact words" (page-slug)`, one statement per line. The topics are this closed set:

| Topic | Holds | Goes to |
|---|---|---|
| name | brand and product names as written, legal entity | company, voice |
| does | what it does, in their words | company |
| feature | capabilities, what is included | company |
| price | prices, plans, currency, terms | company |
| offer | guarantees, trials, turnaround, deliverables | company |
| people | founders, team, roles | company |
| place | locations, markets, languages | company |
| contact | email, phone, booking links, socials | company |
| date | years, "since", "new", launch dates (these go stale) | company |
| tagline | headline promises, slogans | positioning |
| category | what kind of thing they say it is | positioning |
| audience | who it is for | positioning |
| problem | the pain it solves | positioning |
| value | benefits, outcomes, value props | positioning |
| versus | competitors, alternatives, "unlike X" | positioning |
| proof | numbers, clients, results, awards | positioning |
| quote | testimonials, with who said them | positioning |
| tone | lines that show how they talk | voice |
| cta | calls to action, verbatim | voice |

## Inconsistencies, uncertainties and errors (setup/03_reconcile)

| Kind | Means | Example |
|---|---|---|
| contradiction | both can't be true | €499 on the home page, €599 on pricing |
| drift | the same thing said differently enough to confuse | one product named three ways |
| stale | dated, or no longer true on its face | "launching in 2024" |
| gap | something a buyer needs that the site never says | no price anywhere |
| visual | colours, fonts or logos used inconsistently | two near-identical greens |
| uncertain | vague, hedged or unclear, so a viewer can't tell what is meant or promised | "fast turnaround" with no time; audience never named |
| error | a mistake on the website itself, to fix there | test or error text left in a form, a typo, words run together in the page code, a broken link, an old copyright year |

Severity:
- **High:** a viewer acts on it (price, offer, numbers, contact).
- **Medium:** it changes the message (name, audience, positioning, tagline).
- **Low:** tone and wording.

Each item lists every version with its quote and page. The agent may propose which is true, marked as a proposal. The owner decides.

An `error` item also says where to fix it (page and the exact text) and proposes the fix. The owner's answer is `fix`, `leave` or their own words. Every `fix` becomes a line in the website-fixes project (`work/yyyy-mm-website-fixes/`), so it shows on the board and in `_todo.md` until it is done. A later read of the site that no longer finds the error ticks it off.

## Brand files (brand/)

`status: stub` in `brand/` until approved · `draft` while it waits in a stage's `output/` · `approved` once `_tools/approve.py` has moved it into `brand/`. A video desk reads approved files only.

## Taste items (the taste book)

`status: queued` (added, not studied yet) · `ready` (studied) · `failed` (with the reason). `brands:` lists the brands an item is for, or `any`. `likes:` takes only these words: look, captions, effects, graphics, hook, pacing, sound, copy, layout, angle, product, cta. Ids are 8 characters, made from the source, so the same link is never added twice.

## Settings (_meta/settings.json)

The questionnaire's answers that are not brand facts: `brand`, `website`, `owner`, `footage_from`, `deliver_to`, `watch` (whether a video desk watches `footage_from` for new files).

## Projects (work/)

Status: `idea → planned → editing → review → ready → posted`, or `parked` or `dropped`. A status changes only on the owner's word or a passed check, and each change gets a History line in the project and a log line.

## Naming

- Slugs are kebab-case.
- Projects are `work/yyyy-mm-<slug>/` so they sort by start date.
- Logs are `memory/log/yyyy-mm.md`.
- `report/`, `_todo.md`, `_index.md`, the taste book's `_index.md` and `index.json`, `setup/05_styles/output/taste-*.md`, `_manifest.md`, `batches.md`, `_by-topic.md`, `_flags.md` and `setup/02_extract/output/topics/` are generated: rerun their script, never edit them.
