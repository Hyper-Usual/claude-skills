#!/usr/bin/env python3
"""Check every quote against the page it cites, and group the site's claims by topic.

    python3 -I _tools/claims.py check [--show-cuts]
    python3 -I _tools/claims.py group

check   finds every  "exact words" (page-slug)  in every stage's output/ (the drafts included), brand/,
        work/ and memory/, and fails a quote that is not on its page in sources/site/pages/, a cut (...)
        that drops a negation, a claim line with a topic outside _meta/schema.md, and any phrase from
        _meta/keep-out.txt. Writes setup/02_extract/check.md once batch files exist.
group   reads the batch files (for each page, only the newest batch that covers it), and writes
        setup/02_extract/output/topics/<topic>.md (every distinct quote, with all its pages),
        _by-topic.md (the list of topics with their sizes) and _flags.md: topics whose numbers,
        prices, emails, names or taglines differ, lines that may be stale, and possible errors on
        the site itself (words run together, placeholder or test text, error messages, doubled
        words, a lowercase "i", an out-of-date copyright year), found by scanning every page.
Quote matching and the negation rule come from icm-architect's quotes.py (MIT). Standard library only.
"""
import re, sys, os, json, datetime
from collections import defaultdict, OrderedDict
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
PAGES = ROOT / 'sources' / 'site' / 'pages'
OUT = ROOT / 'setup' / '02_extract' / 'output'
QUOTE = re.compile(r'"([^"\n]+?)"\s*\(([A-Za-z0-9_][A-Za-z0-9_.-]*)\)')
CLAIM = re.compile(r'^\s*[-*]\s*([a-z]+)\s*:\s*(.+)$')
NEGATION = re.compile(r"\b(never|not|no|none|nothing|nobody|without|cannot|neither|nor|hardly|"
                      r"cant|dont|doesnt|didnt|isnt|arent|wasnt|werent|wont|wouldnt|shouldnt|couldnt)\b")
NOT_NOTES = {'_index.md', '_manifest.md', '_by-topic.md', '_flags.md', 'batches.md'}
SKIP_PARTS = {'topics'}


def norm(s):
    s = s.lower().replace('’', "'").replace("'", '')
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9À-ɏͰ-ϿЀ-ӿ]+', ' ', s)).strip()


def straighten(t):
    return t.replace('“', '"').replace('”', '"')


def match_in_order(pieces, hay):
    pos, gaps = 0, []
    for k, piece in enumerate(pieces):
        i = hay.find(piece, pos)
        if i < 0:
            return piece, gaps
        if k:
            gaps.append(hay[pos:i])
        pos = i + len(piece)
    return None, gaps


def topics():
    schema = ROOT / '_meta' / 'schema.md'
    if not schema.exists():
        return set()
    text = schema.read_text(encoding='utf-8')
    part = text.split('## Claim lines', 1)[-1].split('\n## ', 1)[0]
    return set(re.findall(r'^\|\s*([a-z]+)\s*\|', part, re.M)) - {'topic'}


def page_text(cache, slug):
    if slug not in cache:
        p = PAGES / (slug + '.md')
        cache[slug] = norm(p.read_text(encoding='utf-8', errors='replace')) if p.exists() else None
    return cache[slug]


def front(text):
    if text.startswith('---'):
        end = text.find('\n---', 3)
        if end != -1:
            return text[3:end], text[end + 4:]
    return '', text


def batch_files():
    """Batch files in order, with the pages each covers (newest batch wins for a page)."""
    out = []
    for f in sorted(OUT.glob('batch-*.md')):
        fm, body = front(f.read_text(encoding='utf-8', errors='replace'))
        m = re.search(r'^pages:\s*\[(.*)\]', fm, re.M)
        pages = [p.strip().strip('"\'') for p in m.group(1).split(',') if p.strip()] if m else []
        out.append((f, pages, body))
    return out


