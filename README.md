# Résumé site

A static résumé site built with [Astro](https://astro.build). It builds to plain HTML plus a
`resume.pdf`, with no database and no server-side code on the page itself.

## Where the content lives

- `site/src/content/resume.json`: all résumé text and data.
- `site/src/content/resume.schema.json`: the schema the build checks `resume.json` against.
- `site/public/achievements/`, `site/public/certifications/`, `site/public/projects/`: files
  (images, PDFs) the content points to.

Change content by editing `resume.json` (and adding files under `site/public/`), not the page code.
The assistant Seven edits `resume.json` through pull requests; nothing goes live until a pull
request is merged.

## Build and test

Needs Node 20.12 or newer.

```
cd scripts && PUPPETEER_SKIP_DOWNLOAD=1 npm ci
cd ../site && npm ci
npm run build      # validates content, builds site/dist, writes dist/resume.pdf
npm test
```

The PDF step needs a Chrome, Chromium or Edge binary: set `PUPPETEER_EXECUTABLE_PATH` to it
before `npm run build`. Tests for the helper scripts: `cd scripts && npm test`.

## Admin page

The admin page is private: it runs on the owner's PC only, has no sign-in, and is never uploaded to
raygraves.com. Double-click `admin.cmd` (or run `node scripts/admin.mjs`) and leave its window open.
It needs the one-time setup in `ionos/README.md` ("Deploy from your PC"), plus `npm ci` in `site`.

- `http://localhost:4500/admin/styles/` shows all eight résumé styles. **Set as site style** publishes one.
- `http://localhost:4500/admin/` edits everything in `resume.json`, switches sections, the contact form
  and the PDF links on or off, and uploads images and PDFs. **Save and publish** publishes the edits.

Both write the change to this copy of the repository, run `scripts/deploy-ionos.mjs`, then commit the
change to `master` and push it. If the build or upload fails, the files are put back as they were. On a
branch other than `master` the change is published but not committed, and the page says so. Only this PC
can reach the page: it listens on `127.0.0.1` and refuses calls from other websites.

The home server's copy of the site also has `/admin/`, built from the same files. There it asks for a
fine-grained GitHub token (**Contents** and **Pull requests**, read and write) and works through GitHub.
Those changes reach raygraves.com the next time it is published from the PC.

The repository and branch it works on are set in `site/src/lib/admin/config.mjs`. Reading the
messages sent through the contact form is not part of this page: they are in the contact service's
log on the server, which a static page cannot reach.

## Contact service

The contact form is handled by a small separate Node service in `contact-service/`.
See `contact-service/README.md` for settings and how to run it. Its secrets live in
`contact-service/.env`, which is never committed (`contact-service/.env.example` shows the names).

## Publishing

The server builds from GitHub every 5 minutes with `scripts/publish.mjs` and only switches the
live site to a build that succeeded. See `scripts/README.md`.

To host the pages on IONOS web hosting, a GitHub Action builds and uploads them on every push to
`master`; the contact form keeps using the home server's contact service. See `ionos/README.md`.

## Repository layout

| Path | Purpose |
| --- | --- |
| `site/` | the Astro site, content and its tests |
| `scripts/` | build, validate and publish helpers, plus one-time migration tools |
| `contact-service/` | contact form backend |
| `Documents/` | supporting documents |
| `ionos/` | IONOS web hosting deploy notes and files (see `ionos/README.md`) |

## History

This site replaced an earlier Django application. The Django code and templates are still in
git history: check out commit `8a4ebf2`
(the parent of the removal commit) to see the old version. `scripts/export_from_django.py` and
`scripts/verify_migration.py` are the tools used for that migration.
