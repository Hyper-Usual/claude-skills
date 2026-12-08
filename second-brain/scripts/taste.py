#!/usr/bin/env python3
"""The taste book: videos and ads the owner likes, tagged by brand, each studied so a style can be written from it.

Run from the folder that holds _tools/ (a brain, or the umbrella):
    python3 -I _tools/taste.py add LINK|FILE [--format F] [--brand B,B|any] [--likes a,b] [--note "..."] [--cookies BROWSER] [--no-study]
    python3 -I _tools/taste.py study [--cookies BROWSER] [--retry]
    python3 -I _tools/taste.py list [--brand B] [--format F] [--out FILE]
    python3 -I _tools/taste.py tag ID [--brand B,B|any] [--likes a,b] [--format F]
    python3 -I _tools/taste.py note ID "what I like"
    python3 -I _tools/taste.py remove ID
    python3 -I _tools/taste.py index
Every command also takes --book PATH, the taste book folder. Without it the script uses the taste book beside the
brands when this folder is a brain inside an umbrella, the umbrella's own when run from the umbrella, and otherwise
taste/ in this folder.

add      makes an item: <format>/<id>-<slug>/notes.md (frontmatter: id, format, brands, likes, source, added, status;
         What I like, in the owner's words). A file is copied in (the original is never moved); a link is downloaded
         by study. The id comes from the link or the file's bytes, so the same thing is never added twice: adding it
         again updates its brands, likes and note. Then it studies the item unless --no-study.
study    takes in inbox/<format>/* (each file becomes an item for any brand, and leaves the inbox), downloads queued
         links (yt-dlp; a direct image link with plain HTTP), and studies every item not studied yet:
         videos: length, shape, shots (ffmpeg scene detection, first 10 minutes), cuts per minute, average shot,
         first cut, sheet.jpg (a frame from every shot, up to 48) and hook.jpg (the first 6 s every 0.5 s);
         a transcript.txt beside the media adds words per second. Images: size, shape, main colours, preview.jpg.
         A link that fails keeps status: failed with the reason (--cookies chrome for a login; --retry tries again).
list     the items for a brand (its own and "any") and a format, with their numbers, likes and frame sheets.
         --out writes it as markdown (setup/05_styles/output/taste-<format>.md) with links that resolve from there.
tag, note, remove (moves the item to _removed/), index (rewrites _index.md and index.json from the notes).
The notes are the source of truth; _index.md and index.json are generated. Standard library, ffmpeg and ffprobe;
yt-dlp for links. Downloads are for studying only: never published or reused in an edit.
"""
import datetime, hashlib, json, os, re, shutil, subprocess, sys, tempfile, urllib.parse, urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
FORMATS = {'short-form': 'Short-form video', 'long-form': 'Long-form video', 'ads-video': 'Video ad', 'ads-static': 'Static ad'}
LIKES = {'look': 'the look and colours', 'captions': 'the captions', 'effects': 'the effects and transitions',
         'graphics': 'the graphics', 'hook': 'the hook', 'pacing': 'the pacing and cuts', 'sound': 'the music and sound',
         'copy': 'the copy and headline', 'layout': 'the layout and type', 'angle': 'the angle and offer',
         'product': 'how the product is shown', 'cta': 'the call to action'}
VIDEO = ('.mp4', '.mov', '.m4v', '.webm', '.mkv')
IMAGE = ('.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic')
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
TODAY = datetime.date.today().isoformat()
MAX_SHOTS = 48


def say(*a):
    print(*a, flush=True)


def opt(args, name, default=''):
    if name in args:
        i = args.index(name)
        if i + 1 < len(args):
            v = args[i + 1]
            del args[i:i + 2]
            return v
        del args[i]
    return default


def flag(args, name):
    if name in args:
        args.remove(name)
        return True
    return False


def slugify(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40] or 'item'


def taglist(s, words=False):
    """Brands are split on commas ("Acme Coffee, Other" -> acme-coffee, other); likes on commas and spaces."""
    out = [slugify(x) for x in re.split(r'[,\s]+' if words else r',', s or '') if x.strip()]
    return list(dict.fromkeys(out))


# ---------- where the taste book is ----------