def check(show_cuts=False):
    allowed = topics()
    cache, problems, warnings, cuts = {}, [], [], []
    keep = ROOT / '_meta' / 'keep-out.txt'
    keep_out = [re.compile(r'(?<!\w)' + re.escape(l.strip()) + r'(?!\w)', re.I)
                for l in (keep.read_text(encoding='utf-8').splitlines() if keep.exists() else [])
                if l.strip() and not l.strip().startswith('#')]
    files = []
    dirs = [p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'setup').glob('*/output'))] + ['brand', 'work', 'memory']
    for d in dirs:
        files += sorted((ROOT / d).rglob('*.md')) if (ROOT / d).exists() else []
    newest = {}
    for f, pages, _ in batch_files():
        for p in pages:
            newest[p] = f
    n_quotes = n_claims = 0
    for f in files:
        if f.name in NOT_NOTES or SKIP_PARTS & set(f.relative_to(ROOT).parts):
            continue
        r = f.relative_to(ROOT).as_posix()
        text = straighten(f.read_text(encoding='utf-8', errors='replace'))
        if any(p.search(text) for p in keep_out):
            problems.append(f'{r}: contains a phrase from _meta/keep-out.txt')
        _, body = front(text)
        body = re.sub(r'```.*?```', '', body, flags=re.S)
        is_batch = f.parent == OUT and f.name.startswith('batch-')
        for line in body.splitlines():
            line = re.sub(r'`[^`]*`', '', line)
            if is_batch:
                c = CLAIM.match(line)
                if c and QUOTE.search(c.group(2)):
                    n_claims += 1
                    if allowed and c.group(1) not in allowed:
                        problems.append(f'{r}: topic "{c.group(1)}" is not in _meta/schema.md: {line.strip()[:70]}')
            for m in QUOTE.finditer(line):
                quote, slug = m.group(1), m.group(2)
                if slug == 'owner':
                    continue
                n_quotes += 1
                hay = page_text(cache, slug)
                if hay is None:
                    if is_batch:  # the page has left the site since this batch was written
                        warnings.append(f'{r}: page "{slug}" is no longer on the site; its claims are ignored')
                        continue
                    problems.append(f'{r}: no page "{slug}" in sources/site/pages/ for: "{quote[:50]}"')
                    continue
                pieces = [norm(p) for p in re.split(r'\.\.\.|…', quote) if norm(p)]
                if len(pieces) > 1 and any(len(p.split()) < 2 for p in pieces):
                    problems.append(f'{r} ({slug}): a piece of a cut quote is too short to verify: "{quote[:50]}"')
                    continue
                missing, gaps = match_in_order(pieces, hay)
                if missing:
                    if is_batch and newest.get(slug) != f:
                        continue
                    problems.append(f'{r} ({slug}): not on the page: "{missing[:60]}"')
                    continue
                if len(pieces) > 1:
                    cuts.append((r, slug, quote, gaps))
                    dropped = [g for g in gaps if NEGATION.search(g)]
                    if dropped:
                        problems.append(f'{r} ({slug}): a cut drops a negation: ...{dropped[0][:60]}...')
    print(f'{n_quotes} quotes checked, {n_claims} claim lines, {len(cuts)} with cuts')
    if show_cuts:
        for r, slug, q, gaps in cuts:
            print(f'  cut in {r} ({slug}): "{q[:70]}" drops: ' + ' | '.join(g[:50] for g in gaps))
    for w in sorted(set(warnings)):
        print('  warning: ' + w)
    if n_claims:
        stamp = datetime.date.today().isoformat()
        verdict = (f'pass\n\n{n_claims} claim lines, every quote on its page ({stamp}).\n' if not problems else
                   f'fail: {len(problems)} problem(s)\n\n' + '\n'.join('- ' + p for p in problems) + '\n')
        (ROOT / 'setup' / '02_extract' / 'check.md').write_text(verdict, encoding='utf-8')
    if problems:
        print(f'{len(problems)} problem(s):')
        for p in problems:
            print('  ' + p)
        sys.exit(1)
    print('ok: every quote matches its page')


UNIT = re.compile(r'(?:([$€£¥])\s?(\d[\d,.]*)\s*([kKmM]\b)?)|(?:(\d[\d,.]*)\s*([kKmM]\b|%|\+|x\b|'
                  r'hours?|hrs?|days?|weeks?|months?|years?|minutes?|mins?|seconds?|clients?|customers?|users?|'
                  r'members?|students?|videos?|countries|brands?|companies|projects?|reviews?|stars?))', re.I)
