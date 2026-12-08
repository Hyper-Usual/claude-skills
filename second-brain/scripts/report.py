#!/usr/bin/env python3
"""Write the findings report: what the brain found on the website, in one document to read and share.

    python3 -I _tools/report.py [--no-pdf]

Writes report/findings-YYYY-MM-DD.md and .html, and a .pdf when Chrome, Chromium, Edge, Brave,
wkhtmltopdf or WeasyPrint is on this computer (otherwise open the .html and print it to PDF).
The report is a dated snapshot built from the brain's files, never edited by hand:
  - the summary: pages read, claims, findings by kind and severity, setup progress
  - every finding from setup/03_reconcile/output/inconsistencies.md: errors to fix first, then
    contradictions and drift, then uncertainties and gaps, each marked settled or open
  - what the company is, its positioning and its voice: the approved files in brand/, or the drafts still
    waiting in setup/03_reconcile/output/ (the report says which)
  - the automatic scan for possible errors (setup/02_extract/output/_flags.md)
  - the brandbook and editing styles when they exist (approved, or drafts in 04 and 05)
  - what is outstanding (_todo.md) and the pages read (sources/site/_manifest.md)
Standard library only.
"""
import re, sys, os, json, html, shutil, subprocess, datetime
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
TODAY = datetime.date.today().isoformat()


def read(rel):
    p = ROOT / rel
    return p.read_text(encoding='utf-8', errors='replace') if p.is_file() else ''


def body(text):
    if text.startswith('---'):
        end = text.find('\n---', 3)
        if end != -1:
            text = text[end + 4:]
    return re.sub(r'<!--.*?-->', '', text, flags=re.S).strip()


def field(text, name):
    m = re.search(rf'^{name}:[ \t]*(.*)$', text.split('\n---', 1)[0] if text.startswith('---') else '', re.M)
    return re.split(r'\s+#', m.group(1).strip(), maxsplit=1)[0].strip() if m else ''


def sections(text):
    """Split a markdown body into (heading, content) at ## headings."""
    out, cur, buf = [], None, []
    for line in body(text).splitlines():
        if line.startswith('## '):
            if cur is not None:
                out.append((cur, '\n'.join(buf).strip()))
            cur, buf = line[3:].strip(), []
        elif cur is not None:
            buf.append(line)
    if cur is not None:
        out.append((cur, '\n'.join(buf).strip()))
    return out


def shift(md, by=1):
    return re.sub(r'^(#{1,5}) ', lambda m: '#' * (len(m.group(1)) + by) + ' ', md, flags=re.M)


def current(name, stage):
    """The approved file in brand/, else the draft waiting in the stage's output/. Returns (path, text)."""
    approved = read(f'brand/{name}')
    draft = f'setup/{stage}/output/{name}'
    if (ROOT / draft).is_file():
        return draft, read(draft)
    return f'brand/{name}', approved


def findings():
    inc = read('setup/03_reconcile/output/inconsistencies.md')
    dec = re.sub(r'```.*?```', '', read('brand/decisions.md'), flags=re.S)
    settled = {}
    for n, rest in re.findall(r'^## (\d+)\.(.*?)(?=^## |\Z)', dec, re.M | re.S):
        m = re.search(r'^- True:\s*(.+)$', rest, re.M)
        settled[n] = m.group(1).strip() if m else 'settled'
    items = []
    for n, title, kind, sev, rest in re.findall(r'^## (\d+)\.\s*(.+?)\s*\(([^,)]+),\s*(high|medium|low)\)\s*$(.*?)(?=^## |\Z)', body(inc), re.M | re.S | re.I):
        items.append({'n': n, 'title': title.strip(), 'kind': kind.strip().lower(), 'sev': sev.lower(), 'text': rest.strip(),
                      'settled': settled.get(n)})
    return items


