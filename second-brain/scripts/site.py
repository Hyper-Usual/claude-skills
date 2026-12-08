#!/usr/bin/env python3
"""Read a brand's whole website into the brain, plan the extraction batches, and pull the look.

Run from the brain's root (or anywhere: paths are relative to the folder that holds _tools/):
    python3 -I _tools/site.py crawl URL [--max N] [--keep]
    python3 -I _tools/site.py import PAGES.txt
    python3 -I _tools/site.py batches [--changed] [--words N]
    python3 -I _tools/site.py tokens

crawl    reads the sitemap and follows every internal link (same site, robots.txt respected,
         translated copies skipped), up to --max pages (500). Writes sources/site/pages/<slug>.md
         (each page's own words; lines repeated on most pages go once to _boilerplate.md),
         sources/site/_manifest.json and _manifest.md, and setup/01_crawl/check.md.
         Every read also writes sources/site/_changed.json and _changes.md (new, changed and removed
         pages since the last read, with the lines that changed) and adds a line to the memory log.
         --keep keeps page files the crawl did not produce (pages saved by hand).
import   saves pages read another way (the built-in browser, or by hand) exactly as crawl would.
         The file holds one block per page: @@url, @@status, @@title, @@description lines, then the
         page's text lines. Same outputs as crawl, including what changed.
batches  splits the pages into batches of about --words words (4000) for setup/02_extract and
         writes setup/02_extract/batches.md. --changed adds batches for new and changed pages only.
tokens   reads every stylesheet the pages use: colours and fonts with counts, CSS custom
         properties, the site's font files (sources/fonts/), up to 12 images
         (sources/site/images/) and logo candidates (sources/logos/). Writes sources/site/tokens.json.
Standard library plus curl; sips (macOS) or ffmpeg to shrink images.
"""
import sys, os, re, json, subprocess, shutil, hashlib, colorsys, datetime
from collections import Counter, defaultdict
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse, urldefrag, parse_qs, unquote
from concurrent.futures import ThreadPoolExecutor

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'sources', 'site')
PAGES = os.path.join(SITE, 'pages')
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/17.4 Safari/605.1.15')
TODAY = datetime.date.today().isoformat()


def J(*p):
    return os.path.join(ROOT, *p)


def say(*a):
    print(*a, flush=True)


def rel(p):
    return os.path.relpath(p, ROOT).replace(os.sep, '/')


def read(p):
    with open(p, encoding='utf-8', errors='replace') as f:
        return f.read()


def write(p, text):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


def curl(url, out=None, timeout=20):
    """Fetch url to out (or return its text). Returns (status, content type, final url, text or None)."""
    target = out or J('sources', 'site', '.tmp-' + hashlib.sha1(url.encode()).hexdigest()[:10])
    os.makedirs(os.path.dirname(target), exist_ok=True)
    r = subprocess.run(['curl', '-sL', '--compressed', '-m', str(timeout), '-A', UA, '-H', 'Accept-Language: en',
                        '-o', target, '-w', '%{http_code}\t%{content_type}\t%{url_effective}', url],
                       capture_output=True, text=True)
    parts = (r.stdout or '').split('\t')
    code = int(parts[0]) if parts and parts[0].isdigit() else 0
    ctype = parts[1] if len(parts) > 1 else ''
    final = parts[2] if len(parts) > 2 and parts[2] else url
    text = None
    if out is None:
        if os.path.exists(target):
            text = read(target)
            os.remove(target)
    return code, ctype, final, text


def host(u):
    return urlparse(u).netloc.lower().removeprefix('www.')


def norm(u):
    p = urlparse(urldefrag(u)[0])
    path = p.path or '/'
    if len(path) > 1:
        path = path.rstrip('/')
    return f'{p.scheme}://{p.netloc.lower()}{path}'


def slug_of(u):
    s = re.sub(r'[^a-zA-Z0-9]+', '-', unquote(urlparse(u).path).strip('/')).strip('-').lower()[:70]
    return s or 'home'


# ---------- reading a page ----------

BLOCK = {'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'header', 'footer',
         'nav', 'br', 'tr', 'td', 'th', 'blockquote', 'button', 'summary', 'dt', 'dd', 'figcaption',
         'label', 'main', 'aside', 'form', 'ul', 'ol', 'table', 'details', 'hr'}
HIDE = {'script', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'video', 'audio', 'select'}
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
IMG_OK = re.compile(r'\.(jpe?g|png|webp|avif)(\?|$)', re.I)


