# Deploying Free Drop

Free Drop is a static site: HTML, CSS, ES modules and JSON. There is no build step and no server code in the test release. Every URL in the app is relative (`css/…`, `js/…`, `data/…`, `assets/…`), so the site works from a domain root or from any sub-path such as `https://<user>.github.io/free-drop/`.

## Before publishing

1. Run the checks from the repository root and make sure they pass:

   ```bash
   node --test
   python3 -m unittest pipeline/test_pipeline.py pipeline/test_kdp_downloader.py
   ```

2. Check `js/config.js`: `RELEASE_VERSION`, `RELEASE_DATE` and `TEAM_EMAIL` (feedback address, currently ldvynck@gmail.com). `LIVE_DATA_ENABLED` must stay `false` unless the proxy in `proxy/` has been deployed and reviewed.
3. **Private course data is never published.** `tests/cases/private/` is git-ignored (only `EXAMPLE.json` is tracked). Both hosting routes below publish what is in the Git repository, so files that are not committed are not uploaded. Do not drag-and-drop a local folder that contains `tests/cases/private/` onto a host.

## Option A: GitHub Pages

1. Push the repository to GitHub (Pages on a private repository needs GitHub Pro, which students get through the GitHub Student Developer Pack, or a paid organisation plan; a public repository works on the free plan).
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`. Save.
3. After a minute the site is at `https://<user>.github.io/<repository>/`. Open it, run through the manual test script in `docs/handover.md`, and check the browser console is empty.
4. To update: commit and push; Pages republishes automatically.

## Option B: Netlify

1. In Netlify: **Add new site → Import an existing project**, choose the GitHub repository.
2. Build command: *empty*. Publish directory: `.` (the repository root).
3. Deploy. Netlify gives a `*.netlify.app` address; a custom domain can be added later.
4. Each push to `main` redeploys.

## Local preview

ES modules do not load from `file://`, so open the site through any static server:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

## What leaves the browser

Nothing, except the text typed into the optional address search, which is sent to the PDOK Locatieserver. There are no analytics and no cookies; answers are kept in the browser's local storage only. This is stated in the site footer. If live climate data is ever enabled, the browser also calls the team's proxy (`LIVE_ENDPOINT`); update the privacy note at the same time.
