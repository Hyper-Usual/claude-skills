#!/usr/bin/env python3
"""Write _todo.md: everything outstanding, from what is on disk.

    python3 -I _tools/todo.py [FOLDER]

FOLDER defaults to the folder that holds _tools/. In a brain it collects, in order:
  1. the questionnaire, if _meta/settings.json has no website yet; setup stages whose check.md does not say
     pass, and the next one to run
  2. site changes not processed yet: pages new or changed since the last read with no newer claim batch
  3. inconsistencies and uncertainties not yet settled in brand/decisions.md, high severity first,
     and errors on the website not yet settled, listed apart as fixes
  4. brand/ files not approved: a draft waiting in a stage's output/, or still a stub
  5. projects not posted, parked or dropped: status, due date (overdue first), and the Next line
  6. Blocked and Questions for the owner from memory/now.md
  7. the taste book (the brain's own): items whose link failed, files waiting in its inbox
In an umbrella (a folder of brains, each with AGENTS.md) it writes the shared taste book first, then one
section per brand. Never edit _todo.md by hand; run this again. Standard library only.
"""
import re, sys, json, datetime
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

TODAY = datetime.date.today()
DONE = {'posted', 'parked', 'dropped'}
ORDER = ['review', 'ready', 'editing', 'planned', 'idea']


def split(text):
    if text.startswith('---'):
        end = text.find('\n---', 3)
        if end != -1:
            return text[3:end], text[end + 4:]
    return '', text


def field(front, name):
    m = re.search(rf'^{name}:[ \t]*(.*)$', front, re.M)
    return re.split(r'\s+#', m.group(1).strip(), maxsplit=1)[0].strip().strip('"\'') if m else ''


def section(body, title):
    m = re.search(rf'^## {re.escape(title)}\s*$(.*?)(?=^## |\Z)', body, re.M | re.S)
    if not m:
        return []
    return [l.strip()[2:].strip() for l in m.group(1).splitlines() if l.strip().startswith(('- ', '* ')) and len(l.strip()) > 2]


def read(p):
    return p.read_text(encoding='utf-8', errors='replace') if p.is_file() else ''


def brain_todo(b, link=''):
    out = []
    # 1. questionnaire, then setup
    if (b / 'setup' / 'questionnaire.md').is_file():
        try:
            settings = json.loads(read(b / '_meta' / 'settings.json') or '{}')
        except ValueError:
            settings = {}
        if not settings.get('website'):
            out.append(f'**Questionnaire:** not answered yet. Start with [the questionnaire]({link}setup/questionnaire.md).')
    stages = sorted(p.parent for p in (b / 'setup').glob('*/CONTEXT.md'))
    left = [s for s in stages if not read(s / 'check.md').lstrip().lower().startswith('pass')]
    failed = [s for s in left if read(s / 'check.md').lstrip().lower().startswith('fail')]
    if left:
        nxt = left[0]
        made = (nxt / 'output').is_dir() and any(not f.name.startswith('.') for f in (nxt / 'output').iterdir())
        note = (read(nxt / 'check.md').strip().splitlines()[0] if nxt in failed else
                'drafted, waiting for your approval' if made else 'not run yet')
        out.append(f'**Setup:** {len(stages) - len(left)}/{len(stages)} stages passed. Next: [{nxt.name}]({link}setup/{nxt.name}/CONTEXT.md) ({note}).')
    # 2. site changes not processed
    ch = read(b / 'sources' / 'site' / '_changed.json')
    if ch:
        try:
            diff = json.loads(ch)
        except ValueError:
            diff = {}
        todo_pages = diff.get('new', []) + diff.get('changed', [])
        if todo_pages and not diff.get('first_read'):
            covered = set()
            for f in (b / 'setup' / '02_extract' / 'output').glob('batch-*.md'):
                fm = split(read(f))[0]
                if field(fm, 'made') >= diff.get('read', ''):
                    m = re.search(r'^pages:\s*\[(.*)\]', fm, re.M)
                    covered |= {x.strip().strip('"\'') for x in (m.group(1).split(',') if m else [])}
            left_pages = [p for p in todo_pages if p not in covered]
            if left_pages:
                out.append(f'**Site changes to process ({len(left_pages)} pages, read {diff.get("read", "")}):** '
                           f'[what changed]({link}sources/site/_changes.md). Next: `site.py batches --changed`, extract them, then reconcile.')
    # 3. inconsistencies, uncertainties and website errors not settled
    inc = read(b / 'setup' / '03_reconcile' / 'output' / 'inconsistencies.md')
    found = re.findall(r'^## (\d+)\.\s*(.+?)\s*\(([^,)]+),\s*(high|medium|low)\)', inc, re.M | re.I)
    dec = re.sub(r'```.*?```', '', read(b / 'brand' / 'decisions.md'), flags=re.S)
    settled = set(re.findall(r'^## (\d+)\.', dec, re.M))
    rank = lambda x: ['high', 'medium', 'low'].index(x[3].lower())
    open_items = sorted((x for x in found if x[0] not in settled and x[2].strip().lower() != 'error'), key=rank)
    fixes = sorted((x for x in found if x[0] not in settled and x[2].strip().lower() == 'error'), key=rank)
    for title, items in (('Inconsistencies and uncertainties to settle', open_items), ('Errors on the website to decide on', fixes)):
        if items:
            out.append(f'**{title} ({len(items)}):** [list]({link}setup/03_reconcile/output/inconsistencies.md)')
            out += [f'- #{n} {t} ({k}, {s})' for n, t, k, s in items[:12]]
            if len(items) > 12:
                out.append(f'- and {len(items) - 12} more')
    # 4. brand files not approved: a draft waiting in a stage's output/, or a stub
    pending = []
    drafts = {}
    for f in sorted((b / 'setup').glob('*/output/*')):
        if f.suffix in ('.md', '.json') and (f.name in ('company.md', 'positioning.md', 'voice.md', 'brandbook.md',
                                                         'brand.json', 'formats.md') or f.name.startswith('style-')):
            drafts[f.name] = f.parent.parent.name
    names = sorted({f.name for f in (b / 'brand').glob('*') if f.suffix in ('.md', '.json')} | set(drafts))
    for name in names:
        f = b / 'brand' / name
        text = read(f)
        st = (json.loads(text).get('status', '') if name.endswith('.json') and text.strip() else field(split(text)[0], 'status'))
        if name in drafts:
            pending.append(f'[{name}]({link}setup/{drafts[name]}/output/{name}) (draft in {drafts[name]}, waiting for your approval)')
        elif st in ('stub', 'draft'):
            pending.append(f'[{name}]({link}brand/{name}) ({st})')
    if pending:
        out.append('**Brand files not approved:** ' + ', '.join(pending))
    # 5. projects
    rows = []
    for c in sorted((b / 'work').glob('*/CONTEXT.md')):
        front, body = split(read(c))
        st = field(front, 'status') or 'no status'
        if st in DONE:
            continue
        title = (re.search(r'^# (.+)$', body, re.M) or [None, c.parent.name])[1]
        due = field(front, 'due')
        try:
            d = datetime.date.fromisoformat(due) if due else None
        except ValueError:
            d = None
        nxt = next((l.strip().lstrip('-* ').strip() for l in (re.search(r'^## Next\s*$(.*?)(?=^## |\Z)', body, re.M | re.S) or [None, ''])[1].splitlines()
                    if l.strip() and not l.strip().startswith('The single next action')), '')
        when = (f'overdue since {due}' if d and d < TODAY else f'due {due}') if due else ''
        rank = (0 if d and d < TODAY else 1, ORDER.index(st) if st in ORDER else 9, due or '9999')
        rows.append((rank, f"- [{title}]({link}work/{c.parent.name}/CONTEXT.md): {st}" + (f', {when}' if when else '') +
                     (f'. Next: {nxt}' if nxt else '. Next: not set')))
    if rows:
        out.append(f'**Projects open ({len(rows)}):**')
        out += [r for _, r in sorted(rows)]
    # 6. now.md
    now = split(read(b / 'memory' / 'now.md'))[1]
    for title in ('Blocked', 'Questions for the owner'):
        items = section(now, title)
        if items:
            out.append(f'**{title}:**')
            out += [f'- {i}' for i in items]
    # 7. the brain's own taste book (an umbrella's is listed once, at the top)
    if (b / 'taste').is_dir():
        out += taste_todo(b / 'taste', link + 'taste/')
    spaced = []
    for l in out:
        if l.startswith('**') and spaced:
            spaced.append('')
        spaced.append(l)
    return spaced