class Page(HTMLParser):
    def __init__(self, url):
        super().__init__(convert_charrefs=True)
        self.url = url
        self.lines, self.cur = [], []
        self.hide, self.hn = 0, None
        self.in_title = self.in_style = False
        self.title, self.lang = '', ''
        self.meta, self.links, self.css, self.styles = {}, [], [], []
        self.imgs, self.logos, self.icons, self.alts = [], [], [], []
        self.stack = []
        self.jsonld, self.in_ld = [], False

    def flush(self):
        t = ' '.join(''.join(self.cur).split())
        self.cur = []
        if t:
            if self.hn:
                t = '#' * min(int(self.hn[1]) + 1, 4) + ' ' + t
            if not self.lines or self.lines[-1] != t:
                self.lines.append(t)

    def handle_starttag(self, tag, attrs):
        a = {k: (v or '') for k, v in attrs}
        if tag == 'script' and a.get('type', '').lower() == 'application/ld+json':
            self.in_ld = True
        if tag in HIDE:
            self.hide += 1
            return
        if tag == 'style':
            self.in_style = True
            return
        if a.get('style'):
            self.styles.append('x{' + a['style'] + '}')
        hint = ' '.join([a.get('class', ''), a.get('id', ''), a.get('aria-label', ''), a.get('alt', '')]).lower()
        is_logo = bool(self.stack and self.stack[-1][1]) or 'logo' in hint
        if tag not in VOID:
            self.stack.append((tag, is_logo))
        if tag == 'html':
            self.lang = a.get('lang', '').lower()
        elif tag == 'title':
            self.in_title = True
        elif tag == 'meta':
            k = (a.get('name') or a.get('property') or '').lower()
            if k in ('description', 'og:description', 'og:title', 'og:site_name', 'theme-color', 'og:image', 'twitter:image'):
                self.meta.setdefault(k, ' '.join(a.get('content', '').split()))
        elif tag == 'link':
            r, h = a.get('rel', '').lower(), a.get('href', '')
            if h:
                u = urljoin(self.url, h)
                if 'stylesheet' in r or a.get('as') == 'style':
                    self.css.append(u)
                if 'icon' in r:
                    self.icons.append(u)
                if 'alternate' in r and a.get('hreflang'):
                    self.alts.append((a['hreflang'].lower(), u))
        elif tag == 'a':
            self.cur.append(' ')
            if a.get('href'):
                self.links.append(urljoin(self.url, a['href']))
        elif tag in ('img', 'source'):
            src = a.get('src') or a.get('data-src') or ''
            if not src and (a.get('srcset') or a.get('data-srcset')):
                src = (a.get('srcset') or a.get('data-srcset')).split(',')[-1].strip().split(' ')[0]
            if src and not src.startswith('data:'):
                u = urljoin(self.url, src)
                rec = {'src': u, 'alt': ' '.join(a.get('alt', '').split())[:160]}
                if is_logo or 'logo' in src.lower():
                    self.logos.append(rec)
                elif tag == 'img' or IMG_OK.search(u):
                    self.imgs.append(rec)
        if tag in BLOCK:
            self.flush()
        if tag in ('h1', 'h2', 'h3'):
            self.hn = tag

    def handle_endtag(self, tag):
        if tag == 'script':
            self.in_ld = False
        if tag in HIDE:
            self.hide = max(0, self.hide - 1)
            return
        if tag == 'style':
            self.in_style = False
            return
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break
        if tag == 'title':
            self.in_title = False
        if tag == 'a':
            self.cur.append(' ')
        if tag in BLOCK:
            self.flush()
        if tag in ('h1', 'h2', 'h3'):
            self.flush()
            self.hn = None

    def handle_data(self, d):
        if self.in_ld:
            self.jsonld.append(' '.join(d.split()))
            return
        if self.in_style:
            self.styles.append(d)
        elif self.hide:
            return
        elif self.in_title:
            self.title += d
        else:
            self.cur.append(d)


def inline_svg_logo(raw):
    for m in re.finditer(r'<svg\b', raw, re.I):
        end = raw.find('</svg>', m.start())
        if end < 0:
            continue
        before = raw[max(0, m.start() - 250):m.start()].lower()
        tag = raw[m.start():raw.find('>', m.start()) + 1].lower()
        if 'logo' in tag or ('logo' in before and '<a' in before):
            svg = raw[m.start():end + 6]
            if 150 < len(svg) < 120000:
                return svg
    return None


def fetch(url):
    code, ctype, final, raw = curl(url)
    if not raw or code >= 400 or code == 0 or (ctype and 'html' not in ctype.lower()):
        return None
    p = Page(final)
    try:
        p.feed(raw)
        p.close()
    except Exception:
        pass
    p.flush()
    return {'url': final, 'status': code, 'path': urlparse(final).path or '/', 'title': ' '.join(p.title.split()),
            'lang': p.lang, 'meta': p.meta, 'lines': p.lines, 'links': p.links, 'css': p.css,
            'styles': p.styles, 'imgs': p.imgs, 'logos': p.logos, 'icons': p.icons, 'alts': p.alts, 'jsonld': p.jsonld,
            'svg_logo': inline_svg_logo(raw)}