def find_book(given=''):
    if given:
        return Path(given).resolve()
    if (ROOT.parent / 'AGENTS.md').is_file() and (ROOT.parent / 'taste').is_dir() and (ROOT / 'setup').is_dir():
        return ROOT.parent / 'taste'   # a brain inside an umbrella: the shared book
    return ROOT / 'taste'


# ---------- notes: a small frontmatter reader and writer ----------

def split(text):
    if text.startswith('---'):
        end = text.find('\n---', 3)
        if end != -1:
            return text[3:end], text[end + 4:].lstrip('\n')
    return '', text


def parse_front(front):
    d = {}
    for line in front.splitlines():
        m = re.match(r'^([A-Za-z_]+):[ \t]*(.*)$', line)
        if not m:
            continue
        k, v = m.group(1), m.group(2).strip()
        if v.startswith('[') and v.endswith(']'):
            d[k] = [x.strip().strip('"\'') for x in v[1:-1].split(',') if x.strip()]
        else:
            if len(v) > 1 and v[0] == v[-1] and v[0] in '"\'':
                v = json.loads(v) if v[0] == '"' else v[1:-1]
            d[k] = v
    return d


ORDER = ['type', 'id', 'title', 'format', 'brands', 'likes', 'source', 'media', 'added', 'status', 'error', 'description']


def dump_front(d):
    lines = []
    for k in ORDER + [k for k in d if k not in ORDER]:
        if k not in d:
            continue
        v = d[k]
        if isinstance(v, list):
            lines.append(f'{k}: [{", ".join(v)}]')
        else:
            v = str(v)
            quote = ':' in v or '#' in v or v[:1] in '[{"' or v[:1] == "'"
            lines.append(k + ': ' + (json.dumps(v, ensure_ascii=False) if quote else v))
    return '---\n' + '\n'.join(lines) + '\n---\n'


class Item:
    def __init__(self, folder):
        self.dir = Path(folder)
        self.path = self.dir / 'notes.md'
        front, self.body = split(self.path.read_text(encoding='utf-8')) if self.path.is_file() else ('', '')
        self.f = parse_front(front)

    @property
    def id(self):
        return self.f.get('id', '')

    def media(self):
        m = self.f.get('media', '')
        if m and (self.dir / m).is_file():
            return self.dir / m
        for p in sorted(self.dir.iterdir()) if self.dir.is_dir() else []:
            if p.stem in ('video', 'image') and p.suffix.lower() in VIDEO + IMAGE:
                return p
        return None

    def study(self):
        p = self.dir / 'study.json'
        return json.loads(p.read_text(encoding='utf-8')) if p.is_file() else {}

    def section(self, title):
        m = re.search(rf'^## {re.escape(title)}\s*$(.*?)(?=^## |\Z)', self.body, re.M | re.S)
        return m.group(1).strip() if m else ''

    def set_section(self, title, text):
        block = f'## {title}\n\n{text.strip()}\n\n'
        if re.search(rf'^## {re.escape(title)}\s*$', self.body, re.M):
            self.body = re.sub(rf'^## {re.escape(title)}\s*$.*?(?=^## |\Z)', lambda _: block, self.body, flags=re.M | re.S)
        else:
            self.body = self.body.rstrip() + '\n\n' + block

    def save(self):
        self.dir.mkdir(parents=True, exist_ok=True)
        self.path.write_text(dump_front(self.f) + '\n' + self.body.strip() + '\n', encoding='utf-8', newline='\n')


def items(book):
    out = []
    for fmt in FORMATS:
        d = book / fmt
        if d.is_dir():
            out += [Item(p) for p in sorted(d.iterdir()) if (p / 'notes.md').is_file()]
    return out


def find(book, ident):
    hit = [i for i in items(book) if i.id == ident or i.dir.name.startswith(ident + '-')]
    if not hit:
        sys.exit(f'FAIL no item {ident} in {book}')
    return hit[0]


def likes_text(f):
    lines = [f'- {LIKES.get(x, x).capitalize()}' for x in f.get('likes', [])]
    return lines


def write_likes(it, note=None):
    keep = [l for l in it.section('What I like').splitlines() if l.strip().startswith('- In their words:')]
    if note is not None:
        keep = [f'- In their words: "{note}"'] if note else []
    lines = likes_text(it.f) + keep
    it.set_section('What I like', '\n'.join(lines) if lines else '- (not said yet)')


