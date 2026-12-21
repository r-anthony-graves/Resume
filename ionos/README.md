# Hosting on IONOS web hosting

The pages run on an IONOS **Web Hosting** plan on `raygraves.com` as plain files (no PHP needed).
Every push to `master` runs `.github/workflows/deploy-ionos.yml`, which builds the site
(including `resume.pdf`) on GitHub and uploads it to the webspace over SFTP.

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
