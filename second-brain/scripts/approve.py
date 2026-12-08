#!/usr/bin/env python3
"""Move a stage's approved drafts into brand/, on the owner's word.

    python3 -I _tools/approve.py STAGE [FILE ...] [--by NAME]

STAGE is 03_reconcile, 04_brandbook or 05_styles (03, 04 or 05 also work). Run it only after the owner has read
the drafts in setup/STAGE/output/ and said yes. For each draft it:
  - copies it into brand/ with status: approved and today's date (brand.json gets "status": "approved"),
    then removes the draft from output/, so a draft waiting there always means "not approved yet"
  - copies output/assets/ into brand/assets/ (04)
then writes setup/STAGE/check.md and adds a line to the memory log.

It refuses, and changes nothing, when:
  03  an item in output/inconsistencies.md has no answer in brand/decisions.md, or claims.py check fails
  04  a visual item has no answer in brand/decisions.md
  any a named FILE is not in output/, or there is nothing to approve
05 takes FILEs (style-<format>.md, formats.md) to approve some styles now and others later; its check.md
says pass once every format in brand/formats.md has an approved style or is marked skipped.
--by NAME is who approved (default: owner in _meta/settings.json, else "owner"). Standard library only.
"""
import datetime, json, re, shutil, subprocess, sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
NOW = datetime.datetime.now()
TODAY = NOW.date().isoformat()
STAGES = {'03': '03_reconcile', '04': '04_brandbook', '05': '05_styles'}
FILES = {'03_reconcile': ['company.md', 'positioning.md', 'voice.md'],
         '04_brandbook': ['brandbook.md', 'brand.json'],
         '05_styles': None}   # formats.md and every style-*.md in output/


def read(p):
    return p.read_text(encoding='utf-8', errors='replace') if p.is_file() else ''


def settled_numbers():
    dec = re.sub(r'```.*?```', '', read(ROOT / 'brand' / 'decisions.md'), flags=re.S)
    return set(re.findall(r'^## (\d+)\.', dec, re.M))


def findings():
    inc = read(ROOT / 'setup' / '03_reconcile' / 'output' / 'inconsistencies.md')
    return re.findall(r'^## (\d+)\.\s*(.+?)\s*\(([^,)]+),\s*(high|medium|low)\)', inc, re.M | re.I)


def stamp_md(text, by):
    if not text.startswith('---'):
        return f'---\nstatus: approved\nupdated: {TODAY}\napproved_by: {by}\n---\n\n' + text
    end = text.find('\n---', 3)
    front, body = text[3:end], text[end:]
    for key, val in (('status', 'approved'), ('updated', TODAY), ('approved_by', by)):
        if re.search(rf'^{key}:.*$', front, re.M):
            front = re.sub(rf'^{key}:.*$', f'{key}: {val}', front, count=1, flags=re.M)
        else:
            front = front.rstrip('\n') + f'\n{key}: {val}\n'
    return '---' + front.rstrip('\n') + '\n' + body.lstrip('\n')


def formats_left():
    """Formats in brand/formats.md with no approved style and not skipped."""
    left = []
    for line in read(ROOT / 'brand' / 'formats.md').splitlines():
        cells = [c.strip() for c in line.strip().strip('|').split('|')] if line.strip().startswith('|') else []
        if len(cells) < 2 or cells[0].lower() in ('format', '') or set(cells[0]) <= set('-: '):
            continue
        if any('skip' in c.lower() for c in cells[1:]):
            continue
        m = re.search(r'(style-[a-z0-9-]+\.md)', ' '.join(cells))
        style = m.group(1) if m else f'style-{re.sub(r"[^a-z0-9]+", "-", cells[0].lower()).strip("-")}.md'
        st = re.search(r'^status:\s*(\w+)', read(ROOT / 'brand' / style), re.M)
        if not (st and st.group(1) == 'approved'):
            left.append(f'{cells[0]} ({style})')
    return left


