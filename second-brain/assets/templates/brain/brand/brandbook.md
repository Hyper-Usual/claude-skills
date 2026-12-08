---
type: brandbook
status: stub   # stub · draft · approved
updated:
description: Colours, fonts, image style and logo for every video.
---

# Brandbook

Colours, fonts, image style and logo for every video. The same values as data for the Video Desk are in [brand.json](brand.json).

## Colours
| Name | Hex | Role in video | From |
|---|---|---|---|

## Fonts
| Role | Family | Weight | Tracking | File |
|---|---|---|---|---|

## Image style
Summary; kind (photo, illustration, 3D, interface, mixed); traits; do; don't.

## Logo
The approved files in `brand/assets/logos/`, and when to use each.

## brand.json shape
`{name, display, accent, palette:[{name, hex, role, aka}], type:[{role, family, weight, italic, tracking, sample}], captions:[], logos:[{name, path}], rules:[{title, slug, blocks:[{p}]}], files:{guidelinesDir, assetsDir}}`, with logo and font paths under `brand/assets/`. It is written from this file in the same step, and never edited on its own.
