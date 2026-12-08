# 04_brandbook - colours, fonts, image style, logo

One job: record how the brand looks, from what the site actually uses and the owner's own guideline files.

## Inputs
- Working (this run): `../../sources/site/tokens.json` (write it with `python3 -I _tools/site.py tokens`), and the images and logos it lists
- Working (this run): the owner's guideline files in `../../sources/guidelines/`, if any (brand book, logo pack, colour sheet, fonts)
- Reference (every run): `../../brand/brandbook.md` (its sections), `../../brand/positioning.md` (what the brand is)

Do NOT load: `sources/site/pages/`, the claim batches.

## Process
1. Run `python3 -I _tools/site.py tokens`. It reads every stylesheet the pages use and counts each colour and font. It also saves:
   - the CSS custom properties
   - the site's own font files (into `sources/fonts/`)
   - up to 12 images (into `sources/site/images/`)
   - the logo candidates (into `sources/logos/`)
2. Look at the images, the logos and every guideline file (each page of a PDF).
3. Copy `../../brand/brandbook.md` to `output/brandbook.md` and fill it:
   - 6 to 10 colours, each with a role in video
   - 2 to 4 fonts, each with a role, weight and file
   - the image style
   - the logo files

   Use only colours and fonts that appear in `tokens.json` or in the guideline files. Cite each one `(tokens)` or `(guidelines/<file>)`.
4. Write `output/brand.json` from the same values, in the shape the brandbook's last section gives.
5. Copy the chosen logo and font files into `output/assets/logos/` and `output/assets/fonts/`, and point `brand.json` at `brand/assets/...`, where they will live once approved.
6. Add each visual inconsistency to `../03_reconcile/output/inconsistencies.md` as kind `visual`: near-duplicate colours, a font used on one page only, competing logos, a guideline file that disagrees with the site.

## Outputs
- `output/brandbook.md`, `output/brand.json` (drafts), `output/assets/`

## Check
The owner approves or edits the brandbook (ask with the question tool: "Approve (Recommended)", "I want changes") and settles the visual items, one question each, which go into `brand/decisions.md`. Then run `python3 -I _tools/approve.py 04_brandbook`. It moves the brandbook, `brand.json` and the assets into `brand/` as approved and writes `check.md`.