# ---------- crawl ----------

LANGS = {'en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'ru', 'ja', 'zh', 'ko', 'sv', 'da', 'no', 'nb', 'fi',
         'tr', 'ar', 'he', 'cs', 'ro', 'hu', 'el', 'uk', 'id', 'th', 'vi', 'ca', 'sk', 'bg', 'hr', 'lt', 'lv', 'et'}
SKIP_EXT = re.compile(r'\.(pdf|jpe?g|png|gif|webp|avif|svg|zip|mp4|mov|webm|mp3|wav|xml|json|ico|css|js|txt|rss|atom|woff2?|ttf|eot|dmg|exe)$', re.I)
NOT_PAGES = ('/wp-json', '/wp-admin', '/cdn-cgi', '/feed', '/cart', '/checkout', '/login', '/signin', '/sign-in',
             '/signup', '/sign-up', '/register', '/account', '/my-account', '/xmlrpc')


def lang_prefix(path):
    m = re.match(r'^/([a-z]{2})(?:[-_][a-z]{2})?(?:/|$)', path.lower())
    return m.group(1) if m and m.group(1) in LANGS else ''


def robots(base):
    code, _, _, text = curl(urljoin(base, '/robots.txt'), timeout=10)
    disallow, maps, applies = [], [], False
    for line in (text or '').splitlines() if code < 400 else []:
        k, _, v = line.partition(':')
        k, v = k.strip().lower(), v.split('#')[0].strip()
        if k == 'user-agent':
            applies = v == '*'
        elif k == 'disallow' and applies and v:
            disallow.append(v)
        elif k == 'sitemap' and v:
            maps.append(v)
    return disallow, maps


def sitemap_urls(maps, h, limit):
    seen, out, queue = set(), [], list(maps)
    while queue and len(seen) < 25 and len(out) < limit * 2:
        m = queue.pop(0)
        if m in seen:
            continue
        seen.add(m)
        code, _, _, text = curl(m, timeout=15)
        if not text or code >= 400:
            continue
        locs = re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', text)
        if '<sitemapindex' in text:
            queue += [l for l in locs if host(l) == h]
        else:
            out += [l for l in locs if host(l) == h]
    return out


def crawl(start, maxn=500, changed=False, keep=False):
    if not re.match(r'^https?://', start):
        start = 'https://' + start
    say(f'Reading {start}')
    home = fetch(start)
    if not home:
        raise RuntimeError(f"Couldn't open {start}. Check the address.")
    h = host(home['url'])
    base = f"{urlparse(home['url']).scheme}://{urlparse(home['url']).netloc}"
    disallow, maps = robots(base)
    urls = sitemap_urls(maps or [urljoin(base, '/sitemap.xml')], h, maxn)
    say(f'Sitemap lists {len(urls)} pages')
    home_lang = lang_prefix(home['path'])
    translated = {norm(u) for l, u in home['alts'] if l != 'x-default' and not l.startswith(home['lang'][:2] or 'en')}
    skipped = Counter()

    def ok(u):
        p = urlparse(u)
        if p.scheme not in ('http', 'https') or host(u) != h:
            return False
        path = p.path or '/'
        if SKIP_EXT.search(path) or any(path.lower().startswith(x) for x in NOT_PAGES):
            return False
        if any(path.startswith(d) for d in disallow):
            skipped['robots.txt'] += 1
            return False
        if norm(u) in translated or (lang_prefix(path) and lang_prefix(path) != home_lang):
            skipped['translated'] += 1
            return False
        return True

    pages, seen = {norm(home['url']): home}, {norm(home['url']), norm(start)}
    queue = []
    for u in urls + home['links']:
        n = norm(u)
        if n not in seen and ok(u):
            seen.add(n)
            queue.append(n)
    with ThreadPoolExecutor(6) as ex:
        while queue and len(pages) < maxn:
            take, queue = queue[:min(12, maxn - len(pages))], queue[min(12, maxn - len(pages)):]
            for u, p in zip(take, ex.map(fetch, take)):
                if not p:
                    skipped['not a page or error'] += 1
                    continue
                key = norm(p['url'])
                if key in pages:
                    continue
                pages[key] = p
                translated |= {norm(x) for l, x in p['alts'] if l != 'x-default' and not l.startswith(home['lang'][:2] or 'en')}
                for x in p['links']:
                    n = norm(x)
                    if n not in seen and ok(x):
                        seen.add(n)
                        queue.append(n)
            say(f'Read {len(pages)} pages, {len(queue)} waiting')
    if queue:
        skipped['over the --max limit'] += len(queue)
    plist = list(pages.values())
    save(plist, home, start, h, dict(skipped), keep, 'site.py crawl')


