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

`/admin/` is an editing page for the owner. It is static like the rest of the site: it has no
server part and is not linked from any page. It can change:

- the résumé page style (any of the eight, with previews) and the section, contact form and PDF switches;
- everything in `resume.json`, through forms built from `resume.schema.json`;
- the images and PDFs under `site/public/achievements/`, `certifications/` and `projects/` (upload only).

Saving never touches `master`. It makes one commit on a new `admin/edit-<time>` branch and opens a
pull request; the change goes live after the pull request is merged and the server publishes it.
The page checks the content the same way the build does before it lets you save.

To sign in, paste a GitHub fine-grained personal access token limited to this repository, with
read and write access to **Contents** and **Pull requests**. The token stays in the browser (for
the tab, or on the device if you tick "Remember") and is sent only to `api.github.com`. Anyone can
open the page, but it can do nothing without a token.

`/admin/styles/` is a separate, quicker page for the style alone: it commits the chosen style
straight to `master`, with its own sign-in.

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
