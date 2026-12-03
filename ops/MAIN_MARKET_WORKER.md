# Main-site market API worker

The main website and chat stay on port 3000. Market reads run on loopback port
3101 with the SAME fomo.spot environment, auth and database. FOMO Terminal stays
on 3120. Only the main process starts sockets, reminders and scheduled jobs.

After building `/opt/fomo` from origin:

1. Run `node ops/start-market-api.cjs` from `/opt/fomo` with `PM2_HOME=/root/.pm2`.
2. Verify `/api/version` on port 3101 and a guest market quote.
3. Copy the two `ops/nginx/fomo-market-api-*.conf` files to
   `/etc/nginx/conf.d/fomo-market-api-upstream.conf` and
   `/etc/nginx/snippets/fomo-market-api-location.conf`, respectively.
4. Include the location snippet inside only the fomo.spot HTTPS server, before
   `location /`. Run `nginx -t`, then reload nginx.

On subsequent releases, restart BOTH `fomo` and `fomo-market-api` after swapping
the main build; both serve the same release. Do not run two Next builds.

Rollback: remove that location include, validate/reload nginx, then stop the
worker. The upstream also falls back to port 3000 if the worker is unavailable.
No data migration or account copying is needed.
