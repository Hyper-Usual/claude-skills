#!/usr/bin/env python3
"""Check a skill, a plugin, or a brain made with the second-brain skill against the latest copy in its GitHub repo.

    python3 -I update.py [--apply] [--repo OWNER/REPO] [--path FOLDER] [--ref BRANCH]

Where this file sits decides what it checks:
  a plugin (a folder above it holds .claude-plugin/plugin.json): every file of the plugin, its version in
    plugin.json, and, when ~/.video-desk/config.json records "engine_package", whether the engine package changed
  a skill (it sits in <skill>/scripts/ beside SKILL.md): every file of the skill, and its VERSION
  a brain (it sits in <brain>/_tools/): the brain's scripts against the skill's scripts/, and the contracts and
    templates that changed since the brain was made
It reads the repo's file list through GitHub's API (with `gh` when it is installed and logged in, else
GITHUB_TOKEN, else no token for a public repo) and compares each file by content.

Nothing is changed except with --apply in a brain: it replaces the changed scripts in _tools/ (the old ones go to
_tools/_previous/<date>/) and adds a log line. A skill or plugin is updated where it was installed (git pull in a
clone, or replace the folder, or re-upload it). Contracts, templates and an installed engine are listed, never
overwritten: the owner decides.
Exit code: 0 up to date, 1 updates available, 2 could not check. Standard library only.
"""
import base64, datetime, hashlib, json, os, shutil, ssl, subprocess, sys, urllib.error, urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

REPO, REF = 'Hyper-Usual/claude-skills', 'main'   # where these skills are published
HERE = Path(__file__).resolve().parent
TODAY = datetime.date.today().isoformat()


def opt(a, name, default):
    if name in a:
        i = a.index(name)
        v = a[i + 1] if i + 1 < len(a) else default
        del a[i:i + 2]
        return v
    return default


# ---------- GitHub: gh if it is there, else HTTPS, else curl ----------

def api(endpoint):
    gh = shutil.which('gh')
    if gh:
        r = subprocess.run([gh, 'api', endpoint], capture_output=True, text=True)
        if r.returncode == 0:
            return json.loads(r.stdout)
    url = 'https://api.github.com/' + endpoint
    headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'skill-update-check'}
    tok = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    if tok:
        headers['Authorization'] = f'Bearer {tok}'
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
            return json.load(r)
    except urllib.error.URLError as e:
        if not isinstance(getattr(e, 'reason', None), ssl.SSLError) or not shutil.which('curl'):
            raise
    cmd = ['curl', '-fsSL', url] + sum((['-H', f'{k}: {v}'] for k, v in headers.items()), [])
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or 'curl failed')
    return json.loads(r.stdout)


def remote_files(repo, path, ref):
    tree = api(f'repos/{repo}/git/trees/{ref}?recursive=1')
    pre = path.rstrip('/') + '/'
    return {t['path'][len(pre):]: t['sha'] for t in tree.get('tree', []) if t['type'] == 'blob' and t['path'].startswith(pre)}


def fetch(repo, path, ref):
    return base64.b64decode(api(f'repos/{repo}/contents/{path}?ref={ref}')['content'])


def blob_sha(p):
    data = Path(p).read_bytes()
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


# ---------- compare ----------

def compare(local_root, remote, prefix='', skip_gone=False):
    new, changed, gone = [], [], []
    names = {k[len(prefix):]: v for k, v in remote.items() if k.startswith(prefix)}
    for name, sha in sorted(names.items()):
        p = local_root / name
        if not p.is_file():
            new.append(name)
        elif blob_sha(p) != sha:
            changed.append(name)
    if not skip_gone and local_root.is_dir():
        for p in sorted(local_root.rglob('*')):
            rel = p.relative_to(local_root).as_posix()
            if p.is_file() and rel not in names and '__pycache__' not in rel and '/_previous/' not in '/' + rel \
                    and p.name != '.DS_Store':
                gone.append(rel)
    return new, changed, gone


def show(title, new, changed, gone=()):
    if not (new or changed or gone):
        print(f'{title}: up to date')
        return False
    print(f'{title}:')
    for label, items in (('only in the repo', new), ('different from the repo', changed), ('only here', gone)):
        if items:
            print(f'  {label}: ' + ', '.join(items))
    return True