# ---------- add ----------

def source_id(src):
    if re.match(r'https?://', src):
        u = urllib.parse.urlsplit(src.strip())
        key = (re.sub(r'^www\.', '', u.netloc.lower()) + u.path.rstrip('/')).lower()
        if 'youtube.com' in u.netloc and 'v=' in u.query:
            key += '?' + [q for q in u.query.split('&') if q.startswith('v=')][0]
        return hashlib.sha1(key.encode()).hexdigest()[:8], key
    h = hashlib.sha1()
    with open(src, 'rb') as fh:
        h.update(fh.read(4 << 20))
    h.update(str(os.path.getsize(src)).encode())
    return h.hexdigest()[:8], Path(src).name


def guess_format(src):
    ext = Path(urllib.parse.urlsplit(src).path).suffix.lower()
    return 'ads-static' if ext in IMAGE else 'short-form'


def add(book, src, fmt='', brands='', likes='', note='', cookies='', study_now=True, quiet=False):
    is_url = bool(re.match(r'https?://', src))
    if not is_url and not os.path.isfile(src):
        sys.exit(f'FAIL no such file: {src}')
    fmt = fmt or guess_format(src)
    if fmt not in FORMATS:
        sys.exit(f'FAIL format must be one of: {", ".join(FORMATS)}')
    ident, key = source_id(src)
    existing = [i for i in items(book) if i.id == ident]
    if existing:
        it = existing[0]
        if brands:
            it.f['brands'] = taglist(brands)
        if likes:
            it.f['likes'] = [x for x in taglist(likes, True) if x in LIKES]
        write_likes(it, note if note else None)
        it.save()
        say(f'already in the taste book: {it.id} ({it.dir.relative_to(book).as_posix()}); tags and note updated')
        index(book)
        return it
    host = key.split('/')[0].split('.')
    name = ((host[-2] if len(host) > 1 else host[0]) + '-' + key.rstrip('/').split('/')[-1]) if is_url else Path(src).stem
    folder = book / fmt / f'{ident}-{slugify(name)}'
    it = Item(folder)
    title = (f'{key.split("/")[0]}: {key.rstrip("/").split("/")[-1]}' if is_url else Path(src).name)
    bad = [x for x in taglist(likes, True) if x not in LIKES]
    if bad:
        say(f'  ignored likes not in the list: {", ".join(bad)} (use: {", ".join(LIKES)})')
    it.f = {'type': 'taste', 'id': ident, 'title': title, 'format': fmt, 'brands': taglist(brands) or ['any'],
            'likes': [x for x in taglist(likes, True) if x in LIKES], 'source': src if is_url else Path(src).name,
            'added': TODAY, 'status': 'queued', 'description': f'{FORMATS[fmt]} the owner likes'}
    it.body = f'# {title}\n\n'
    write_likes(it, note)
    it.set_section('Study', 'Not studied yet: run `python3 -I _tools/taste.py study`.')
    folder.mkdir(parents=True, exist_ok=True)
    if not is_url:
        ext = Path(src).suffix.lower()
        dst = folder / (('video' if ext in VIDEO else 'image') + ext)
        shutil.copy2(src, dst)
        it.f['media'] = dst.name
    it.save()
    if not quiet:
        say(f'added {ident}: {folder.relative_to(book).as_posix()}')
    if study_now:
        study_item(it, cookies)
    index(book)
    return it


# ---------- download and study ----------