def page_body(path):
    """A saved page's text without its frontmatter."""
    if not os.path.exists(path):
        return []
    t = read(path)
    if t.startswith('---'):
        end = t.find('\n---', 3)
        t = t[end + 4:] if end != -1 else t
    return [l for l in t.splitlines() if l.strip()]


def save(plist, home, start, h, skipped, keep, how):
    """Write pages, boilerplate, manifest and the 01 check; record what changed since the last read; log it."""
    import difflib
    seen_lines = Counter(l for p in plist for l in set(p['lines']))
    common = {l for l, c in seen_lines.items() if c >= 3 and c > len(plist) / 2}
    old = {}
    if os.path.exists(J('sources', 'site', '_manifest.json')):
        old = {r['slug']: r for r in json.load(open(J('sources', 'site', '_manifest.json'), encoding='utf-8'))['pages']}
    before = {f[:-3]: page_body(os.path.join(PAGES, f)) for f in (os.listdir(PAGES) if os.path.isdir(PAGES) else []) if f.endswith('.md')}
    made, slugs, manifest = set(), set(), []
    for p in plist:
        s = slug_of(p['url'])
        while s in slugs:
            s += '-2'
        slugs.add(s)
        body = [l for l in p['lines'] if l not in common]
        desc = p['meta'].get('description') or p['meta'].get('og:description') or ''
        text = '\n'.join(body)
        digest = hashlib.sha1((p['title'] + desc + text).encode()).hexdigest()[:12]
        front = (f"---\nurl: {p['url']}\ntitle: {json.dumps(p['title'], ensure_ascii=False)}\n"
                 f"description: {json.dumps(desc, ensure_ascii=False)}\nfetched: {TODAY}\nhash: {digest}\n"
                 f"status_code: {p.get('status', 200)}\nread_with: {how}\n---\n\n")
        write(os.path.join(PAGES, s + '.md'), front + f"# {p['title'] or s}\n\n{text}\n")
        made.add(s + '.md')
        manifest.append({'slug': s, 'url': p['url'], 'title': p['title'], 'words': len(text.split()),
                         'hash': digest, 'css': p.get('css', []), 'imgs': p.get('imgs', [])[:20], 'logos': p.get('logos', [])[:4],
                         'icons': p.get('icons', [])[:2], 'og_image': p['meta'].get('og:image') or p['meta'].get('twitter:image') or '',
                         'status_code': p.get('status', 200)})
    boiler = [l for l in home['lines'] if l in common] + sorted(common - set(home['lines']))
    extra = ''
    if home.get('jsonld'):
        extra += "\n\n## Structured data in every page's code\n\n" + '\n'.join(home['jsonld'])
    if home['meta'].get('og:site_name'):
        extra += f"\n\nSite name in the share tags: {home['meta']['og:site_name']}"
    write(os.path.join(PAGES, '_boilerplate.md'),
          f'---\nurl: {home["url"]}\ntitle: "Lines on most pages (navigation, footer), and what every page carries in its code"\n'
          f'fetched: {TODAY}\nread_with: {how}\n---\n\n# Boilerplate\n\n' + '\n'.join(boiler) + extra + '\n')
    made.add('_boilerplate.md')
    for f in os.listdir(PAGES):
        if f.endswith('.md') and f not in made:
            if keep:
                manifest.append({'slug': f[:-3], 'url': '', 'title': f[:-3], 'words': len(read(os.path.join(PAGES, f)).split()),
                                 'hash': 'manual', 'css': [], 'imgs': [], 'logos': [], 'icons': [], 'og_image': '', 'manual': True})
            else:
                os.remove(os.path.join(PAGES, f))
    styles = [x for p in plist for x in p.get('styles', [])]
    if styles:
        write(J('sources', 'site', 'css', 'inline.css'), '\n'.join(styles))
    if home.get('svg_logo'):
        write(J('sources', 'logos', 'logo-inline.svg'), home['svg_logo'])
    info = {'start': start, 'home': home['url'], 'host': h, 'read': TODAY, 'read_with': how,
            'theme_color': home['meta'].get('theme-color', ''), 'site_name': home['meta'].get('og:site_name', ''),
            'skipped': skipped, 'pages': manifest}
    write(J('sources', 'site', '_manifest.json'), json.dumps(info, indent=1, ensure_ascii=False))
    rows = '\n'.join(f"| [{r['slug']}](pages/{r['slug']}.md) | {r['title'].replace('|', '/')[:80]} | {r['words']} |" for r in manifest)
    skip_line = ', '.join(f'{v} {k}' for k, v in skipped.items()) or 'none'
    write(J('sources', 'site', '_manifest.md'),
          f"<!-- generated by _tools/site.py; do not edit -->\n# Manifest\n\n{len(manifest)} pages of {h}, read {TODAY} ({how}). "
          f"Skipped: {skip_line}. Navigation and footer lines: [_boilerplate](pages/_boilerplate.md).\n\n"
          f"| Slug | Title | Words |\n|---|---|---|\n{rows}\n")
    # what changed since the last read
    now = {r['slug']: r['hash'] for r in manifest}
    diff = {'read': TODAY, 'first_read': not old,
            'new': sorted(s for s in now if old and s not in old), 'removed': sorted(s for s in old if s not in now),
            'changed': sorted(s for s in now if s in old and old[s]['hash'] != now[s])}
    write(J('sources', 'site', '_changed.json'), json.dumps(diff, indent=1))
    lines = ['<!-- generated by _tools/site.py; do not edit -->', f'# What changed on the site, {TODAY}', '']
    if not old:
        lines.append('First read: nothing to compare with yet.')
    else:
        lines.append(f"New {len(diff['new'])}, changed {len(diff['changed'])}, removed {len(diff['removed'])}.")
        for s in diff['new']:
            lines += ['', f'## New: [{s}](pages/{s}.md)']
        for s in diff['removed']:
            lines += ['', f'## Removed: {s}']
        for s in diff['changed'] + (['_boilerplate'] if before.get('_boilerplate') not in (None, page_body(os.path.join(PAGES, '_boilerplate.md'))) else []):
            after = page_body(os.path.join(PAGES, s + '.md'))
            d = [l for l in difflib.unified_diff(before.get(s, []), after, lineterm='', n=0) if l[:1] in '+-' and not l.startswith(('+++', '---'))]
            lines += ['', f'## Changed: [{s}](pages/{s}.md)', ''] + [('- was: ' if l[0] == '-' else '- now: ') + l[1:] for l in d[:60]]
    write(J('sources', 'site', '_changes.md'), '\n'.join(lines) + '\n')
    total = sum(r['words'] for r in manifest) + sum(len(l.split()) for l in boiler)
    verdict = (f'pass\n\n{len(manifest)} pages, {total} words, read on {TODAY} ({how}); skipped: {skip_line}.\n' if total >= 80 else
               f'fail: the site gave almost no text ({total} words in {len(manifest)} pages). It probably draws itself in the browser.\n')
    write(J('setup', '01_crawl', 'check.md'), verdict)
    # memory: one log line per read of the site
    stamp = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    summary = ('first read' if not old else f"{len(diff['new'])} new, {len(diff['changed'])} changed, {len(diff['removed'])} removed")
    logp = J('memory', 'log', datetime.date.today().strftime('%Y-%m') + '.md')
    os.makedirs(os.path.dirname(logp), exist_ok=True)
    with open(logp, 'a', encoding='utf-8') as fh:
        fh.write(f'- {stamp} · {how} · read the site: {len(manifest)} pages, {summary} · sources/site/_changes.md\n')
    say(f"DONE {len(manifest)} pages ({summary}). {verdict.splitlines()[0]}")