EMAIL = re.compile(r'[\w.+-]+@[\w-]+\.[\w.]+')


CAMEL_OK = {'github', 'linkedin', 'chatgpt', 'youtube', 'tiktok', 'iphone', 'ipad', 'javascript', 'typescript',
            'wordpress', 'hubspot', 'paypal', 'ios', 'macos', 'openai', 'deepmind', 'mailchimp', 'shopify', 'webflow',
            'notebooklm', 'jetbrains', 'powerpoint', 'onedrive', 'sharepoint', 'salesforce', 'clickup', 'figjam', 'whatsapp'}
SITE_ERRORS = [
    ('placeholder or test text', re.compile(r'lorem ipsum|\b(?:todo|fixme|tbd|asdf|xxx+)\b|placeholder|example\.com|\[object object\]|\bundefined\b|\bNaN\b|\{\{|\}\}', re.I)),
    ('error or warning text', re.compile(r'⚠|\berror\b|go away|not found|something went wrong', re.I)),
    ('a lowercase "i" for "I"', re.compile(r"(?:^|\s)i(?:'m|’m|'ve|’ve|'ll|’ll)?\s")),
    ('a word written twice', re.compile(r'\b([A-Za-z]{2,})\s+\1\b', re.I)),
]


def site_errors():
    """Lines on the site that look like mistakes to fix. Returned per page; a person decides."""
    out = defaultdict(lambda: defaultdict(list))
    names = set()
    man = ROOT / 'sources' / 'site' / '_manifest.json'
    if man.exists():
        info = json.loads(man.read_text(encoding='utf-8'))
        names |= {w.lower() for w in re.findall(r'[A-Za-z]+', info.get('site_name', '') + ' ' + info.get('host', ''))}
    year = datetime.date.today().year
    for f in sorted(PAGES.glob('*.md')):
        fm, body = front(f.read_text(encoding='utf-8', errors='replace'))
        if f.stem in ('404',) or re.search(r'^status_code:\s*4\d\d', fm, re.M):
            continue
        for line in body.splitlines():
            if not line.strip() or line.startswith('# ') or line.lstrip().startswith('{'):
                continue
            joined = [w for w in re.findall(r'\S*[a-z][.!?,]?[A-Z][a-z]+\S*|\S*[A-Z]{2,}[A-Z][a-z]{2,}\S*|\b\d+[A-Z][a-z]+\S*', line)
                      if re.sub(r'[^a-z]', '', w.lower()) not in CAMEL_OK | names]
            if joined:
                out[f.stem]['words run together (screen readers and search engines read them this way)'].append(', '.join(joined[:4]) + f' in "{line[:90]}"')
            for label, rx in SITE_ERRORS:
                if rx.search(line):
                    out[f.stem][label].append(f'"{line[:120]}"')
            for y in re.findall(r'©\s*(\d{4})', line):
                if int(y) < year:
                    out[f.stem]['an out-of-date copyright year'].append(f'"{line[:80]}"')
    return out