def download(it, cookies=''):
    url = it.f.get('source', '')
    path = urllib.parse.urlsplit(url).path.lower()
    if path.endswith(IMAGE + VIDEO):
        ext = Path(path).suffix
        dst = it.dir / (('image' if ext in IMAGE else 'video') + ext)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r, open(dst, 'wb') as fh:
                shutil.copyfileobj(r, fh)
            return dst, ''
        except Exception as e:
            return None, f'could not download: {e}'
    ytdlp = shutil.which('yt-dlp')
    if not ytdlp:
        return None, 'yt-dlp is needed for links (brew install yt-dlp)'
    cmd = [ytdlp, '--no-playlist', '--no-progress', '--restrict-filenames', '--max-filesize', '400M',
           '-S', 'res:1080,ext:mp4:m4a', '--merge-output-format', 'mp4',
           '-o', str(it.dir / 'video.%(ext)s'), '--print', 'after_move:filepath']
    if cookies:
        cmd += ['--cookies-from-browser', cookies]
    try:
        r = subprocess.run(cmd + [url], capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return None, 'the download took over 10 minutes'
    got = next((l.strip() for l in reversed(r.stdout.splitlines()) if l.strip() and os.path.exists(l.strip())), '')
    if r.returncode == 0 and got:
        p = Path(got)
        if p.suffix.lower() in IMAGE:
            p = p.rename(it.dir / ('image' + p.suffix.lower()))
        return p, ''
    err = next((l for l in reversed(r.stderr.splitlines()) if 'ERROR' in l), r.stderr.strip()[-200:] or 'no file')
    hint = (' Try --cookies chrome (or safari): the site wants a login, or save the file and add it.'
            if re.search(r'login|cookies|private|rate|empty media', err, re.I) else '')
    return None, err[:240] + hint


def ffprobe(p):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries',
                        'format=duration:stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate',
                        '-of', 'json', str(p)], capture_output=True, text=True)
    info = json.loads(r.stdout or '{}')
    dur = float((info.get('format') or {}).get('duration') or 0)
    for s in info.get('streams', []):
        if s.get('codec_type') == 'video' and s.get('width'):
            w, h = s['width'], s['height']
            rot = (s.get('tags') or {}).get('rotate') or next((x.get('rotation') for x in s.get('side_data_list', []) if 'rotation' in x), 0)
            if abs(int(float(rot or 0))) in (90, 270):
                w, h = h, w
            return dur, w, h
    return dur, 0, 0


def shape(w, h):
    if not w or not h:
        return '?'
    for name, v in (('9:16', 9 / 16), ('4:5', 0.8), ('2:3', 2 / 3), ('3:4', 0.75), ('1:1', 1.0), ('4:3', 4 / 3), ('16:9', 16 / 9), ('1.91:1', 1.91)):
        if abs(w / h - v) < 0.03:
            return name
    return f'{w}x{h}'


def grab(src, t, dst, width=360):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', str(src), '-frames:v', '1',
                    '-vf', f'scale={width}:-2', '-q:v', '4', str(dst)], capture_output=True)
    return dst.is_file()


def tile(frames, dst, cols, labels=None):
    """Tile frame files into one jpg; labels (one per frame) are drawn when ffmpeg has drawtext."""
    if not frames:
        return False
    tmp = Path(tempfile.mkdtemp(prefix='taste-'))
    try:
        for i, f in enumerate(frames):
            shutil.copy(f, tmp / f'{i:03d}.jpg')
        cols = max(1, min(cols, len(frames)))
        rows = (len(frames) + cols - 1) // cols
        base = ['ffmpeg', '-v', 'error', '-y', '-framerate', '1', '-i', str(tmp / '%03d.jpg')]
        for with_text in ((True, False) if labels else (False,)):
            vf = 'scale=360:-2'
            if with_text:
                parts = []
                for i, lab in enumerate(labels):
                    safe = re.sub(r"[^0-9A-Za-z .:s/+-]", '', lab).replace(':', r'\:')
                    parts.append(f"drawtext=text='{safe}':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:enable='eq(n,{i})'")
                vf += ',' + ','.join(parts)
            vf += f',tile={cols}x{rows}:padding=4:color=white'
            r = subprocess.run(base + ['-vf', vf, '-frames:v', '1', '-q:v', '4', str(dst)], capture_output=True, text=True)
            if r.returncode == 0 and dst.is_file():
                return True
        return False
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def study_video(it, p):
    dur, w, h = ffprobe(p)
    span = min(dur, 600) if dur else 600
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-t', f'{span:.2f}', '-i', str(p), '-an', '-vf',
                        "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], capture_output=True, text=True)
    cuts = sorted(float(x) for x in re.findall(r'pts_time:([\d.]+)', r.stderr) if float(x) > 0.05)
    bounds = [0.0] + cuts + [span]
    shots = [(bounds[i], bounds[i + 1]) for i in range(len(bounds) - 1) if bounds[i + 1] - bounds[i] > 0.04]
    tmp = Path(tempfile.mkdtemp(prefix='taste-'))
    try:
        pick = shots if len(shots) <= MAX_SHOTS else [shots[round(i * (len(shots) - 1) / (MAX_SHOTS - 1))] for i in range(MAX_SHOTS)]
        frames, labels = [], []
        for i, (a, b) in enumerate(pick):
            f = tmp / f's{i:03d}.jpg'
            if grab(p, a + min(0.4, (b - a) / 2), f):
                frames.append(f)
                labels.append(f'{int(a // 60)}:{a % 60:04.1f}  {b - a:.1f}s')
        cols = 8 if h and w and h > w else 6
        tile(frames, it.dir / 'sheet.jpg', cols, labels)
        hook = []
        for i, t in enumerate(x * 0.5 for x in range(12)):
            f = tmp / f'h{i:03d}.jpg'
            if t < (dur or 6) and grab(p, t, f):
                hook.append(f)
        tile(hook, it.dir / 'hook.jpg', 6, [f'{0.5 * i:.1f}s' for i in range(len(hook))])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    s = {'kind': 'video', 'file': p.name, 'duration': round(dur, 2), 'width': w, 'height': h, 'shape': shape(w, h),
         'measured_s': round(span, 1), 'shots': len(shots), 'cuts_per_min': round(len(cuts) / span * 60, 1) if span else 0,
         'avg_shot': round(span / max(len(shots), 1), 2), 'first_cut': round(cuts[0], 2) if cuts else None,
         'shot_starts': [round(a, 2) for a, _ in shots][:400], 'studied': TODAY}
    tr = it.dir / 'transcript.txt'
    if tr.is_file():
        words = tr.read_text(encoding='utf-8', errors='replace').split()
        s.update({'words': len(words), 'words_per_sec': round(len(words) / dur, 2) if dur else 0,
                  'opening_words': ' '.join(words[:25])})
    return s


