# Private snapshot box (for the phone widget)

Your live Trading 212 figures only exist on your Mac, and an iPhone widget can only read a web address. This small
Cloudflare Worker holds one note in between: the Mac writes it every 5 minutes, the widget reads it.

**What's in the note:** your pot, each account's value and gain, today's move and your FIRE progress. Never your
Trading 212 key or secret, and not your holdings. It is replaced each time (4 KB at most).

**Two views.** `/snapshot` (needs a secret) has the full note. `/progress` (no secret) has only percentages, a level name and when it was saved: no pound amounts. The phone widget reads `/progress`, so no secret has to sit inside the widget.

**How it's locked:** two long random secrets, set in Cloudflare. The *write* secret stays in `local/config.json` on your
Mac (never committed). The *read* secret goes in the widget. Without one of them the Worker refuses. If the read secret ever
leaks, change `READ_TOKEN` in Cloudflare and tell the widget the new one. Whoever holds it can read the latest note, so
treat it like a password. It logs nothing.

## Deploy (once, about 5 minutes, from this folder)

```bash
cd snapshot
npx wrangler login
npx wrangler kv namespace create SNAP        # prints an id: paste it into wrangler.toml
npx wrangler deploy
openssl rand -hex 24 | tee /dev/stderr | npx wrangler secret put WRITE_TOKEN   # note the value printed
openssl rand -hex 24 | tee /dev/stderr | npx wrangler secret put READ_TOKEN    # note this one too
```

Then add to `local/config.json` (the Mac keeps it private):

```json
"snapshot": {"url": "https://fire-snapshot.<your-account>.workers.dev/snapshot", "token": "<the WRITE value>"}
```

Restart the tracker. Within 5 minutes `curl <the url, ending /progress>` shows the percentages, and `curl -H "Authorization: Bearer <READ value>" <url>` shows your note.