def build_md():
    agents = read('AGENTS.md')
    brand = (re.search(r'^# (.+?)( brain)?\s*$', agents, re.M) or [None, 'Brand'])[1]
    man = {}
    if (ROOT / 'sources/site/_manifest.json').is_file():
        man = json.loads(read('sources/site/_manifest.json'))
    pages = man.get('pages', [])
    words = sum(p.get('words', 0) for p in pages)
    claims = sum(1 for f in (ROOT / 'setup/02_extract/output').glob('batch-*.md') for l in f.read_text(encoding='utf-8').splitlines() if re.match(r'^\s*-\s*[a-z]+:\s*"', l))
    items = findings()
    order = {'high': 0, 'medium': 1, 'low': 2}
    groups = [('Errors on the website to fix', [i for i in items if i['kind'] == 'error']),
              ('Contradictions and drift', [i for i in items if i['kind'] in ('contradiction', 'drift', 'stale', 'visual')]),
              ('Uncertainties and gaps', [i for i in items if i['kind'] in ('uncertain', 'gap')])]
    known = {'error', 'contradiction', 'drift', 'stale', 'visual', 'uncertain', 'gap'}
    groups.append(('Other findings', [i for i in items if i['kind'] not in known]))
    stages = sorted(p.parent.name for p in (ROOT / 'setup').glob('*/CONTEXT.md'))
    passed = [s for s in stages if read(f'setup/{s}/check.md').lstrip().lower().startswith('pass')]
    sev = {k: sum(1 for i in items if i['sev'] == k) for k in ('high', 'medium', 'low')}
    open_n = sum(1 for i in items if not i['settled'])
    L = [f'# {brand}: findings from the website', '',
         f'Report of {TODAY}, built from the {brand} brain. A dated snapshot: the brain\'s files stay the source.', '',
         '## Summary', '',
         '- **Read:** {} pages of {}, {} words, on {}.'.format(len(pages), man.get('host', 'the website'), words, man.get('read', '?')),
         f'- **Claims:** {claims} statements quoted word for word, each checked against its page.',
         f'- **Findings:** {len(items)}, of which {sev["high"]} high, {sev["medium"]} medium and {sev["low"]} low; {open_n} still open.',
         *[f'- **{t}:** {len(g)}' for t, g in groups if g],
         f'- **Setup:** {len(passed)} of {len(stages)} stages passed.', '']
    L += ['## Findings', '']
    if not items:
        L += ['No findings yet: run setup/03_reconcile.', '']
    for title, group in groups:
        if not group:
            continue
        L += [f'### {title}', '']
        for i in sorted(group, key=lambda x: (order[x['sev']], int(x['n']))):
            state = f'Settled: {i["settled"]}' if i['settled'] else 'Open: the owner decides'
            L += [f'#### {i["n"]}. {i["title"]} ({i["kind"]}, {i["sev"]})', '', shift(i['text'], 4), '', f'**{state}**', '']
    for title, name in (('What the company is', 'company.md'), ('Positioning', 'positioning.md'), ('Voice', 'voice.md')):
        src, t = current(name, '03_reconcile')
        if not t or field(t, 'status') == 'stub':
            continue
        L += [f'## {title}', '', f'*From `{src}`, status: {field(t, "status") or "?"}.*', '']
        for h, c in sections(t):
            if c.strip():
                L += [f'### {h}', '', shift(c, 2), '']
    flags = read('setup/02_extract/output/_flags.md')
    if '## Possible errors on the site' in flags:
        L += ['## Automatic scan for possible errors', '', shift(body(flags.split('## Possible errors on the site', 1)[1]), 1), '']
    _, book = current('brandbook.md', '04_brandbook')
    if book and field(book, 'status') != 'stub':
        L += ['## Brandbook', '', f'*Status: {field(book, "status")}.*', '']
        for h, c in sections(book):
            if c.strip() and h != 'brand.json shape':
                L += [f'### {h}', '', shift(c, 2), '']
    styles = {f.name: f for f in (ROOT / 'brand').glob('style-*.md')}
    styles.update({f.name: f for f in (ROOT / 'setup' / '05_styles' / 'output').glob('style-*.md')})
    for f in (styles[k] for k in sorted(styles)):
        t = f.read_text(encoding='utf-8')
        L += [f'## Editing style: {f.stem[6:]}', '', f'*Status: {field(t, "status")}.*', '', shift(body(t), 1), '']
    todo = read('_todo.md')
    if todo:
        L += ['## What is outstanding', '', shift(body(re.sub(r'^# .*$', '', todo, count=1, flags=re.M)), 1), '']
    if pages:
        L += ['## Pages read', '', '| Page | Title | Words |', '|---|---|---|']
        L += [f"| {p['slug']} | {p['title'].replace('|', '/')} | {p['words']} |" for p in pages]
        L.append('')
    text = '\n'.join(L)
    text = re.sub(r'\[([^\]]+)\]\((?!https?:)[^)\s]+\)', r'\1', text)  # relative links don't resolve from report/
    return brand, text


def inline(s):
    s = html.escape(s, quote=False)
    s = re.sub(r'`([^`]+)`', r'<code>\1</code>', s)
    s = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', s)
    s = re.sub(r'(?<![*\w])\*([^*]+)\*(?!\w)', r'<em>\1</em>', s)
    s = re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', lambda m: f'<a href="{m.group(2)}">{m.group(1)}</a>' if m.group(2).startswith('http') else m.group(1), s)
    s = re.sub(r'(#[0-9a-fA-F]{6})\b', r'<span class="sw" style="background:\1"></span>\1', s)
    return s


