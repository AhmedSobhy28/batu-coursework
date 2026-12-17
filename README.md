# Coursework

Every lecture, sheet, tutorial and assignment for the term, in the order the course
runs: **course → ordered weeks → ordered files**. Files only, no dates, no grades.

Live: https://ahmedsobhy28.github.io/batu-coursework/

## What is here

| Path | What it does |
| --- | --- |
| `index.html` | The page shell: theme bootstrap (no flash), palette, timer dock, shortcuts sheet. |
| `styles.css` | Design tokens for both themes, layout, responsive rules. |
| `app.js` | All behaviour: routing, done state, progress, search, palette, timer, new-file notice. |
| `data.json` | The course data. The only thing the scheduled refresh rewrites. |
| `scripts/scrape-lms.js` | Reads the LMS (runs inside the signed-in page). |
| `scripts/merge-data.py` | Turns a raw scrape into `data.json`. |
| `scripts/pull-lms.sh` | The one command the scheduled job runs. |

No build step, no dependencies, no backend. State lives in `localStorage`.

## data.json

```jsonc
{
  "schema": 2,
  "generated": "2026-12-17T13:58:00Z",   // when the last pull ran
  "term": "2026/2027",
  "source": "batechu.com/lms",
  "counts": { "courses": 7, "weeks": 53, "files": 134 },
  "courses": [
    {
      "slug": "ccna-rs-ii",
      "code": "CCNA",
      "name": "CCNA R&S II",
      "weeks": [
        {
          "slug": "week-1-221",           // the LMS week id
          "n": 1,                          // position in the course: the order
          "title": "Week 1",
          "topic": null,                   // the lecturer's own week title, when there is one
          "files": [
            {
              "id": "f3a91c0b2d4e",        // sha1 of the URL — stable across moves
              "title": "lec 1",
              "kind": "lecture",           // lecture | sheet | tutorial | assignment
              "url": "https://batechu.com/files/materials/….pdf",
              "ext": "pdf"
            }
          ]
        }
      ]
    }
  ]
}
```

`id` is derived from the file URL, so a file keeps its done mark and its
already-seen status even if the lecturer moves it to another week.

## Refreshing the data

```bash
./scripts/pull-lms.sh              # scrape + merge → /tmp/lms-data.json
./scripts/pull-lms.sh --publish    # …and commit it to the repo
```

`pull-lms.sh` signs in to the LMS with the login stored in the vault
(`BATU LMS (batechu.com)`), reads every course, week and file through the
Inertia payload, merges it into `data.json`, and commits that file. It runs on
the agent side only.

**The password is never in this repo, never in an environment variable, never in
a GitHub Actions workflow.** The refresh is not a GitHub Action on purpose: a
public repo's workflow logs are not a safe place for a university login. The
scheduled job runs where the vault is, and the repo only ever receives the
resulting JSON.

## Reading it

- `⌘K` / `Ctrl K` — jump to any course, week or file
- `/` — filter inside the current course
- `j` `k` or `↑` `↓` — move between files; `Space` marks done; `o` opens; `f` starts a focus session on that file
- `t` — cycle auto / light / dark; `?` — the full list

The theme follows the OS until you pick one, and the pick is remembered.
