# Résumé site

A résumé and portfolio site written as plain HTML and CSS. There is no generator and no build step:
every page is an ordinary `.html` file in `site/`, and what you see in the file is what is published.

## Preview

Open `site/index.html` in PyCharm and use the built-in preview, or the browser icons at the top right
of the editor. Every link, image and stylesheet path is relative, so the pages work from any folder
and need no server. Double-clicking `site/index.html` in the file manager works too.

Only the contact form needs the web host (it is sent by a PHP file there): in a preview it shows,
but sending a message fails.

## Where things are

| Path | What it is |
| --- | --- |
| `site/index.html` | home page |
| `site/resume/index.html` | the Résumé page (Profile style) |
| `site/resume/<section>/index.html` | Experience, Education, Skills, Projects, Showcase, Achievements, Contact |
| `site/styles/index.html` | gallery of the eight résumé styles |
| `site/admin/styles/index.html` | the same gallery with Apply theme buttons; works only through `admin.cmd` |
| `site/styles/<style>/index.html` | the Résumé page in one style: `classic`, `board`, `workspace`, `profile`, `bento`, `bento-dark`, `print`, `redline` |
| `site/resume-print/index.html` | the page `resume.pdf` is made from |
| `site/css/site.css` | the look shared by every page |
| `site/css/resume-styles/` | one stylesheet per résumé style, plus `common.css` |
| `site/js/` | the contact form and the achievement viewer |
| `site/api/contact.php` | receives the contact form on the web host and mails it |
| `site/images/`, `site/achievements/` | pictures and certificate files |
| `site/resume.pdf` | the PDF résumé |

## Changing content

Edit the HTML. Text that appears on several pages has to be changed on each of them:

- The **headline** under the name is in the header of every page, and in each style page.
- The **summary**, jobs, skills and certifications are on the Résumé page, their own section pages,
  the eight pages under `site/styles/` and the print page.

Searching the `site` folder for the old text (Ctrl+Shift+F in PyCharm) finds every copy.

To make another style the one visitors see, double-click `admin.cmd` in the project folder (or run
`node scripts/admin.mjs`). It opens `http://localhost:4500/admin/styles/` on this PC, where each
style has an **Apply theme** button. The button rewrites `site/resume/index.html` from the page under
`site/styles/`; nothing is published until you run `node scripts/deploy.mjs`. The same from the
command line: `node scripts/apply-style.mjs bento`. The admin page is never uploaded.

The Résumé page is a copy of one style page, and `npm test` fails if the two differ. So edit the
page under `site/styles/<style>/` and apply the style again, rather than editing
`site/resume/index.html` by itself.

After changing the print page, refresh the PDF: `cd site && npm run pdf` (needs Chrome or Edge;
set `PUPPETEER_EXECUTABLE_PATH` to it). The IONOS deploy also does this by itself.

## Check and publish

Needs Node 20.12 or newer. The site itself has no packages to install.

```
cd site
npm test           # every link and file path resolves, on every page
npm run build      # copies the pages to site/dist for publishing; nothing is generated
```

Tests for the helper scripts: `cd scripts && PUPPETEER_SKIP_DOWNLOAD=1 npm ci && npm test`.

## Contact form

The form on the Contact page is handled by `site/api/contact.php`, which is published with the pages
and runs on the same IONOS web hosting. It checks the message, mails it with the host's own mail
system and keeps a copy in a log file beside the site folder. There is no password to store and no
separate service to keep running. Where the mail goes is set in `ionos/.env`; see `ionos/README.md`.

Its tests (`site/tests/contact-api.test.mjs`, part of `npm test` in `site/`) run the file under PHP
with a stand-in for the mail system. They are skipped where `php` is not installed.

## Publishing

The pages and the contact form are hosted on IONOS web hosting at `raygraves.com` and published from
the PC with `node scripts/deploy.mjs`. See `ionos/README.md`. The public site does not depend on the
home server.

`scripts/publish.mjs` (a timed build from GitHub) and `scripts/preview/` (a preview of every commit
on the home network) are tools for the home server only. See `scripts/README.md`.

## Repository layout

| Path | Purpose |
| --- | --- |
| `site/` | the pages, styles, scripts, pictures, the contact form handler and their tests |
| `scripts/` | copy, publish and deploy helpers |
| `Documents/` | supporting documents |
| `ionos/` | IONOS web hosting deploy notes and files (see `ionos/README.md`) |

## History

The site was first a Django application, then an Astro site that built its pages from one
`resume.json` file and had a larger admin page. Both are in git history: commit `8a4ebf2` is the last
Django version and `5b2b123` the last Astro version. The plain HTML pages were made from the Astro
site's output. `scripts/export_from_django.py` and `scripts/verify_migration.py` are leftovers
from the Django migration and are not used by the site.

Until January 2027 the contact form was sent to a Node service on the home server
(`contact-service/`, also in git history). It now runs on the web host as `site/api/contact.php`.