def study_image(it, p):
    _, w, h = ffprobe(p)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(p), '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4',
                    str(it.dir / 'preview.jpg')], capture_output=True)
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-frames:v', '1', '-vf', 'scale=48:48', '-f', 'rawvideo',
                        '-pix_fmt', 'rgb24', '-'], capture_output=True)
    counts = {}
    px = r.stdout
    for i in range(0, len(px) - 2, 3):
        key = (px[i] // 32 * 32 + 16, px[i + 1] // 32 * 32 + 16, px[i + 2] // 32 * 32 + 16)
        counts[key] = counts.get(key, 0) + 1
    total = max(sum(counts.values()), 1)
    colours = [{'hex': '#%02X%02X%02X' % k, 'share': round(c / total, 2)}
               for k, c in sorted(counts.items(), key=lambda x: -x[1])[:6]]
    return {'kind': 'image', 'file': p.name, 'width': w, 'height': h, 'shape': shape(w, h), 'colours': colours, 'studied': TODAY}


def study_text(s):
    if s.get('kind') == 'video':
        m, sec = divmod(int(round(s.get('duration') or 0)), 60)
        lines = [f'- {m}:{sec:02d} long, {s["shape"]}, {s["shots"]} shots, {s["avg_shot"]} s per shot, {s["cuts_per_min"]} cuts per minute'
                 + (f', first cut at {s["first_cut"]} s' if s.get('first_cut') is not None else ', no cut')]
        if s.get('words'):
            lines.append(f'- {s["words_per_sec"]} words per second; opens with: "{s["opening_words"]}"')
        lines.append('- `sheet.jpg`: a frame from every shot (start time, shot length) · `hook.jpg`: the first 6 s, every 0.5 s')
    else:
        lines = [f'- {s["width"]}x{s["height"]}, {s["shape"]}',
                 '- Main colours: ' + ', '.join(f'{c["hex"]} ({int(c["share"] * 100)}%)' for c in s.get('colours', [])),
                 '- `preview.jpg`: a smaller copy']
    lines.append(f'- Studied {s.get("studied", TODAY)}. Numbers are measured; what to copy is in What I like.')
    return '\n'.join(lines)


def study_item(it, cookies=''):
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):
        sys.exit('FAIL ffmpeg and ffprobe are needed (brew install ffmpeg)')
    p = it.media()
    if p is None and re.match(r'https?://', it.f.get('source', '')):
        say(f'downloading {it.id}: {it.f["source"][:80]}')
        p, err = download(it, cookies)
        if p is None:
            it.f['status'], it.f['error'] = 'failed', err
            it.set_section('Study', f'Not studied: {err}')
            it.save()
            say(f'  failed: {err[:160]}')
            return False
    if p is None:
        it.f['status'], it.f['error'] = 'failed', 'no media file in the item folder'
        it.save()
        return False
    it.f['media'] = p.name
    say(f'studying {it.id} ({p.name})')
    s = study_video(it, p) if p.suffix.lower() in VIDEO else study_image(it, p)
    (it.dir / 'study.json').write_text(json.dumps(s, indent=1), encoding='utf-8')
    it.f['status'] = 'ready'
    it.f.pop('error', None)
    it.set_section('Study', study_text(s))
    it.save()
    return True


