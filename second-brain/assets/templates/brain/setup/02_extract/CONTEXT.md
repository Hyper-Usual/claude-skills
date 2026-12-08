# 02_extract - turn every page into claim lines

One job: record every statement the site makes about the company, word for word, with the page it is on.

## Inputs
- Working (this run): the pages of one batch, as `python3 -I _tools/site.py batches` assigns them, from `../../sources/site/pages/`
- Reference (every run): `../../_meta/schema.md` (claim topics and citations)

Do NOT load: other batches' pages, `brand/`, earlier batch files.

## Process
1. Run `python3 -I _tools/site.py batches`. It writes `batches.md` here, splitting the pages into batches of about 4,000 words each and marking which batches are done. A batch is done when `output/batch-NN.md` exists.
2. Take the next batch that isn't done. Read its pages and copy `../../_templates/batch.md` to `output/batch-NN.md`, with the batch's slugs in `pages:`.
3. Write one line per statement in the form `- topic: "exact words" (page-slug)`, using only the schema's topics. If the same statement appears on several pages, write it once per page, because repeats are evidence. Leave out lines that say nothing about the company, such as cookie notices and generic buttons.
4. Repeat until every batch is done. On a refresh, run `site.py batches --changed` and do only the batches it lists.
5. Run `python3 -I _tools/claims.py check`. If it fails, fix the claim line and never the page.

## Outputs
- `output/batch-NN.md`, one per batch

## Check
`claims.py check` writes `check.md`: `pass` with the number of claims, or `fail` with every quote it could not find on its page.
