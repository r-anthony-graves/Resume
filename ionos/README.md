# Hosting on IONOS web hosting

The site can run on an IONOS **Web Hosting** plan (Apache + PHP webspace) on `raygraves.com`.
Every push to `master` runs `.github/workflows/deploy-ionos.yml`, which builds the site
(including `resume.pdf`) on GitHub and uploads it to the webspace over SFTP.

| File | Goes to | Purpose |
| --- | --- | --- |
| `htaccess` | `<dir>/site/.htaccess` | routes `/api/contact` to PHP, turns off folder listings, caching rules |
| `api/contact.php` | `<dir>/site/api/contact.php` | the contact form endpoint (same JSON contract as `contact-service/`) |
| `write-config.mjs` | writes `<dir>/private/contact-config.php` | mail addresses and allowed origins for the form |

`<dir>` is `/resume` unless the `IONOS_REMOTE_DIR` variable says otherwise. `<dir>/private` is
outside the web root and also holds `contacts.jsonl` (every message sent) and `rate-limit.json`
(5 messages an hour per visitor). Mail goes out with PHP `mail()` from your IONOS mailbox.

## One-time setup

### In IONOS

1. Make sure the contract includes **web hosting** (webspace). A mail-only package has no webspace.
2. **Hosting → SFTP & SSH**: note the host (like `access-123456789.webspace-host.com`), and create
   or note an SFTP user and its password.
3. **Hosting → PHP settings**: PHP 8.1 or newer.
4. **Domains & SSL → raygraves.com → Usage / Connect domain**: choose **Webspace** and set the
   folder to `/resume/site`. Do the same for `www.raygraves.com`. IONOS then sets the web records
   itself. Do **not** touch the MX, SPF (TXT) or autodiscover records: they carry the email.
5. **Domains & SSL → SSL certificate**: assign the included certificate to `raygraves.com` and
   `www`, and turn on the HTTP → HTTPS redirect.

### On your PC (host key)

So GitHub only ever uploads to the real IONOS server, give it the server's key once:

```
ssh-keyscan access-123456789.webspace-host.com
```

Copy every line it prints.

### In GitHub (repo → Settings → Secrets and variables → Actions)

Variables:

| Name | Value |
| --- | --- |
| `IONOS_SFTP_HOST` | the SFTP host from step 2 (deploys stay off until this is set) |
| `IONOS_REMOTE_DIR` | optional, default `/resume` |
| `CONTACT_MAIL_TO` | optional, default the email in `resume.json` |
| `CONTACT_MAIL_FROM` | optional, default the same; must be a mailbox on your IONOS domain |
| `CONTACT_ALLOWED_ORIGINS` | optional, default `https://raygraves.com,https://www.raygraves.com` |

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
- Send yourself a message from `/resume/contact/` and look for it in the inbox.

The old home-server copy (`scripts/publish.mjs`, `contact-service/`) keeps working until you
turn it off; nothing here changes it.