def study(book, cookies='', retry=False):
    for fmt in FORMATS:
        inbox = book / 'inbox' / fmt
        for f in sorted(inbox.iterdir()) if inbox.is_dir() else []:
            if f.is_file() and f.suffix.lower() in VIDEO + IMAGE and not f.name.startswith('.'):
                it = add(book, str(f), fmt=fmt, study_now=False)
                if (it.dir / f'{it.f.get("media", "")}').is_file():
                    f.unlink()   # copied into its item: the inbox is only a drop zone
    todo = [i for i in items(book) if i.f.get('status') == 'queued' or (retry and i.f.get('status') == 'failed')]
    ok = sum(1 for i in todo if study_item(i, cookies))
    index(book)
    say(f'DONE {ok} of {len(todo)} items studied' if todo else 'nothing to study')


# ---------- list, tag, note, remove, index ----------

def matches(it, brand, fmt):
    b = it.f.get('brands', ['any'])
    return (not brand or slugify(brand) in b or 'any' in b) and (not fmt or it.f.get('format') == fmt)


def listing(book, brand='', fmt='', out=''):
    sel = [i for i in items(book) if matches(i, brand, fmt)]
    base = Path(out).resolve().parent if out else Path.cwd()
    rel = lambda p: os.path.relpath(p, base).replace(os.sep, '/')
    L = [f'<!-- generated by _tools/taste.py list; do not edit -->',
         f'# Taste items{" for " + brand if brand else ""}{", " + fmt if fmt else ""}', '',
         f'{len(sel)} items, from the taste book in `{rel(book)}`. Copy what the owner likes, not everything in a reference.', '']
    for it in sel:
        s = it.study()
        L.append(f'## {it.id}: {it.f.get("title", "")}')
        L.append('')
        L.append(f'- Format: {it.f.get("format")} · for: {", ".join(it.f.get("brands", []))} · status: {it.f.get("status")}'
                 + (f' ({it.f.get("error")})' if it.f.get('error') else ''))
        L.append(f'- Notes: [{rel(it.path)}]({urllib.parse.quote(rel(it.path))})')
        likes = it.section('What I like')
        if likes:
            L += ['- The owner likes:'] + ['  ' + l for l in likes.splitlines() if l.strip()]
        if s:
            L += ['- Measured:'] + ['  ' + l for l in study_text(s).splitlines()]
        for pic in ('sheet.jpg', 'hook.jpg', 'preview.jpg'):
            if (it.dir / pic).is_file():
                L.append(f'- {pic}: [{rel(it.dir / pic)}]({urllib.parse.quote(rel(it.dir / pic))})')
        L.append('')
    text = '\n'.join(L).rstrip() + '\n'
    if out:
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        Path(out).write_text(text, encoding='utf-8', newline='\n')
        say(f'wrote {out}: {len(sel)} items')
    else:
        print(text)


def tag(book, ident, brands='', likes='', fmt=''):
    it = find(book, ident)
    if brands:
        it.f['brands'] = taglist(brands) or ['any']
    if likes:
        it.f['likes'] = [x for x in taglist(likes, True) if x in LIKES]
        write_likes(it)
    if fmt and fmt != it.f.get('format'):
        if fmt not in FORMATS:
            sys.exit(f'FAIL format must be one of: {", ".join(FORMATS)}')
        dst = book / fmt / it.dir.name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(it.dir), str(dst))
        it = Item(dst)
        it.f['format'] = fmt
    it.save()
    index(book)
    say(f'tagged {it.id}: {", ".join(it.f.get("brands", []))} · {", ".join(it.f.get("likes", []))} · {it.f.get("format")}')