def log(by, what):
    p = ROOT / 'memory' / 'log' / (NOW.strftime('%Y-%m') + '.md')
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, 'a', encoding='utf-8') as fh:
        fh.write(f'- {NOW.strftime("%Y-%m-%d %H:%M")} · {by} · {what} · brand/\n')


def main():
    a = sys.argv[1:]
    by = ''
    if '--by' in a:
        i = a.index('--by')
        by = a[i + 1] if i + 1 < len(a) else ''
        del a[i:i + 2]
    if not a:
        sys.exit(__doc__)
    stage = STAGES.get(a[0][:2], a[0])
    if stage not in FILES:
        sys.exit(f'FAIL stage must be one of: {", ".join(STAGES.values())}')
    try:
        settings = json.loads(read(ROOT / '_meta' / 'settings.json') or '{}')
    except ValueError:
        settings = {}
    by = by or settings.get('owner') or 'owner'
    out = ROOT / 'setup' / stage / 'output'
    names = a[1:] or FILES[stage] or sorted(p.name for p in out.glob('*.md') if p.name == 'formats.md' or p.name.startswith('style-'))
    names = [n if n.endswith(('.md', '.json')) else n + '.md' for n in names]
    drafts = [out / n for n in names if (out / n).is_file()]
    missing = [n for n in names if not (out / n).is_file()]
    if a[1:] and missing:
        sys.exit(f'FAIL not in setup/{stage}/output/: {", ".join(missing)}')
    if not drafts and not (out / 'assets').is_dir():
        sys.exit(f'FAIL nothing to approve in setup/{stage}/output/')
    settled = settled_numbers()
    if stage == '03_reconcile':
        if missing:
            sys.exit(f'FAIL 03 approves company, positioning and voice together; missing: {", ".join(missing)}')
        open_items = [f'#{n} {t}' for n, t, k, s in findings() if n not in settled]
        if open_items:
            sys.exit('FAIL these items have no answer in brand/decisions.md yet:\n  ' + '\n  '.join(open_items))
        r = subprocess.run([sys.executable, '-I', str(ROOT / '_tools' / 'claims.py'), 'check'], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit('FAIL claims.py check does not pass:\n' + (r.stdout + r.stderr)[-1500:])
    if stage == '04_brandbook':
        open_items = [f'#{n} {t}' for n, t, k, s in findings() if k.strip().lower() == 'visual' and n not in settled]
        if open_items:
            sys.exit('FAIL these visual items have no answer in brand/decisions.md yet:\n  ' + '\n  '.join(open_items))
    moved = []
    for d in drafts:
        dst = ROOT / 'brand' / d.name
        if d.suffix == '.json':
            data = json.loads(read(d) or '{}')
            data['status'] = 'approved'
            dst.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
        else:
            dst.write_text(stamp_md(read(d), by), encoding='utf-8', newline='\n')
        d.unlink()
        moved.append(d.name)
    if (out / 'assets').is_dir():
        shutil.copytree(out / 'assets', ROOT / 'brand' / 'assets', dirs_exist_ok=True)
        shutil.rmtree(out / 'assets')
        moved.append('assets/')
    if stage == '05_styles':
        left = formats_left()
        done = not left and (ROOT / 'brand' / 'formats.md').is_file() and 'approved' in read(ROOT / 'brand' / 'formats.md')
    else:
        left, done = [], True
    if done:
        extra = f' {len(settled)} items settled.' if stage == '03_reconcile' else ''
        (ROOT / 'setup' / stage / 'check.md').write_text(
            f'pass\n\nApproved by {by} on {TODAY}: {", ".join(moved)}.{extra}\n', encoding='utf-8')
    log(by, f'approved {stage}: {", ".join(moved)}')
    print(f'approved {stage}: {", ".join(moved)} -> brand/')
    if left:
        print('still waiting for a style (or "skipped" in formats.md): ' + ', '.join(left))


if __name__ == '__main__':
    main()