def taste_todo(book, link=''):
    failed, queued = [], []
    for n in sorted(book.glob('*/*/notes.md')):
        if n.parent.parent.name.startswith(('_', 'inbox')):
            continue
        front = split(read(n))[0]
        st = field(front, 'status')
        if st == 'failed':
            failed.append(f'- [{field(front, "id") or n.parent.name}]({link}{n.parent.parent.name}/{n.parent.name}/notes.md): '
                          f'{field(front, "error")[:140] or "could not be studied"}')
        elif st == 'queued':
            queued.append(n)
    inbox = [f for f in book.glob('inbox/*/*') if f.is_file() and not f.name.startswith('.')]
    out = []
    if failed:
        out += [f'**Taste book, items that could not be studied ({len(failed)}):** add the file instead, or retry with `taste.py study --retry --cookies chrome`', *failed]
    if queued or inbox:
        out.append(f'**Taste book:** {len(queued)} items and {len(inbox)} inbox files waiting: run `python3 -I _tools/taste.py study`.')
    return out


def main():
    folder = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    lines = ['<!-- generated by _tools/todo.py; do not edit -->', f'# Outstanding, {TODAY.isoformat()}', '']
    if (folder / 'setup').is_dir():
        items = brain_todo(folder)
        lines += items or ['Nothing outstanding.']
        count = sum(1 for l in items if l.startswith('- ') or l.startswith('**Setup'))
    else:
        brains = sorted(d for d in folder.iterdir() if d.is_dir() and (d / 'AGENTS.md').is_file() and (d / 'setup').is_dir())
        count = 0
        shared = taste_todo(folder / 'taste', 'taste/') if (folder / 'taste').is_dir() else []
        if shared:
            count += sum(1 for l in shared if l.startswith('- ') or l.startswith('**Taste book:'))
            lines += ['## Taste book (every brand)', '', *shared, '']
        for d in brains:
            items = brain_todo(d, link=d.name.replace(' ', '%20') + '/')
            count += sum(1 for l in items if l.startswith('- ') or l.startswith('**Setup'))
            lines += [f'## {d.name}', '', *(items or ['Nothing outstanding.']), '']
        if not brains:
            lines.append('No brains in this folder.')
    (folder / '_todo.md').write_text('\n'.join(lines) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote {folder.name}/_todo.md: {count} open items')


if __name__ == '__main__':
    main()