def group():
    files = batch_files()
    newest = {}
    for f, pages, _ in files:
        for p in pages:
            newest[p] = f
    live = {p.stem for p in PAGES.glob('*.md')}
    by = defaultdict(lambda: OrderedDict())
    for f, pages, body in files:
        for line in straighten(body).splitlines():
            c = CLAIM.match(line)
            if not c:
                continue
            for m in QUOTE.finditer(c.group(2)):
                q, slug = m.group(1).strip(), m.group(2)
                if slug not in live or (slug in newest and newest[slug] != f):
                    continue
                key = norm(q)
                entry = by[c.group(1)].setdefault(key, {'q': q, 'pages': []})
                if slug not in entry['pages']:
                    entry['pages'].append(slug)
    order = [t for t in ['name', 'tagline', 'does', 'category', 'audience', 'problem', 'value', 'versus', 'feature',
                         'price', 'offer', 'proof', 'quote', 'people', 'place', 'contact', 'date', 'cta', 'tone'] if t in by]
    order += sorted(t for t in by if t not in order)
    OUT.mkdir(parents=True, exist_ok=True)
    tdir = OUT / 'topics'
    tdir.mkdir(exist_ok=True)
    for old in tdir.glob('*.md'):
        old.unlink()
    total = sum(len(v) for v in by.values())
    index = ['<!-- generated by _tools/claims.py group; do not edit -->', '# Claims by topic', '',
             f'{total} distinct claims in {len(by)} topics. Read [_flags.md](_flags.md) first, then one topic file at a time.', '',
             '| Topic | Claims | Words |', '|---|---|---|']
    for t in order:
        body = [f'<!-- generated by _tools/claims.py group; do not edit -->', f'# {t}', '',
                f'{len(by[t])} distinct claims. Pages in brackets.', '']
        body += [f'- "{e["q"]}" ({", ".join(e["pages"])})' for e in by[t].values()]
        text = '\n'.join(body) + '\n'
        (tdir / f'{t}.md').write_text(text, encoding='utf-8')
        index.append(f'| [{t}](topics/{t}.md) | {len(by[t])} | {len(text.split())} |')
    (OUT / '_by-topic.md').write_text('\n'.join(index) + '\n', encoding='utf-8')
    flags = []
    for t, entries in by.items():
        vals = defaultdict(lambda: defaultdict(list))
        for e in entries.values():
            for m in UNIT.finditer(e['q']):
                if m.group(1):
                    unit, n = 'money ' + m.group(1), m.group(2) + (m.group(3) or '').lower()
                else:
                    u = m.group(5).lower().rstrip('s') if len(m.group(5)) > 2 else m.group(5).lower()
                    unit, n = u, m.group(4) + ('' if len(m.group(5)) > 2 else '')
                vals[unit][n.rstrip('.,')] += [f'"{e["q"][:90]}" ({", ".join(e["pages"])})']
            if t == 'contact':
                for em in EMAIL.findall(e['q']):
                    vals['email'][em.lower()] += [f'({", ".join(e["pages"])})']
        for unit, by_n in vals.items():
            if len(by_n) > 1:
                flags.append(f'### {t}: {len(by_n)} different {unit} values')
                for n, where in by_n.items():
                    flags.append(f'- {n}: ' + '; '.join(where[:3]))
                flags.append('')
        year = datetime.date.today().year
        stale = [e for e in entries.values() if re.search(r'\b(launch\w*|coming|soon|upcoming|new in|will)\b', e['q'], re.I)
                 and any(int(y) < year for y in re.findall(r'\b(19\d\d|20\d\d)\b', e['q']))]
        if stale:
            flags.append(f'### {t}: {len(stale)} line(s) that may be stale')
            flags += [f'- "{e["q"][:90]}" ({", ".join(e["pages"])})' for e in stale]
            flags.append('')
        if t in ('name', 'tagline', 'category', 'audience') and len(entries) > 1:
            flags.append(f'### {t}: {len(entries)} different versions')
            flags += [f'- "{e["q"][:90]}" ({", ".join(e["pages"])})' for e in list(entries.values())[:12]]
            flags.append('')
    errs = site_errors()
    if errs:
        flags.append('## Possible errors on the site')
        flags.append('')
        flags.append('Found by scanning every page, not only the claims. Each needs a look: some are layout, some are real mistakes.')
        flags.append('')
        for slug, kinds in errs.items():
            for label, items in kinds.items():
                flags.append(f'### {slug}: {label} ({len(items)})')
                flags += [f'- {i}' for i in items[:8]]
                if len(items) > 8:
                    flags.append(f'- and {len(items) - 8} more')
                flags.append('')
    (OUT / '_flags.md').write_text('<!-- generated by _tools/claims.py group; do not edit -->\n# Flags\n\n'
                                   'Where the site gives different numbers, prices, emails or versions of the same thing. '
                                   'Not every flag is an inconsistency (two plans have two prices); every one needs a look.\n\n'
                                   + ('\n'.join(flags) if flags else 'Nothing flagged.\n'), encoding='utf-8')
    print(f'wrote topics/ ({total} claims, {len(by)} topics), _by-topic.md and _flags.md ({sum(1 for x in flags if x.startswith("###"))} flags)')


def main():
    a = sys.argv[1:]
    if not a or a[0] not in ('check', 'group'):
        sys.exit(__doc__)
    check('--show-cuts' in a) if a[0] == 'check' else group()


if __name__ == '__main__':
    main()
