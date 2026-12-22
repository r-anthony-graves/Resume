# Hosting on IONOS web hosting

The pages run on an IONOS **Web Hosting** plan on `raygraves.com` as plain files (no PHP needed).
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

The **contact form** stays on the home server: the built pages send it to
`https://olokunsite.duckdns.org/api/contact` (the Node service in `contact-service/` behind nginx).
Change that address with the `CONTACT_ENDPOINT` repository variable.

| File | Goes to | Purpose |
| --- | --- | --- |
| `htaccess` | `<dir>/site/.htaccess` | no folder listings, safe headers, caching rules |

`<dir>` is `/resume` unless the `IONOS_REMOTE_DIR` variable says otherwise.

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
| `CONTACT_ENDPOINT` | optional, default `https://olokunsite.duckdns.org/api/contact` |

Secrets:

| Name | Value |
| --- | --- |
| `IONOS_SFTP_USER` | SFTP user |
| `IONOS_SFTP_PASSWORD` | its password |
| `IONOS_SSH_KNOWN_HOSTS` | the `ssh-keyscan` lines |

Then **Actions → Deploy to IONOS → Run workflow** for the first upload.

### On the home server (contact form)

The contact service must accept messages sent from the new address. In `/etc/resume-contact.env`
set (comma-separated, exact scheme and host):

```
ALLOWED_ORIGIN=https://raygraves.com,https://www.raygraves.com,https://olokunsite.duckdns.org
```

then `sudo systemctl restart resume-contact` (this also loads the code that accepts several origins).

## Check it

- `https://raygraves.com/` and `https://raygraves.com/resume/` load.
- `https://raygraves.com/resume.pdf` downloads.
- Send yourself a message from `https://raygraves.com/resume/contact/` and look for it in the inbox.
  If the page says it could not reach the server, the home server is off or `ALLOWED_ORIGIN` is missing the address.