def import_cmd(path):
    """Pages read another way (the built-in browser, or by hand) into the same files the crawl writes.

    The file holds one block per page: lines starting @@url, @@status, @@title, @@description, and
    optionally @@css, @@icon, @@og_image, @@theme, @@site_name, @@jsonld; then the page's text lines."""
    recs, cur = [], None
    for line in read(path).split('\n'):
        if line.startswith('@@url '):
            cur = {'url': line[6:].strip(), 'lines': [], 'meta': {}, 'css': [], 'icons': [], 'jsonld': [], 'status': 200}
            recs.append(cur)
        elif line.startswith('@@') and cur is not None:
            k, _, v = line[2:].partition(' ')
            v = v.strip()
            if k == 'status':
                cur['status'] = int(v or 200)
            elif k == 'title':
                cur['title'] = v
            elif k == 'description':
                cur['meta']['description'] = v
            elif k in ('og_image', 'theme', 'site_name'):
                cur['meta'][{'og_image': 'og:image', 'theme': 'theme-color', 'site_name': 'og:site_name'}[k]] = v
            elif k in ('css', 'icon', 'jsonld'):
                cur[{'css': 'css', 'icon': 'icons', 'jsonld': 'jsonld'}[k]].append(v)
        elif cur is not None and line.strip():
            cur['lines'].append(line)
    if not recs:
        raise RuntimeError('No pages in ' + path + ' (each page starts with a line "@@url <address>")')
    for r in recs:
        r.setdefault('title', '')
    home = recs[0]
    save(recs, home, home['url'], host(home['url']), {}, False, 'built-in browser or by hand')


# ---------- batches for 02_extract ----------