def note(book, ident, text):
    it = find(book, ident)
    write_likes(it, text)
    it.save()
    index(book)
    say(f'note saved on {it.id}')


def remove(book, ident):
    it = find(book, ident)
    dst = book / '_removed' / it.dir.name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(it.dir), str(dst))
    index(book)
    say(f'moved {ident} to _removed/ (kept, not used)')


def index(book):
    rows, by = [], {}
    for it in items(book):
        s = it.study()
        rel = it.dir.relative_to(book).as_posix()
        m = it.f.get('media', '')
        rec = {'id': it.id, 'format': it.f.get('format'), 'dir': rel, 'file': f'{rel}/{m}' if m else '',
               'kind': s.get('kind', 'image' if Path(m).suffix.lower() in IMAGE else 'video'),
               'title': it.f.get('title', ''), 'brands': it.f.get('brands', []), 'likes': it.f.get('likes', []),
               'note': (re.search(r'In their words: "(.*)"', it.section('What I like')) or [None, ''])[1],
               'source': it.f.get('source', ''), 'added': it.f.get('added', ''), 'status': it.f.get('status', ''),
               'error': it.f.get('error', ''), 'w': s.get('width'), 'h': s.get('height'), 'shape': s.get('shape'),
               'duration': s.get('duration'), 'cuts_per_min': s.get('cuts_per_min'), 'avg_shot': s.get('avg_shot')}
        rows.append(rec)
        by.setdefault(rec['format'], []).append(rec)
    book.mkdir(parents=True, exist_ok=True)
    (book / 'index.json').write_text(json.dumps({'items': rows, 'updated': datetime.datetime.now().isoformat(timespec='seconds')},
                                                indent=1, ensure_ascii=False), encoding='utf-8')
    L = ['<!-- generated by _tools/taste.py; do not edit -->', '# Taste book', '',
         f'{len(rows)} items. How to use it: [CONTEXT.md](CONTEXT.md).', '']
    for fmt, label in FORMATS.items():
        group = by.get(fmt, [])
        L += [f'## {label} ({len(group)})', '']
        if not group:
            L += ['Nothing yet.', '']
            continue
        for r in group:
            nums = (f' · {r["shape"]}' if r.get('shape') else '') + (f', {r["cuts_per_min"]} cuts/min' if r.get('cuts_per_min') is not None else '')
            L.append(f'- [{r["title"]}]({urllib.parse.quote(r["dir"])}/notes.md) `{r["id"]}` · for {", ".join(r["brands"]) or "any"}'
                     f' · likes: {", ".join(r["likes"]) or "-"}{nums}' + ('' if r['status'] == 'ready' else f' · {r["status"]}'))
            if r['note']:
                L.append(f'  - "{r["note"]}"')
        L.append('')
    (book / '_index.md').write_text('\n'.join(L).rstrip() + '\n', encoding='utf-8', newline='\n')


def main():
    a = sys.argv[1:]
    book = find_book(opt(a, '--book'))
    if not a:
        sys.exit(__doc__)
    cmd = a.pop(0)
    cookies = opt(a, '--cookies')
    if cmd == 'add':
        fmt, brands, likes, text = opt(a, '--format'), opt(a, '--brand'), opt(a, '--likes'), opt(a, '--note')
        no_study = flag(a, '--no-study')
        if not a:
            sys.exit('FAIL add needs a link or a file')
        add(book, a[0], fmt, brands, likes, text, cookies, not no_study)
    elif cmd == 'study':
        study(book, cookies, flag(a, '--retry'))
    elif cmd == 'list':
        listing(book, opt(a, '--brand'), opt(a, '--format'), opt(a, '--out'))
    elif cmd == 'tag' and a:
        ident = a.pop(0)
        tag(book, ident, opt(a, '--brand'), opt(a, '--likes'), opt(a, '--format'))
    elif cmd == 'note' and len(a) >= 2:
        note(book, a[0], a[1])
    elif cmd == 'remove' and a:
        remove(book, a[0])
    elif cmd == 'index':
        index(book)
        say(f'wrote {book.name}/_index.md and index.json: {len(items(book))} items')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
