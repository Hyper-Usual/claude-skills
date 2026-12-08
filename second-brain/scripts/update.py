#!/usr/bin/env python3
"""Check this skill, or a brain made with it, against the latest copy in its GitHub repo.

    python3 -I _tools/update.py [--apply] [--repo OWNER/REPO] [--path FOLDER] [--ref BRANCH]

Run from a brain (it lives in _tools/) or from the skill's own scripts/ folder. It reads the repo's file list
(GitHub's API; a private repo needs `gh auth login`, or a token in GITHUB_TOKEN) and compares each file by
content, so it needs no version bookkeeping.

In the skill: prints the local and the latest VERSION, and every file that is new, changed or gone.
  The skill is not changed here: update it where it was installed (git pull in a clone, or download the
  folder again and replace it, or re-upload it in Claude under Customize > Skills).
In a brain: compares _tools/*.py with the repo's scripts/, and lists the template files (contracts,
  templates, schema) that changed since this brain was made.
  --apply replaces the changed scripts in _tools/ (the old ones are kept in _tools/_previous/<date>/)
  and adds a log line. Contracts and templates are never changed by --apply: a brain is restructured only
  on the owner's word, so they are listed for the owner to decide.
Exit code: 0 up to date, 1 updates available, 2 could not check. Standard library only (gh is optional).
"""
import base64, datetime, hashlib, json, os, shutil, subprocess, sys, urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

REPO, PATH, REF = 'Hyper-Usual/claude-skills', 'second-brain', 'main'   # where the skill is published
HERE = Path(__file__).resolve().parent
TODAY = datetime.date.today().isoformat()


def opt(a, name, default):
    if name in a:
        i = a.index(name)
        v = a[i + 1] if i + 1 < len(a) else default
        del a[i:i + 2]
        return v
    return default


def token():
    t = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    if t:
        return t
    gh = shutil.which('gh')
    if gh:
        r = subprocess.run([gh, 'auth', 'token'], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
    return ''


def api(url, tok):
    req = urllib.request.Request(url, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'second-brain-update'})
    if tok:
        req.add_header('Authorization', f'Bearer {tok}')
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def blob_sha(p):
    data = Path(p).read_bytes()
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def remote_files(repo, path, ref, tok):
    tree = api(f'https://api.github.com/repos/{repo}/git/trees/{ref}?recursive=1', tok)
    pre = path.rstrip('/') + '/'
    return {t['path'][len(pre):]: t['sha'] for t in tree.get('tree', []) if t['type'] == 'blob' and t['path'].startswith(pre)}


def fetch(repo, path, ref, tok):
    d = api(f'https://api.github.com/repos/{repo}/contents/{path}?ref={ref}', tok)
    return base64.b64decode(d['content'])


def compare(local_root, remote, prefix, skip=()):
    """Files under prefix/ in the repo vs local_root. Returns new, changed, gone (repo-relative names)."""
    new, changed, gone = [], [], []
    names = {k[len(prefix):]: v for k, v in remote.items() if k.startswith(prefix)}
    for name, sha in sorted(names.items()):
        p = local_root / name
        if not p.is_file():
            new.append(name)
        elif blob_sha(p) != sha:
            changed.append(name)
    if local_root.is_dir():
        for p in sorted(local_root.rglob('*')):
            rel = p.relative_to(local_root).as_posix()
            if p.is_file() and rel not in names and not rel.startswith(skip) and '__pycache__' not in rel and not p.name.startswith('.DS'):
                gone.append(rel)
    return new, changed, gone


def show(title, new, changed, gone):
    if not (new or changed or gone):
        print(f'{title}: up to date')
        return False
    print(f'{title}:')
    for label, items in (('new', new), ('changed', changed), ('not in the repo', gone)):
        if items:
            print(f'  {label}: ' + ', '.join(items))
    return True


def main():
    a = sys.argv[1:]
    repo, path, ref = opt(a, '--repo', REPO), opt(a, '--path', PATH), opt(a, '--ref', REF)
    apply = '--apply' in a
    tok = token()
    try:
        remote = remote_files(repo, path, ref, tok)
    except Exception as e:
        hint = ' The repo is private: run `gh auth login`, or set GITHUB_TOKEN.' if '404' in str(e) or '401' in str(e) else ''
        print(f'could not check {repo}/{path}@{ref}: {e}.{hint}')
        sys.exit(2)
    if not remote:
        print(f'nothing at {repo}/{path}@{ref}')
        sys.exit(2)
    skill = HERE.name == 'scripts' and (HERE.parent / 'SKILL.md').is_file()
    if skill:
        root = HERE.parent
        local_v = (root / 'VERSION').read_text().strip() if (root / 'VERSION').is_file() else '?'
        try:
            latest_v = fetch(repo, f'{path}/VERSION', ref, tok).decode().strip()
        except Exception:
            latest_v = '?'
        print(f'second-brain {local_v} here; {latest_v} in {repo}')
        behind = show('skill files', *compare(root, remote, ''))
        if behind:
            print('Update it where it was installed: git pull in a clone, or replace the folder with the repo\'s, '
                  'or re-upload it in Claude under Customize > Skills.')
        sys.exit(1 if behind else 0)
    brain = HERE.parent
    new, changed, gone = compare(HERE, remote, 'scripts/', skip=('_previous',))
    gone = [g for g in gone if g.endswith('.py')]
    tools_behind = show('scripts in _tools/', new, changed, gone)
    t_new, t_changed, _ = compare(brain, remote, 'assets/templates/brain/', skip=('',))
    # only the method files: contracts, templates and the schema; brand files and memory are the brain's own
    method = lambda n: n.endswith('CONTEXT.md') or n.startswith(('_templates/', '_meta/schema.md', 'setup/questionnaire.md')) or n == 'AGENTS.md'
    t_new, t_changed = [n for n in t_new if method(n)], [n for n in t_changed if method(n) and n != 'AGENTS.md']
    tmpl_behind = show('contracts and templates (the owner decides; never changed by --apply)', t_new, t_changed, [])
    if apply and (new or changed):
        keep = HERE / '_previous' / TODAY
        keep.mkdir(parents=True, exist_ok=True)
        for name in new + changed:
            if (HERE / name).is_file():
                shutil.copy2(HERE / name, keep / name)
            (HERE / name).write_bytes(fetch(repo, f'{path}/scripts/{name}', ref, tok))
        log = brain / 'memory' / 'log' / (datetime.datetime.now().strftime('%Y-%m') + '.md')
        if log.parent.is_dir():
            with open(log, 'a', encoding='utf-8') as fh:
                fh.write(f'- {datetime.datetime.now().strftime("%Y-%m-%d %H:%M")} · update.py · scripts updated from '
                         f'{repo}: {", ".join(new + changed)} · _tools/\n')
        print(f'updated {len(new + changed)} scripts; the old ones are in _tools/_previous/{TODAY}/')
        tools_behind = False
    elif tools_behind:
        print('Run again with --apply to update the scripts.')
    sys.exit(1 if (tools_behind or tmpl_behind) else 0)


if __name__ == '__main__':
    main()