def batches(changed=False, words=4000):
    man = json.load(open(J('sources', 'site', '_manifest.json'), encoding='utf-8'))
    plan_p = J('setup', '02_extract', 'batches.json')
    plan = json.load(open(plan_p, encoding='utf-8')) if os.path.exists(plan_p) else []
    sizes = {r['slug']: r['words'] for r in man['pages']}
    sizes['_boilerplate'] = len(read(os.path.join(PAGES, '_boilerplate.md')).split())
    if changed:
        diff = json.load(open(J('sources', 'site', '_changed.json'), encoding='utf-8'))
        todo = diff['new'] + diff['changed']
    elif plan:
        todo = []
    else:
        todo = ['_boilerplate'] + [r['slug'] for r in man['pages']]
    cur, n = [], 0
    nums = [b['n'] for b in plan] + [int(m.group(1)) for f in (os.listdir(J('setup', '02_extract', 'output'))
            if os.path.isdir(J('setup', '02_extract', 'output')) else []) for m in [re.match(r'batch-(\d+)\.md$', f)] if m]
    for s in todo:
        if cur and n + sizes.get(s, 0) > words:
            plan.append({'n': max(nums + [0]) + 1, 'pages': cur, 'words': n, 'made': TODAY})
            nums.append(plan[-1]['n'])
            cur, n = [], 0
        cur.append(s)
        n += sizes.get(s, 0)
    if cur:
        plan.append({'n': max(nums + [0]) + 1, 'pages': cur, 'words': n, 'made': TODAY})
    write(plan_p, json.dumps(plan, indent=1))
    rows, left = [], 0
    for b in plan:
        done = os.path.exists(J('setup', '02_extract', 'output', f"batch-{b['n']:02d}.md"))
        left += not done
        pages = ', '.join(f'[{s}](../../sources/site/pages/{s}.md)' if os.path.exists(os.path.join(PAGES, s + '.md'))
                          else f'{s} (gone)' for s in b['pages'])
        rows.append(f"| {b['n']:02d} | {'done' if done else 'to do'} | {b['words']} | {pages} |")
    write(J('setup', '02_extract', 'batches.md'),
          '<!-- generated by _tools/site.py batches; do not edit -->\n# Batches\n\n'
          f'{len(plan)} batches, {left} to do. Write each to `output/batch-NN.md`.\n\n'
          '| Batch | Status | Words | Pages |\n|---|---|---|---|\n' + '\n'.join(rows) + '\n')
    nxt = next((b for b in plan if not os.path.exists(J('setup', '02_extract', 'output', f"batch-{b['n']:02d}.md"))), None)
    say(f'{len(plan)} batches, {left} to do.' + (f" Next: batch {nxt['n']:02d}: {' '.join(nxt['pages'])}" if nxt else ''))


# ---------- tokens: colours, fonts, images, logos ----------

GENERIC = {'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif',
           'ui-monospace', 'ui-rounded', '-apple-system', 'blinkmacsystemfont', 'inherit', 'initial', 'unset',
           'revert', 'emoji', 'math', 'segoe ui', 'helvetica neue', 'arial', 'helvetica', 'apple color emoji',
           'segoe ui emoji', 'segoe ui symbol', 'noto color emoji', ''}
ICONISH = ('icon', 'awesome', 'glyph', 'material symbols', 'material icons', 'swiper', 'slick', 'eicons')
COLOR_RE = re.compile(r'#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:white|black)\b')


def num(x, scale=1):
    x = x.strip()
    return float(x[:-1]) / 100 * scale if x.endswith('%') else float(x)


def colors_in(v):
    out = []
    for m in COLOR_RE.finditer(v):
        t = m.group(0).lower()
        try:
            if t in ('white', 'black'):
                out.append(('#ffffff' if t == 'white' else '#000000', 1.0))
            elif t.startswith('#'):
                c = t[1:]
                if len(c) not in (3, 4, 6, 8):
                    continue
                if len(c) in (3, 4):
                    c = ''.join(ch * 2 for ch in c)
                out.append(('#' + c[:6], int(c[6:8], 16) / 255 if len(c) == 8 else 1.0))
            else:
                inner = t[t.index('(') + 1:-1].replace('/', ' ').replace(',', ' ').split()
                if len(inner) < 3:
                    continue
                a = num(inner[3]) if len(inner) > 3 else 1.0
                if t.startswith('rgb'):
                    r, g, b = (round(num(x, 255)) for x in inner[:3])
                else:
                    rr, gg, bb = colorsys.hls_to_rgb((float(inner[0].replace('deg', '')) % 360) / 360, num(inner[2]), num(inner[1]))
                    r, g, b = round(rr * 255), round(gg * 255), round(bb * 255)
                clamp = lambda x: max(0, min(255, x))
                out.append(('#%02x%02x%02x' % (clamp(r), clamp(g), clamp(b)), a))
        except (ValueError, IndexError):
            continue
    return out


def resolve(v, tokens, depth=0):
    if depth > 4 or 'var(' not in v:
        return v

    def rep(m):
        val = tokens.get(m.group(1))
        return val if val is not None else (m.group(2) or '')
    return resolve(re.sub(r'var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)', rep, v), tokens, depth + 1)


