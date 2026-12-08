# Setup - fill brand/ from the website, the owner's files and the taste book

First the owner answers the [questionnaire](questionnaire.md), once. Then the stages run in order.

| Stage | Job | Check |
|---|---|---|
| [01_crawl](01_crawl/CONTEXT.md) | read every page of the site | script: pages saved, the home page has text |
| [02_extract](02_extract/CONTEXT.md) | turn every page into cited claim lines | script: every quote is on its page |
| [03_reconcile](03_reconcile/CONTEXT.md) | find the inconsistencies, uncertainties and errors; draft company, positioning, voice | the owner settles each item, then `approve.py` |
| [04_brandbook](04_brandbook/CONTEXT.md) | colours, fonts, image style, logo, from the site and the guideline files | the owner approves, then `approve.py` |
| [05_styles](05_styles/CONTEXT.md) | formats, and an editing style for each from the taste book | the owner approves each style, then `approve.py` |

A stage starts only when the stage before it has a `check.md` whose first line is `pass`. Re-running a stage replaces its `output/` and its check.

**Drafts.** A stage writes its drafts in its own `output/`. `brand/` keeps its stubs until the owner says yes. Then `python3 -I _tools/approve.py <stage>`:
- moves the drafts into `brand/` as approved
- writes `check.md`
- adds a log line

**Findings report.** As soon as 03 has drafted its findings, and before the owner settles them, run `python3 -I _tools/report.py`. It writes `report/findings-<date>.md`, `.html` and `.pdf`, a dated snapshot of everything found, for the owner to read and share. Run it again when setup is complete. The report is generated: never edit it, run it again.

## Update from the website

Run this when the site has changed, or to check it again.
1. Read the site again with `site.py crawl <url>`, or with the browser and `site.py import`. Each read writes `sources/site/_changes.md` with what changed and adds a log line.
2. Run `site.py batches --changed`, then extract only those batches (02).
3. Run `claims.py group` and reconcile (03).
   - Copy the approved `brand/` files into 03's `output/`, and compare the new claims with them.
   - Every difference becomes an item, kind `drift`, with the old and the new wording.
   - Add any new uncertainty or error too.
4. Tick off website fixes the new read no longer finds, with a History line in the fixes project.
5. When the owner has settled the new items, run `approve.py 03_reconcile`. Record each change in `brand/decisions.md`. If a change affects work in progress, add it to `memory/now.md` under Questions for the owner.
6. Run `python3 -I _tools/report.py` for a new dated findings report.