def find_root():
    for d in [HERE] + list(HERE.parents)[:4]:
        if (d / '.claude-plugin' / 'plugin.json').is_file():
            return 'plugin', d
    if HERE.name == 'scripts' and (HERE.parent / 'SKILL.md').is_file():
        return 'skill', HERE.parent
    return 'brain', HERE.parent


def main():
    a = sys.argv[1:]
    kind, root = find_root()
    repo, ref = opt(a, '--repo', REPO), opt(a, '--ref', REF)
    path = opt(a, '--path', 'second-brain' if kind == 'brain' else root.name)
    apply = '--apply' in a
    try:
        remote = remote_files(repo, path, ref)
    except Exception as e:
        print(f'could not check {repo}/{path}@{ref}: {e}'
              + ('. The repo may be private: run `gh auth login`, or set GITHUB_TOKEN.' if '404' in str(e) else ''))
        sys.exit(2)
    if not remote:
        print(f'nothing at {repo}/{path}@{ref}')
        sys.exit(2)

    if kind == 'plugin':
        local_v = json.loads((root / '.claude-plugin' / 'plugin.json').read_text()).get('version', '?')
        try:
            latest_v = json.loads(fetch(repo, f'{path}/.claude-plugin/plugin.json', ref)).get('version', '?')
        except Exception:
            latest_v = '?'
        print(f'{root.name} {local_v} here; {latest_v} in {repo}')
        behind = show('plugin files', *compare(root, remote))
        cfg = Path.home() / '.video-desk' / 'config.json'
        pkg = next((k for k in remote if k.endswith('video-desk-engine.tar.gz')), None)
        if pkg and cfg.is_file():
            installed = json.loads(cfg.read_text()).get('engine_package')
            if not installed:
                print('engine on this Mac: no record of which package it came from (config has no "engine_package")')
            elif installed != remote[pkg]:
                print('engine on this Mac: the repo has a newer engine package. Updating an installed engine is not '
                      'automatic: it may hold local changes. Ask the owner, then follow video-desk-setup.')
                behind = True
            else:
                print('engine on this Mac: up to date with the repo')
        if behind:
            print('Update the plugin where it was installed: git pull in a clone, or replace the folder with the repo\'s.')
        sys.exit(1 if behind else 0)

    if kind == 'skill':
        local_v = (root / 'VERSION').read_text().strip() if (root / 'VERSION').is_file() else '?'
        try:
            latest_v = fetch(repo, f'{path}/VERSION', ref).decode().strip()
        except Exception:
            latest_v = '?'
        print(f'{root.name} {local_v} here; {latest_v} in {repo}')
        behind = show('skill files', *compare(root, remote))
        if behind:
            print('Update it where it was installed: git pull in a clone, or replace the folder with the repo\'s, '
                  'or re-upload it in Claude under Customize > Skills.')
        sys.exit(1 if behind else 0)

    # a brain made with the second-brain skill
    new, changed, gone = compare(HERE, remote, 'scripts/')
    gone = [g for g in gone if g.endswith('.py')]
    tools_behind = show('scripts in _tools/', new, changed, gone)
    t_new, t_changed, _ = compare(root, remote, 'assets/templates/brain/', skip_gone=True)
    method = lambda n: (n.endswith('CONTEXT.md') and n != 'CONTEXT.md') or n.startswith(('_templates/', 'setup/questionnaire.md', '_meta/schema.md'))
    tmpl_behind = show('contracts and templates (the owner decides; never changed by --apply)',
                       [n for n in t_new if method(n)], [n for n in t_changed if method(n)])
    if apply and (new or changed):
        keep = HERE / '_previous' / TODAY
        keep.mkdir(parents=True, exist_ok=True)
        for name in new + changed:
            if (HERE / name).is_file():
                shutil.copy2(HERE / name, keep / name)
            (HERE / name).write_bytes(fetch(repo, f'{path}/scripts/{name}', ref))
        log = root / 'memory' / 'log' / (datetime.datetime.now().strftime('%Y-%m') + '.md')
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
