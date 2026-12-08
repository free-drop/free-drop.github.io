# Handover: maintaining Free Drop

For whoever looks after Free Drop after the student project (the NGF, De WaterBank, or a successor team). Read with `README.md`, `pipeline/README.md` and `docs/deploy.md`.

## 1. Every year (November, after the irrigation season)

The irrigation season modelled is 1 April – 31 October, so a season is complete from 1 November.

1. **Get a KNMI Data Platform API key** (from the 2027 season on). The daggegevens script service used until 2026 stops at the end of 2026. Request a key at the KNMI Developer Portal and keep it out of the repository:

   ```bash
   export KNMI_KDP_API_KEY='…'   # never commit or paste this into a file in the repo
   ```

2. **First KDP run only:** fill `KDP_DATASET_NAME`, `KDP_DATASET_VERSION` and `KDP_FILE_PATTERN` in `pipeline/01b_download_kdp.py`. The likely candidate is the dataset `etmaalgegevensKNMIstations`, version 1 ("Meteo data - daily quality controlled climate data KNMI, the Netherlands", CC BY 4.0). Check that its files contain daily `RH` and `EV24` in the format the existing parser reads; if not, add and test a parser first (`pipeline/test_kdp_downloader.py`).
3. **Download and rebuild** (replace `<YYYY>` with the season just finished):

   ```bash
   python3 pipeline/01b_download_kdp.py --stations all --end <YYYY>1031   # 2026 and earlier: 01_download_knmi.py
   python3 pipeline/03_build_postcodes.py --stations all
   node pipeline/04_run_model.mjs --stations all
   ```

4. **Run the tests:**

   ```bash
   node --test
   python3 -m unittest pipeline/test_pipeline.py pipeline/test_kdp_downloader.py
   ```

5. **Sense check.** Script 04 prints the comparison of a typical 18-hole course (station 290, soil B01) with the Lumbricus benchmark, normalised for area and deficit. Record the result as a new row in `docs/validation-log.md`. A jump of more than about 10% in P50 or P90 from one year to the next, without an exceptional season, means something is wrong with the data: stop and investigate before publishing. Never tune a parameter to make the sense check pass.
6. **Refresh the assumptions table** and paste it over the first section of `docs/assumptions.md`:

   ```bash
   node pipeline/06_assumptions_table.mjs > /tmp/assumptions-table.md
   ```

7. **Version and publish.** Bump the patch version in `js/config.js` (`RELEASE_VERSION`, `RELEASE_DATE`) and `data/meta.json`, add a `docs/changelog.md` entry ("Climate data updated with season <YYYY>"), commit and push. See `docs/deploy.md`.

## 2. Who decides what

| Change | Decided by | Where it lives |
|---|---|---|
| Physical parameters (Kc, Zr, p, MAD, DU, refill target, soils) | Maintainer, only with a source or a course measurement; every change gets a `source` key and a "Source detail:" note | `data/parameters.json`, `data/meta.json` |
| Use bands (`useBands`) | De WaterBank and NGF together | `data/parameters.json` |
| Suggestion weights | NGF (content of the sustainable water-management guide) | `data/weights.json` |
| MCDA criteria weights and water-source scores | De WaterBank and NGF; the ranking stays hidden until all are set | `data/weights.json`, `data/sources.json` |
| Station eligibility (`stationMinSeasons`, `stationMaxGapSeasons`) and distance warning | Maintainer | `data/parameters.json` |
| Wording, new questions | Maintainer, tested with at least one greenkeeper | `data/questions.json` |

## 3. Open team decisions at release 3.0.0-rc.5

These are visible in the report as placeholders or assumptions until they are settled.

- `useBands.onTargetMax` (1.00) and `useBands.aboveMax` (1.25): the team's proposal, to confirm with WaterBank and NGF.
- Suggestion weights with `weight: null`: `lowSelfSufficiency` and `noTrack` (see the candidate solutions in `docs/assumptions.md`, Phase 8).
- MCDA criteria weights and all source scores (placeholders; no ranking is shown). From rc.5 the suggestions page shows a screening per source instead (`data/sources.json` → `screening`), which needs no weights; its texts are general guidance and should be checked by WaterBank.
- Suggestion weights for the new solution `u13` (irrigation audit and nozzle adjustment) and for the `age` flag are team proposals.
- `systemReplacementAgeYears` (20): sourced from The R&A (20–25 years); raises the `age` flag but does not change the model.
- `fairwaySurvival.MAD` and `fairwaySurvival.refillTarget`: survival irrigation currently uses full care as an upper bound.
- `DUbyCondition.new / average / old`: distribution uniformity by system condition; the model uses each surface's `DU`.
- `seepageMmPerDay`: pond seepage is zero unless the course gives a level-drop reading (asked when leakage is reported, from 3.0.0-rc.3). A generic value for courses without a reading is still open.
- Origin and licence of the prototype's postcode centroids and water-board shapes (`docs/data-sources.md`).

## 4. Manual test script (about 10 minutes)

Run on the published site, in a private window, with the browser console open. The site opens in Dutch; use **NL / EN** in the header to switch (run the script once in each language). For a quick check, **Try an example course** on the introduction gives a full report in one click.

1. **Keyboard only.** Tab to *Start the tool*, Enter. Tab to the postcode field, type `7522 NB`, Enter. Tab to *Continue with 7522 NB*, Enter. Fill holes = 18 and two areas using Tab and typing; Tab to *Continue*, Enter. On the review page Tab to *Continue to report*, Enter. Focus should land on each new page heading. Check that a focus ring is visible all the way.
2. **375 px.** DevTools → device toolbar → width 375. Walk the same route: no sideways scrolling, buttons reachable, the release banner readable.
3. **Dark mode.** DevTools → Rendering → `prefers-color-scheme: dark`. Map, chart bars and text remain readable.
4. **Report.** The weather line names KNMI, the seasons and "baked into this version on <date>". The *Data and assumptions* section lists the placeholders used.
4b. **Phone check.** On a phone, the report's detailed checks start as one line each; tap one to open it, and use the jump links under the headline.
5. **Print preview.** *Print or save as PDF* on the report and again on the suggestions page: both print cleanly, without navigation or buttons.
6. **CSV export.** Download `inputs.csv`, `results_by_year.csv` and `parameters.csv`; open them in Excel; check the columns are separated correctly.
7. **Reload.** Reload on the report page: postcode and answers are restored.
8. **Corrupt state.** In the console run `localStorage.setItem('freedrop.v1', '{broken')` and reload: a notice says the saved answers were cleared; the tool still works.
9. **Offline.** Go online to the location step and choose a postcode (this starts the station's climate download). Then DevTools → Network → Offline and continue to the report and suggestions: both still work. Address search now says it is unavailable and keeps the postcode. Going offline *before* choosing a postcode gives a clear "check your internet connection" message on the report instead of results. There is no offline install (no service worker), so a reload while offline does not work.
10. **Feedback link.** The footer link opens an e-mail with the version and current page in the subject.

The console must stay free of errors throughout. Note anything that fails in `docs/validation-log.md`.
