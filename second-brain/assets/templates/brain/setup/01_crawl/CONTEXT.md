# 01_crawl - read every page of the site

One job: save every page of the website as text, so no later stage touches the web.

## Inputs
- Working (this run): the website address the owner gave
- Reference: none

## Process
1. From the brain's root, run `python3 -I _tools/site.py crawl <url>`. It reads the sitemap and follows every internal link on the same site, up to 500 pages (`--max N` changes the limit). It skips translated copies of pages and anything robots.txt disallows.
2. It writes one file per page to `sources/site/pages/<slug>.md`, holding that page's own words. Lines that repeat on most pages (navigation, footer) go once into `sources/site/pages/_boilerplate.md`.
3. It writes `sources/site/_manifest.md`, listing each page with its slug, title, address and size, and writes `check.md` here.
4. Every read also writes `sources/site/_changes.md` (new, changed and removed pages since the last read, with the lines that changed) and adds a line to the memory log.

If the crawl can't reach the web from here, read the pages another way (the built-in browser, or the owner pasting them) into one file, one block per page: `@@url`, `@@status`, `@@title` and `@@description` lines, then the page's text. Then run `python3 -I _tools/site.py import <file>`. It writes exactly what the crawl writes.

## Outputs
- `sources/site/pages/*.md`, `sources/site/_manifest.md`, `sources/site/_manifest.json`, `sources/site/_changes.md`, a log line

## Check
The script writes `check.md`: `pass` with the page count, or `fail` when the home page has almost no text. That usually means the site draws itself in the browser. Tell the owner; they can save the missing pages' text into `sources/site/pages/` by hand and run the crawl again with `--keep`.
