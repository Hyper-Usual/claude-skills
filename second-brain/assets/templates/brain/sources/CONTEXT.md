# sources - raw, never edited

What the brain was built from. Tasks never read this folder: `brand/` holds what was approved from it. Scripts write here, and a person only adds files.

| Folder | Holds | Written by | Cited as |
|---|---|---|---|
| `site/pages/` | each page's own words; `_boilerplate.md` holds the navigation and footer | `site.py crawl` or `site.py import` | `"exact words" (page-slug)` |
| `site/` | `_manifest.md`, `_changes.md`, `tokens.json`, `css/`, `images/` | `site.py` | |
| `guidelines/` | the owner's brand book, logo pack, colour sheet, font files | the owner (questionnaire, question 3) | `(guidelines/<file>)` |
| `fonts/`, `logos/` | the site's own font files and logo candidates | `site.py tokens` | `(tokens)` |

## Rules

- **Fix a quote, never a page.** A page that is wrong on the website stays wrong here until the site is read again.
- **Guideline files are the owner's word.** They need no quote check. Where they disagree with the site, 03 or 04 lists both versions as an item, and the owner decides.
- **Font files are kept for reference.** Whether they can be used in a render is the brand's call.