def first_family(v):
    for f in v.split(','):
        f = f.strip().strip('"\'').strip()
        if f.lower() not in GENERIC and not f.lower().startswith('var('):
            return f
    return None


def shrink(src, dst, size):
    if shutil.which('sips'):
        r = subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '-Z', str(size), src, '--out', dst],
                           capture_output=True, text=True)
    elif shutil.which('ffmpeg'):
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-vf',
                            f'scale={size}:{size}:force_original_aspect_ratio=decrease', '-q:v', '6', dst],
                           capture_output=True, text=True)
    else:
        return False
    return r.returncode == 0 and os.path.exists(dst)


def tokens_cmd():
    man = json.load(open(J('sources', 'site', '_manifest.json'), encoding='utf-8'))
    pages = man['pages']
    queue = list(dict.fromkeys(u for r in pages for u in r['css']))[:30]
    sheets, seen, i = [], set(), 0
    while queue and i < 40:
        u = queue.pop(0)
        if u in seen:
            continue
        seen.add(u)
        i += 1
        out = J('sources', 'site', 'css', f'{i:02d}.css')
        say(f'Reading stylesheet {i}: {urlparse(u).netloc}{urlparse(u).path[-40:]}')
        code, _, final, _ = curl(u, out)
        if code >= 400 or not os.path.exists(out):
            continue
        t = read(out)
        sheets.append((final, t))
        for m in re.finditer(r'@import\s+(?:url\()?\s*["\']?([^"\')\s;]+)', t):
            queue.append(urljoin(final, m.group(1)))
    if os.path.exists(J('sources', 'site', 'css', 'inline.css')):
        sheets.append((man['home'], read(J('sources', 'site', 'css', 'inline.css'))))
    sheets = [(u, re.sub(r'/\*.*?\*/', '', t, flags=re.S)) for u, t in sheets]
    allcss = '\n'.join(t for _, t in sheets)
    say('Counting colours and fonts')
    tokens = {}
    for m in re.finditer(r'(--[\w-]+)\s*:\s*([^;{}]+)', allcss):
        tokens.setdefault(m.group(1), m.group(2).strip())
    colors, where, alpha, families, weights = Counter(), defaultdict(Counter), {}, Counter(), defaultdict(set)
    for m in re.finditer(r'(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+)', allcss):
        prop, v = m.group(1).lower(), resolve(m.group(2), tokens)
        if prop in ('font-family', 'font'):
            if prop == 'font':
                m2 = re.search(r'\d[\d.]*(?:px|r?em|%|pt|vw|vh|ch|ex)(?:\s*/\s*[\w.%-]+)?\s+(.+)$', v)
                v = m2.group(1) if m2 else ''
            fam = first_family(v)
            if fam and not any(k in fam.lower() for k in ICONISH):
                families[fam] += 1
            continue
        for hx, a in colors_in(v):
            if a >= 0.15:
                colors[hx] += 1
                where[hx][prop] += 1
                alpha[hx] = min(alpha.get(hx, 1), a)
    faces, gfams = {}, set()
    for base, t in sheets:
        if 'fonts.googleapis.com' in base:
            for f in parse_qs(urlparse(base).query).get('family', []):
                gfams.add(f.split(':')[0].replace('+', ' '))
        for m in re.finditer(r'@font-face\s*{([^}]*)}', t):
            b = m.group(1)
            fm = re.search(r'font-family\s*:\s*([^;]+)', b)
            if not fm:
                continue
            fam = fm.group(1).strip().strip('"\'')
            if any(k in fam.lower() for k in ICONISH):
                continue
            w = (re.search(r'font-weight\s*:\s*([^;]+)', b) or [None, '400'])[1].strip()
            st = 'i' if re.search(r'font-style\s*:\s*italic', b) else ''
            urls = sorted(re.findall(r'url\(\s*["\']?([^"\')]+)["\']?\s*\)', b),
                          key=lambda x: 0 if '.woff2' in x else 1 if '.woff' in x else 2)
            if not urls or urls[0].startswith('data:'):
                continue
            rng = (re.search(r'unicode-range\s*:\s*([^;]+)', b) or [None, ''])[1]
            if (fam, w, st) not in faces or 'U+0000-00FF' in rng.upper():
                faces[(fam, w, st)] = urljoin(base, urls[0])
            for x in re.findall(r'\d{3}', w):
                weights[fam].add(int(x))
    files = defaultdict(list)
    for (fam, w, st), u in list(faces.items())[:30]:
        ext = '.woff2' if '.woff2' in u else '.woff' if '.woff' in u else (os.path.splitext(urlparse(u).path)[1] or '.font')
        dst = J('sources', 'fonts', re.sub(r'[^A-Za-z0-9]+', '', fam) + '-' + re.sub(r'\s+', '_', w) + st + ext)
        say(f"Saving font {fam} {w}{' italic' if st else ''}")
        code, _, _, _ = curl(u, dst)
        if code < 400 and os.path.exists(dst) and os.path.getsize(dst) > 1000:
            files[fam].append(rel(dst))
        elif os.path.exists(dst):
            os.remove(dst)
    for fam in list(files) + list(gfams):
        families.setdefault(fam, 0)

    def grab(recs, folder, limit, size):
        os.makedirs(J(*folder), exist_ok=True)
        out, tried = [], set()
        for r in recs:
            u = r['src']
            if len(out) >= limit or u in tried:
                continue
            tried.add(u)
            if re.search(r'\.(svg|gif|ico)(\?|$)', u, re.I) or any(k in u.lower() for k in ('sprite', 'pixel', 'tracking', 'badge', 'flag')):
                continue
            tmp = J(*folder, '_download')
            code, ctype, _, _ = curl(u, tmp)
            good = code < 400 and os.path.exists(tmp) and os.path.getsize(tmp) > 3000 and 'image' in (ctype or 'image')
            dst = J(*folder, f'{len(out) + 1:02d}.jpg')
            if good and shrink(tmp, dst, size):
                out.append({'file': rel(dst), 'src': u, 'alt': r.get('alt', ''), 'page': r.get('page', '')})
                say(f'Saved image {len(out)}/{limit}')
            if os.path.exists(tmp):
                os.remove(tmp)
        return out
    shutil.rmtree(J('sources', 'site', 'images'), ignore_errors=True)
    cands = []
    for r in pages:
        if r.get('og_image'):
            cands.append({'src': urljoin(r['url'], r['og_image']), 'alt': 'share image', 'page': r['slug']})
        cands += [dict(x, page=r['slug']) for x in r['imgs']]
    images = grab(cands, ('sources', 'site', 'images'), 12, 512)
    logos = []
    if os.path.exists(J('sources', 'logos', 'logo-inline.svg')):
        logos.append({'file': 'sources/logos/logo-inline.svg', 'kind': 'svg', 'from': 'home page'})
    lc = list(dict.fromkeys(x['src'] for r in pages for x in r['logos']))[:3] + list(dict.fromkeys(u for r in pages for u in r['icons']))[:1]
    for n, u in enumerate(lc, 1):
        ext = (os.path.splitext(urlparse(u).path)[1] or '.img').lower()[:6]
        dst = J('sources', 'logos', f'logo-{n}{ext}')
        code, _, _, _ = curl(u, dst)
        if code < 400 and os.path.exists(dst) and os.path.getsize(dst) > 200:
            rec = {'file': rel(dst), 'kind': 'svg' if ext == '.svg' else 'image', 'src': u}
            if ext != '.svg' and shrink(dst, J('sources', 'logos', f'logo-{n}-preview.jpg'), 256):
                rec['preview'] = f'sources/logos/logo-{n}-preview.jpg'
            logos.append(rec)
    out = {
        'read': TODAY, 'theme_color': man.get('theme_color', ''),
        'colors': [{'hex': hx, 'uses': c, 'alpha': round(alpha.get(hx, 1), 2), 'where': dict(where[hx].most_common(4))}
                   for hx, c in colors.most_common(40)],
        'custom_properties': [{'name': k, 'value': v[:80]} for k, v in tokens.items()
                              if colors_in(resolve(v, tokens)) or 'font' in k.lower()][:100],
        'fonts': [{'family': f, 'uses': c, 'google': f in gfams, 'weights': sorted(weights.get(f, [])), 'files': files.get(f, [])}
                  for f, c in families.most_common(12)],
        'images': images, 'logos': logos,
    }
    write(J('sources', 'site', 'tokens.json'), json.dumps(out, indent=1, ensure_ascii=False))
    say(f"DONE {len(out['colors'])} colours, {len(out['fonts'])} fonts, {len(images)} images, {len(logos)} logos: sources/site/tokens.json")


def main():
    a = sys.argv[1:]
    if not a or a[0] not in ('crawl', 'import', 'batches', 'tokens'):
        sys.exit(__doc__)
    flag = lambda name: name in a
    val = lambda name, d: int(a[a.index(name) + 1]) if name in a and a.index(name) + 1 < len(a) else d
    try:
        if a[0] == 'crawl':
            if len(a) < 2:
                sys.exit('crawl needs the website address')
            crawl(a[1], val('--max', 500), flag('--changed'), flag('--keep'))
        elif a[0] == 'import':
            if len(a) < 2:
                sys.exit('import needs the file of pages')
            import_cmd(a[1])
        elif a[0] == 'batches':
            batches(flag('--changed'), val('--words', 4000))
        else:
            tokens_cmd()
    except Exception as e:
        say(f'FAIL {type(e).__name__}: {str(e)[:300]}')
        sys.exit(1)


if __name__ == '__main__':
    main()
