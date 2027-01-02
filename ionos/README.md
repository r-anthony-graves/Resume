# Hosting on IONOS web hosting

The pages run on an IONOS **Web Hosting** plan on `raygraves.com` as plain files. The only PHP is
`site/api/contact.php`, which receives the contact form.
There are two ways to publish them; use one:

- **From your PC (current choice):** `node scripts/deploy-ionos.mjs` builds the site and uploads it,
  with the IONOS login kept in `ionos/.env`. See "Deploy from your PC" below.
- **From GitHub:** `.github/workflows/deploy-ionos.yml` builds and uploads on every push to `master`,
  with the login in GitHub secrets. It stays off until the `IONOS_SFTP_HOST` repository variable is set.

## Deploy from your PC

1. Install the helper packages once: `cd scripts` then `npm ci` (set `PUPPETEER_SKIP_DOWNLOAD=1` first,
   as in the main README).
2. Copy `ionos/.env.example` to `ionos/.env` and put your SFTP password in it. `ionos/.env` is ignored
   by git, so it never gets committed.
3. Run `node scripts/deploy-ionos.mjs --skip-build --dry-run` once. The first time, it stops and prints
   the server's key fingerprint with a line `IONOS_SSH_FINGERPRINT=SHA256:...`: paste that line into
   `ionos/.env`. From then on it refuses to upload if the server's key ever changes.
4. Publish with `node scripts/deploy-ionos.mjs` (builds, then uploads). `--skip-build` uploads the
   existing `site/dist`; `--dry-run` only shows what would change.

### One command, for a person or an assistant

After steps 2 and 3 above have been done once on a computer, this publishes with no questions asked:

```
node scripts/deploy.mjs
```

It switches nothing and edits nothing: it gets the latest `master` (and stops if this folder is on
another branch or has changed files), installs packages when they are missing or the lock file
changed, finds Chrome or Edge by itself, then builds and uploads. `--dry-run` uploads nothing;
`--no-pull` publishes the files as they are. The last line it prints is always `DEPLOY OK: ...` or
`DEPLOY FAILED: ...` with the reason, and the exit code is 0 only when it worked, so an assistant
such as Seven can run it and report that line.

The upload makes the remote `site` folder match `site/dist`: files the build no longer has are removed.
The "build" only copies the pages in `site/` to `site/dist`; nothing is generated except `resume.pdf`,
which is made again from the print page when Chrome or Edge is found (on Windows it finds an installed one
by itself, or set `PUPPETEER_EXECUTABLE_PATH`). Without a browser the committed `site/resume.pdf` is used.

| File | Goes to | Purpose |
| --- | --- | --- |
| `htaccess` | `<dir>/site/.htaccess` | no folder listings, safe headers, caching rules |

`<dir>` is `/resume` unless the `IONOS_REMOTE_DIR` variable says otherwise.

## Contact form

The Contact page posts to `api/contact.php`, uploaded with the pages. It only answers requests that
come from the site's own pages, checks every field again, allows 5 messages an hour from one address,
and sends the message with PHP's `mail()` through the IONOS mail system. The visitor's address is the
Reply-To, so answering the mail answers the visitor.

Settings, both optional, in `ionos/.env` (or as repository variables for the GitHub deploy):

| Name | Meaning | Without it |
| --- | --- | --- |
| `CONTACT_MAIL_TO` | where the messages are delivered; any address | the address published on the site |
| `CONTACT_MAIL_FROM` | the sender; must be an address at a domain of this IONOS contract, because IONOS sends web-form mail from no other sender | the address published on the site |

The build turns them into `api/contact-config.php` in the uploaded copy (never in git; `.htaccess`
refuses to serve it). They take effect at the next deploy; `--skip-build` uploads the copy as it was
last built.

On the host, the script creates `<dir>/contact-data/` beside the site folder the first time a message
arrives. It holds `contacts.jsonl` (every valid message, with `"mailed": false` if the mail system
refused it) and `rate.json` (the 5-an-hour count). The folder is outside the web root and the deploy
never touches it. Download `contacts.jsonl` over SFTP to read it; delete it now and then.

PHP 7.4 or newer is needed (**Hosting → PHP** in IONOS shows and changes the version).

## One-time setup

### In IONOS

1. Make sure the contract includes **web hosting** (webspace). A mail-only package has no webspace.
2. **Hosting → SFTP & SSH**: note the host (like `access-123456789.webspace-host.com`), and create
   or note an SFTP user and its password.
3. **Domains & SSL → raygraves.com → Connect domain / Usage type**: choose **Webspace** and set the
   folder to `/resume/site`. Do the same for `www.raygraves.com`. IONOS then sets the web records
   itself. Do **not** touch the MX, SPF (TXT) or autodiscover records: they carry the email.
4. **Domains & SSL → SSL certificate**: assign the included certificate to `raygraves.com` and
   `www`, and turn on the HTTP → HTTPS redirect.

### On your PC (host key, only for the GitHub deploy)

So GitHub only ever uploads to the real IONOS server, give it the server's key once:

```
ssh-keyscan access-123456789.webspace-host.com
```

Copy every line it prints.

### In GitHub (only for the GitHub deploy; repo → Settings → Secrets and variables → Actions)

Variables:

| Name | Value |
| --- | --- |
| `IONOS_SFTP_HOST` | the SFTP host from step 2 (deploys stay off until this is set) |
| `IONOS_REMOTE_DIR` | optional, default `/resume` |
| `CONTACT_MAIL_TO`, `CONTACT_MAIL_FROM` | optional, see "Contact form" above |

Secrets:

| Name | Value |
| --- | --- |
| `IONOS_SFTP_USER` | SFTP user |
| `IONOS_SFTP_PASSWORD` | its password |
| `IONOS_SSH_KNOWN_HOSTS` | the `ssh-keyscan` lines |

Then **Actions → Deploy to IONOS → Run workflow** for the first upload.

## Check it

- `https://raygraves.com/` and `https://raygraves.com/resume/` load.
- `https://raygraves.com/resume.pdf` downloads.
- `https://raygraves.com/api/contact.php` opened in a browser shows `{"ok":false}`: the form handler
  is there and PHP runs it. (It only accepts the form's own POST.)
- Send yourself a message from `https://raygraves.com/resume/contact/` and look for it in the inbox
  (and the spam folder, the first time). If the page says the message could not be sent, the mail
  system refused it: check that `CONTACT_MAIL_FROM` is an address at a domain of this contract.
