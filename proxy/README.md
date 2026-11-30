# KNMI Data Platform proxy (not deployed)

This Cloudflare Worker is a future server-side adapter for the optional current-season endpoint. It is intentionally not used by the test release: `LIVE_DATA_ENABLED` is false and `LIVE_ENDPOINT` is empty in `js/config.js`.

## Before deployment

1. On the KNMI Data Platform, confirm the dataset name, version, file pattern, and actual file format that contain the daily `RH` and `EV24` observations needed by Free Drop. The corresponding values in `proxy/worker.js` are `TODO(team)` placeholders; do not deploy until the team has filled and reviewed them.
2. Implement and test a parser for the selected dataset if its files are not already compact climate JSON. The Worker validates data with `js/data/climateFormat.js`, returns only the current season in compact format, and must not expose the API key to the browser.
3. Keep the key in the Worker secret store, never in source control or static files:

   ```bash
   npx wrangler secret put KNMI_KDP_API_KEY
   ```

4. Deploy the Worker entry point from the repository root:

   ```bash
   npx wrangler deploy proxy/worker.js
   ```

5. Test `GET /season?station=290` against a known station and verify malformed or missing KDP files return an explicit error. Cache responses for 24 hours; do not poll KDP more often than its update schedule.
6. Only after a successful review, set `LIVE_ENDPOINT` to the Worker origin and deliberately enable live data in `js/config.js`.

The KDP Open Data API requires the API key in the `Authorization` header. The API returns temporary download URLs for file contents; those URLs are fetched without forwarding the key. Never print or log the secret.
