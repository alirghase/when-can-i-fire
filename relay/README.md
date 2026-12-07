# Trading 212 relay

Trading 212's API doesn't let web pages read its answers (it sends no CORS headers), so the public website reaches it
through this tiny relay. It is read-only, forwards only Trading 212's account summary, holdings and history lists, only
for pages on `alirghase.github.io`, and stores and logs nothing. The code is all in `worker.js`.

## Deploy (once, about 5 minutes)

1. Make a free Cloudflare account at dash.cloudflare.com.
2. Workers & Pages → Create → Create Worker. Name it `fire-t212-relay`, then Deploy.
3. Edit code: replace everything with the contents of `worker.js`, then Deploy.
4. Settings → Observability: make sure Workers Logs is off.
5. Copy the worker's address (like `https://fire-t212-relay.<you>.workers.dev`) and put it in `RELAY` at the top of
   `site/accounts.js`, and in `connect-src` of the Content-Security-Policy in `site/index.html`.

The free plan allows 100,000 requests a day; one visitor connecting reads a few dozen pages.
