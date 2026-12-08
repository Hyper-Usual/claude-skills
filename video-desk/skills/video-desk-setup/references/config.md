# ~/.video-desk/config.json

Written by setup, read by the engine (`engine/vdpaths.py`) and by every editing skill.

```json
{
  "owner": "Sam",
  "library": "/Users/sam/Video Desk",
  "second_brain": "/Users/sam/Documents/Brains",
  "companies": [
    {"name": "Acme", "brand": "acme", "types": ["reels", "podcasts", "longform"], "brain": "/Users/sam/Documents/Brains/Acme"}
  ],
  "podcast_company": "Acme",
  "installed": "2026-12-08",
  "engine_package": "<git hash-object of video-desk-engine.tar.gz>"
}
```

- `library`: absolute path. Holds `To Edit/<Company>/{Reels,Podcasts,Long Form}`, `Ready/<Company>/…` (finished
  videos) and `Brands/<Company>/{Guidelines,Inspiration}`.
- `second_brain`: the folder the person pointed to (one brain or an umbrella), or `null` without the second-brain skill.
- `types`: any of `reels`, `podcasts`, `longform`.
- `brain`: that company's own brain folder (the one with `AGENTS.md` and `brand/`), or omit.
- `engine_package`: which engine package was installed; the update check compares it with the repo's.
- Write it with a heredoc via the Mac shell (`mkdir -p ~/.video-desk`), then `python3 -m json.tool` it to check.
