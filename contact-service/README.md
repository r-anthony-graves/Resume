# Contact service

A small Node service that receives the site's contact form (`POST /api/contact`), checks it, sends
it by mail and keeps a copy in a log file. It listens on 127.0.0.1 only; nginx proxies to it.

Needs Node 20.12 or newer (nodemailer needs Node 20+; the `.env` loader uses `util.parseEnv`).
Install on the server with `npm ci --omit=dev`, then start with `npm start` (`node server.mjs`).

## Settings

Real environment variables win. If a file named `.env` exists next to `server.mjs`, any setting
not already in the environment is read from it (the file's folder is used, not the start folder).
Names only here; put the values in `.env` or in the systemd `EnvironmentFile`, never in git.

Required: `SMTP_HOST`, `MAIL_TO`, `MAIL_FROM` (the service stops at start if one is missing).

Optional:

| Name | Meaning |
| --- | --- |
| `SMTP_PORT` | mail server port |
| `SMTP_SECURE` | implicit TLS on connect |
| `SMTP_USER`, `SMTP_PASS` | mail login, if the mail host needs one |
| `ALLOWED_ORIGIN` | exact origin of the site, scheme plus host (`https://www.example.com` and `https://example.com` are different origins); several can be given separated by commas |
| `TRUST_PROXY` | `1` only when nginx sits in front (uses the `X-Forwarded-For` it sets for the rate limit) |
| `PORT` | listen port, default 8787 |
| `CONTACT_LOG` | log file; default `contacts.jsonl` next to `server.mjs` |

Notes:

- Create the log file with mode 0600 and keep it in a folder the web server does not serve
  (for example `/var/lib/resume-contact/contacts.jsonl`).
- `requireTLS` needs STARTTLS to be offered by the mail host.
- Check the first real send by hand (submit the form once and look for the mail) before relying on it.

## systemd unit

`/etc/systemd/system/resume-contact.service`:

```
[Unit]
Description=Resume contact service
After=network.target

[Service]
User=resume-contact
WorkingDirectory=/srv/resume/repo/contact-service
EnvironmentFile=/etc/resume-contact.env
ExecStart=/usr/bin/node server.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

The user must not be root. `/etc/resume-contact.env` holds `NAME=value` lines and should be
readable only by root (systemd reads it before dropping privileges).

## nginx

```
location = /api/contact {
    client_max_body_size 16k;
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Host $host;
}
```

Set `TRUST_PROXY=1` only with this proxy in front.

## Tests

`npm test` (no network, no real mail).
