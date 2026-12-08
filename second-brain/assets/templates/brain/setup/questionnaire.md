# Setup questionnaire - configure the brain once

Asked once, before 01_crawl. Each answer is written where the brain reads it, so no later step asks again.

Ask with the question tool (in Claude: `AskUserQuestion`), never as text: questions 1 to 4 in one call, then 5 to 7 in a second. Give choices where the answer is one of a few:
- question 2: the person you are talking to, as the first choice
- question 3: "I'll add files now", "None yet"
- question 4: the formats, several allowed
- question 7: "Add links now", "Later"

Use a text box for the website, folder paths and the keep-out list. Questions already answered at install (name, website) are skipped.

1. **What is the brand called, and what is its website?**
   - The name replaces `{Brand}` in `AGENTS.md` and `CONTEXT.md`.
   - The website goes into the `website:` line of `brand/company.md` and into `_meta/settings.json`.
2. **Who approves?**
   - Their name goes into `_meta/settings.json` as `owner`.
   - Log lines use it, and owner facts are cited `(owner, yyyy-mm-dd)`.
3. **Which brand guideline files do you already have?** A brand book, a logo pack, a colour sheet, font files.
   - They are copied into `sources/guidelines/` and never edited there.
   - 04_brandbook reads them beside the site.
4. **Which formats do you make?** Long-form (16:9), reels and TikTok (9:16), podcasts and their clips, video ads, static ads.
   - 05_styles uses the answer.
5. **Where does this brand's footage come from, and where should finished videos go?**
   - Both go into `_meta/settings.json` as `footage_from` and `deliver_to`.
   - A video can change `deliver_to` in its own project.
6. **Which names, clients or phrases must never appear in anything made from this brain?**
   - One per line in `_meta/keep-out.txt`, listing every form of a word.
7. **Do you already have videos or ads you like for this brand?**
   - Each is added to the taste book with `python3 -I _tools/taste.py add`, tagged for this brand.

## Check

Every answer is in its file, and `python3 -I _tools/todo.py` no longer lists the questionnaire.