def to_html(md, title):
    out, para, lst, tbl = [], [], None, []

    def close():
        nonlocal para, lst, tbl
        if para:
            out.append('<p>' + inline(' '.join(para)) + '</p>')
            para = []
        if lst:
            out.append(f'</{lst}>')
            lst = None
        if tbl:
            rows = [r for r in tbl if not re.match(r'^\|[\s:|-]+\|$', r)]
            cells = [[c.strip() for c in r.strip('|').split('|')] for r in rows]
            out.append('<table><thead><tr>' + ''.join(f'<th>{inline(c)}</th>' for c in cells[0]) + '</tr></thead><tbody>' +
                       ''.join('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>' for r in cells[1:]) + '</tbody></table>')
            tbl = []
    for line in md.splitlines():
        if line.startswith('|'):
            if para or lst:
                close()
            tbl.append(line)
            continue
        if tbl:
            close()
        m = re.match(r'^(#{1,6}) (.+)$', line)
        if m:
            close()
            lvl = min(len(m.group(1)), 6)
            cls = ''
            sv = re.search(r'\((\w+), (high|medium|low)\)$', m.group(2))
            if sv:
                cls = f' class="sev-{sv.group(2)}"'
            out.append(f'<h{lvl}{cls}>{inline(m.group(2))}</h{lvl}>')
            continue
        m = re.match(r'^\s*(?:[-*]|(\d+)\.)\s+(.+)$', line)
        if m:
            kind = 'ol' if m.group(1) else 'ul'
            if para:
                close()
            if lst and lst != kind:
                out.append(f'</{lst}>')
                lst = None
            if not lst:
                out.append(f'<{kind}>')
                lst = kind
            out.append('<li>' + inline(m.group(2)) + '</li>')
            continue
        if not line.strip():
            close()
            continue
        if lst:
            close()
        para.append(line.strip())
    close()
    css = ('@page{size:A4;margin:18mm 16mm}body{font:11pt/1.5 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#151714;'
           'max-width:820px;margin:32px auto;padding:0 20px}h1{font-size:24pt;line-height:1.1;margin:0 0 6px}'
           'h2{font-size:16pt;margin:28px 0 8px;padding-top:10px;border-top:2px solid #151714;break-after:avoid}'
           'h3{font-size:13pt;margin:18px 0 6px;break-after:avoid}h4,h5,h6{font-size:11pt;margin:14px 0 4px;break-after:avoid}'
           'h4.sev-high{border-left:4px solid #b3261e;padding-left:8px}h4.sev-medium{border-left:4px solid #c77700;padding-left:8px}'
           'h4.sev-low{border-left:4px solid #7a8077;padding-left:8px}p,li{margin:4px 0}ul,ol{padding-left:20px;margin:4px 0}'
           'table{border-collapse:collapse;width:100%;margin:8px 0;font-size:10pt}th,td{border:1px solid #d6d3cc;padding:4px 6px;text-align:left;vertical-align:top}'
           'th{background:#f1efea}code{font:9.5pt ui-monospace,Menlo,monospace;background:#f1efea;padding:0 3px;border-radius:3px}'
           '.sw{display:inline-block;width:11px;height:11px;border:1px solid #0003;border-radius:2px;margin-right:4px;vertical-align:-1px}'
           'strong{font-weight:650}em{color:#555}li,tr,h4+p{break-inside:avoid}')
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{html.escape(title)}</title><style>{css}</style></head><body>' + '\n'.join(out) + '</body></html>')


def pdf(src, dst):
    """Render src (.html) to dst (.pdf) with whatever is installed. Returns the tool used, or ''."""
    browsers = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
                '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']
    browsers += [shutil.which(b) or '' for b in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge')]
    for b in browsers:
        if b and os.path.exists(b):
            r = subprocess.run([b, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--print-to-pdf={dst}', Path(src).resolve().as_uri()],
                               capture_output=True, text=True, timeout=120)
            if os.path.exists(dst) and os.path.getsize(dst) > 1000:
                return os.path.basename(b)
    if shutil.which('wkhtmltopdf'):
        subprocess.run(['wkhtmltopdf', '-q', str(src), str(dst)], capture_output=True, timeout=120)
        if os.path.exists(dst):
            return 'wkhtmltopdf'
    try:
        import weasyprint  # noqa
        weasyprint.HTML(filename=str(src)).write_pdf(str(dst))
        return 'weasyprint'
    except Exception:
        return ''


def main():
    brand, md = build_md()
    out = ROOT / 'report'
    out.mkdir(exist_ok=True)
    base = out / f'findings-{TODAY}'
    base.with_suffix('.md').write_text('<!-- generated by _tools/report.py; do not edit -->\n' + md + '\n', encoding='utf-8')
    base.with_suffix('.html').write_text(to_html(md, f'{brand}: findings {TODAY}'), encoding='utf-8')
    made = [base.with_suffix('.md').name, base.with_suffix('.html').name]
    if '--no-pdf' not in sys.argv:
        tool = pdf(base.with_suffix('.html'), base.with_suffix('.pdf'))
        made.append(base.with_suffix('.pdf').name + f' (with {tool})' if tool else 'no PDF: open the .html and print it to PDF')
    print('wrote report/' + ', report/'.join(made))


if __name__ == '__main__':
    main()
