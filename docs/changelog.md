# Changelog

## From v1 to v3: the story in short

- **v1, the Phase 1 prototype (September–October 2026).** One HTML page: a map of the 21 water boards, a postcode lookup, a questionnaire, rule-of-thumb checks against fixed reference values, a High/Low drought label per water board, and a list of solutions from the solution database.
- **v2, the model (Phases 1–5, November 2026).** The page was split into modules and data files, and the checks were replaced by a daily FAO-56 soil-water balance per surface with KNMI Makkink evaporation and Staringreeks soils, giving P50, P90 and 2018 irrigation need with sensitivity ranges. Every parameter got a source or an explicit assumption/placeholder status, and an offline pipeline builds the climate for all eligible KNMI stations.
- **v3, ready for testers (Phases 6–10).** Questionnaire rebuilt around what the model needs, pond storage and self-sufficiency, nearest eligible station per postcode and optional address search, a report with headline, dry-year chart, provenance and CSV exports, suggestions tied to the NGF guide, a live-data scaffold (off), and release hardening: error recovery, accessibility, a much faster report, page modules, and the test-release banner, privacy note and feedback link. Version 3.0.0-rc.1 is the build for testing with De WaterBank and the NGF.

## 2026-12-08 – Release 3.0.0-rc.5: tutor feedback (alternative sources, costs, solution database)

Text style: em dashes replaced by en dashes throughout the interface, translations and docs (team convention from 8 December).

Why: the written feedback on the Phase 1 report asked for (1) a clear screening step for alternative water sources, (2) recommendations ordered by cost, and (3) a clean solution database, with an ecological check of the artificial-turf options. No model equation, parameter value or result changed.

1. **Alternative-source screening** (`js/model/screening.js`, `data/sources.json` → `screening`). The suggestions page now opens its source section with the volume to find in a 1-in-10 dry year (and, with a pond, how much must come from outside storage), then a screening of all seven sources on availability in dry months, permit, water quality, infrastructure and cost. Each source gets a next step: in use, worth exploring, needs work first (no connection for another source, or no storage), or not advised (drinking water). It is not a ranking and needs no agreed weights; the MCDA ranking stays hidden until WaterBank and the NGF agree its weights.
2. **Cheapest first.** Every solution has a cost class (1 low to 4 very high). The three best matches per category are chosen by weight as before, then shown from the lowest to the highest cost class.
3. **Solution database.** `s5` (drains and runoff) and `s6` (surface water) now have a benefit and a challenge. The clubhouse entry `u6` keeps only clubhouse examples; its sprinkler-head example moved to the new `u13` *Irrigation audit and sprinkler nozzle and placement adjustment*, the measure with the largest effect a course can make (distribution uniformity). `u3` *Replace playing areas with artificial solutions* is removed after an ecological check (microplastics, heat, habitat loss; EU restriction on intentionally added microplastics); `u2` keeps a stated ecological caveat.
4. **System age.** An irrigation system of 20 years or more (The R&A: 20–25-year life) or rated in poor condition raises the `age` flag, so renewal and leak detection are suggested. The legacy flags `spph` and `spray`, which nothing raised, are removed.
5. **Data validation test.** A new test runs the site's own load-time validation on the shipped data files.

- Evidence: `node --test` 98 passed, 1 skipped (new: screening steps and volumes, cost order, cost class on every solution, age flag, data-file validation). Example course checked in a browser: suggestions and screening render in Dutch and English with no console errors.

## 2026-11-30 – Release 3.0.0-rc.4: styling pass (formal look kept)

Why: after rc.3 the site worked, but some parts looked broken, the report did not answer "how am I doing?" on its first screen, and phones got very long pages. The team kept the existing formal look (Instrument Serif and Schibsted Grotesk on sage, one accent) and fixed these within it. No model equation, parameter or result changed.

Broken or confusing
1. Address field: the placeholder no longer shows in large capitals and is no longer cut off; both search fields show their placeholder as a quiet hint.
2. Questionnaire chapter headings appear once, where a chapter starts, not above every question.
3. Plurals: "1 relevant signaal / 4 relevante signalen"; the data-and-assumptions summary no longer uses "(s)" forms.
4. Location facts show plain sources ("Bron: Unie van Waterschappen", "Bron: KNMI; afstand vanaf het midden van uw postcode") instead of file names and codes.
5. Drought at the station: median year, 2018 and the latest season as three figures, plus a strip of every season's deficit with the 234 mm line; the full sentence stays for screen readers. The drought check now also returns `deficitsByYear` (additive).

Report
6. The three counts (assessed, above the bands, not assessed) now sit directly under the headline.
7. Headline bar: one scale from 0 m³ with the status zones (on target ≤ onTargetMax × need, above ≤ aboveMax × need, well above beyond), the need range as a shaded band, and markers for modelled need and your use, plus the status in one sentence. Decorative for screen readers; the sentence above carries the numbers.
8. The chart's text table is behind "Show as a table".
9. Status badges: green ✓ on target, amber ▲ above, red ▲▲ well above, neutral "i" context and dashed "–" not assessed. The same colours are used in the headline bar, the summary count and the warnings (new tokens `--ok`, `--warn`, `--bad`, with dark-mode values).
10. On screens up to 720 px each check starts as one line (title, status, key figure) and opens on tap; the jump links open the check they point to. Print always shows every check in full. The phone report is about 40% shorter.

Questionnaire
11. Desktop side panel: a list of the five chapters with answered/visible counts ("Uw baan 4/4"), each a jump link.
12. A tick under the number of each answered question (also read out as "beantwoord").

Polish
13. Phones show a one-line banner ("Testversie – niet voor beslissingen"); the full text stays for screen readers.
14. Tablets: the contour drawing moves right and fades out before the text.
15. Suggestion cards show a quiet "Pakt aan: …" line; the match score moved to a hover title. "Begin hier" is a solid dark label, and chapters that match get a heavier rule.
16. Dark mode checked on every page, including the new tables, badges, warnings, drought strip, headline bar and language switch. Warnings now use the amber attention colour in both modes.

Also: the last questionnaire chapter is "Tot slot" in Dutch (was "Verder", which read like a button); "m³" no longer wraps in the surface table; print hides the "Ga naar" label and keeps the chart on one page.

- Evidence: `node --test` 90 passed, 1 skipped (new: drought series, model language switch keeps numbers identical, headline-bar positions hand-checked against the 1,375 m³ scale, chart-table toggle, no unused Dutch entries); 14 emulated devices from 320 to 2560 px with no sideways scrolling and no console errors; light and dark mode screenshots of every page; keyboard-only route; report print from a phone-sized window (checks expanded).

## 2026-11-30 – Release 3.0.0-rc.3: before the user tests (items 6–12 of the website review)

Why: these items change what greenkeepers see in the week-5 user tests and whether they trust it.

- Dutch (item 6): the whole site is now in Dutch by default, with an NL/EN switch in the header (kept in this browser; switching reloads the page). Users are Dutch greenkeepers and the NGF guide is Dutch, so an English-only tool does not fit existing practice. How it works:
  - One dictionary, `js/i18n/nl.js`, keyed by the English text (628 entries). `js/i18n/translate.js` (pure) translates and formats numbers per language (Dutch 47.732 and 1,25; English 47,732 and 1.25). The UI uses `t()` (`js/ui/i18n.js`); the model's explanations use `say()` with `data.lang`, so `js/model/` stays pure and English remains the default in tests.
  - Data files keep English as the source: `js/i18n/localizeData.js` translates questions, solutions, flag labels, MCDA criteria and source names at start-up. Answer keys do not change, so saved answers, CSV exports and the model are the same in both languages.
  - `tests/i18n.test.js` collects every user-facing text (code, `index.html`, data files) and fails if a Dutch entry is missing or its {placeholders} differ.
  - Not translated: parameter notes in "Data and assumptions" (technical notes for the team; the report says so), CSV column names, and the live-data messages (live data is off).
  - The Dutch text is a draft by the team with Claude. **It must be checked by a Dutch-speaking team member and ideally a greenkeeper before the user tests**; terms to check first: "berekende behoefte", "zelfvoorziening", "1-op-10 droog jaar", "peildaling", "lekkage (wegzijging)", "bruto beregeningsgift".
- Fixes found while testing: the questionnaire counter said "of 24 answered" (now counts the questions: 25); the range note used the headline font size; the soil-map link did not wrap on narrow phones; on phones under 400 px the step text is visually hidden (still read by screen readers) to make room for NL/EN.

- Storage overflow (item 7): already relabelled in rc.2 as "median · wet years (90th percentile)", so it is no longer read as a dry-year figure. Checked again; no further change.
- Pond leakage (item 8): a new optional question, shown only when the pond leaks, asks for the level drop over one dry, calm week without pumping (mm per week). The storage balance then uses seepage = max(0, drop/7 − openWaterFactor × mean season ETref) (`storage.js#seepageFromLevelDrop`), and `seepageMmPerDay` is no longer a placeholder for that course. A leaking pond without a reading keeps seepage at 0, raises `leakageNotMeasured`, and the report warns in the storage summary and the storage check that the pond covers less than shown. The storage check shows a "Leakage (seepage)" row. Model change: only for courses that report leakage; all other results are unchanged.
- Consumption year (item 9): the accepted years follow the climate seasons of the course's station (`stationYearRange`), not a hard-coded 1991; the question says which years are covered and the error message names the range.
- Print (item 10): printing the suggestions page gave a blank page because the print stylesheet hid it. It now prints the NGF chapters, suggested solutions, open decisions and source lists, without buttons or the collapsed database. The report print was checked again.
- Range (item 11): a "What does the range mean?" note under the headline explains in plain language that the range covers uncertain sprinkler, root, soil-dryness and crop values (and soil type when unknown), not weather.
- Soil map (item 12): the soil question links to the BRO soil map in BROloket and explains which answer to pick from the soil name ('leemarm', 'zwak lemig', …); the location step shows the same link when the soil is not known. `meta.json#sources.bro-soil-map` now points to BROloket.
- Release banner, `js/config.js` and `data/meta.json` at 3.0.0-rc.3.
- Evidence: `node --test` 86 passed, 1 skipped (new: seepage hand-check, leakage flag and measured-seepage behaviour, station year range, questionnaire order and soil link, Dutch coverage and placeholders, number formats per language, data localisation keeps answer keys); headless Chrome in Dutch and English through every step with no console errors and no English left on the Dutch pages; 14 emulated devices from 320 to 2560 px; report and suggestions print in Dutch.

## 2026-11-30 – Release 3.0.0-rc.2: midterm fixes and report readability

- Example course: a "Try an example course" button on the introduction fills in a fictional 18-hole course near Enschede (postcode 7522, typical areas per hole × 18, made-up use; `js/data/exampleCourse.js`) and opens its report in one click. The report marks it as an example; the flag survives a reload and disappears when a new postcode is chosen. Answers are copied, so editing them never changes the example.
- Progress: one dot per numbered step (the introduction has none), so the dots always match "Step n of 5".
- Numbers: one display rule per quantity in `js/ui/format.js` – volumes (m³), depths (mm), areas (m²) and percentages as whole numbers with thousands separators; ratios with two decimals; distances with one; parameter values as stored (so 1.25 no longer shows as 1.3). Explanations from the model use the same rules, and comparison bases are written out ("2025, your reported year", "1-in-10 dry year (P90)") instead of codes such as `y2025`.
- Report: use by surface is now a proper table (surface and area, use in m³ and mm, need with its range, use ÷ need, status in words). Total use and storage show their figures as aligned rows; the full calculation text sits under "How this was calculated". The left column of each check now says what the check does instead of repeating the result. Storage overflow is labelled as median and wet-year (90th percentile) values, no longer as a dry-year figure.
- Surfaces with an area of zero are left out of the chart and the surface table; the model output now carries the areas (`totalUse.value.areasM2`, `surfaceUse` rows' `area`).
- Data and assumptions is a collapsed section with a one-line summary, so the print and export buttons follow the checks directly. The printed report keeps its short data summary.
- Release banner, `js/config.js` and `data/meta.json` at 3.0.0-rc.2, 2026-11-30.
- The Phase 1 prototype (`legacy/prototype-v1.html`) is removed from the published site; it stays in the git history (commit 16045d8). `.DS_Store` no longer tracked.
- Device check (2026-11-30, headless Chrome emulating 14 devices from a 320 px phone to a 2560 px monitor, phones and tablets in both orientations, every step of the tool): no sideways scrolling, nothing cut off and no console errors. Small controls (progress dots, Free Drop mark, Dismiss, "Back to the map", review "Edit", "How this was calculated") get invisible tap areas of about 44 px on touch screens; they look the same.
- Print: the Dismiss button no longer prints, the chart legend keeps its colours, and an empty suggestion group says so instead of showing a bare heading.
- No model equation or parameter changed: modelled needs are identical to rc.1.
- Evidence: `node --test` 77 passed, 1 skipped (new: `tests/exampleCourse.test.js`, number-format cases in `tests/pages.test.js`); headless Chrome at 1280 and 375 px with no console errors and no sideways scrolling; keyboard-only route; example report in 0.3 s.

## 2026-11-26 – Phases 9 and 10, release 3.0.0-rc.1

- Phase 9: `js/config.js` (release version and date, live data off, feedback address in `TEAM_EMAIL`); `js/data/live.js` live → cached → baked fallback with provenance; weather provenance line in the report; `proxy/worker.js` and `proxy/README.md` (KDP dataset `TODO(team)`, not deployed); `pipeline/01b_download_kdp.py` with its tests.
- 10.1: global error handler; corrupt or unavailable saved state is cleared with a notice; plain-language message when the climate file cannot be downloaded; the station's climate download starts when a location is chosen, so the report works if the connection drops afterwards.
- 10.2: decorative map pin hidden from screen readers (fixes the failing a11y test); focus moves to each page heading; the intro ripples and the progress bar no longer cause sideways scrolling at 375 px; favicon added (removes a 404 in the console). Contrast checked: all text pairs at least 4.5:1.
- 10.3: report render with unknown soil at 4× CPU throttling went from 41.7 s to 1.6 s: sensitivity runs only the varied surface and validated climate data is reused. Output is byte-identical; new `tests/performance.test.js`.
- 10.4: `legacy.js` split into page modules without behaviour change (report and suggestions text identical in a scripted before/after run); `docs/magic-numbers.md` lists remaining literals and proposals for the team.
- 10.5–10.6: test-release banner, privacy note and feedback link; `docs/deploy.md`, `docs/handover.md` (yearly update, decision owners, open decisions, 10-minute manual test script); assumptions table with effects on a typical course (`pipeline/06_assumptions_table.mjs`); data licences (KNMI CC BY 4.0, checked on the KNMI Data Platform); `data/meta.json` 3.0.0-rc.1 with release note; README.
- 2026-11-30: report volumes shown as whole m³ with thousands separators (headline, checks and explanations); station distance in the questionnaire rounded like elsewhere; feedback address set.
- Evidence: `node --test` and the Python unit tests pass; headless Chrome run-through at 1280 px and 375 px with no console errors, keyboard-only route, offline check and 4× throttled timing.

## 2026-11-26 – Phase 8, report and exports

- Added a decision-first report headline, per-surface P50/P90/2018 SVG and table, a plain-language storage summary, and detailed data/assumption provenance. The report links to missing questionnaire inputs when total use is not assessed.
- Added the review step before the report, including chapter-grouped answers and question-level editing that returns to review. Added BOM-prefixed `inputs.csv`, `results_by_year.csv`, and `parameters.csv` downloads and a board-summary print layout.
- Suggestions now score configured flag weights, show up to three solutions per category with their matched flags, and label the no-flag state as general practice. Null weights are not scored; `lowSelfSufficiency` and `noTrack` are recorded as open WaterBank/NGF decisions. Source ranking is withheld while its criteria weights or scores remain placeholders; synthetic tests cover ranking and ±25% sensitivity.
- `04_run_model.mjs` now removes stale numeric climate snapshots for rejected stations without deleting unrelated snapshots during a partial station run.

## 2026-11-26 – Station eligibility fix

- Added the team-assumption minimum of 20 complete seasons and maximum two-season recency gap, alongside the existing 95% per-season completeness rule. One shared JavaScript eligibility function is used by the Python postcode builder through its Node bridge, the station model pipeline, and browser address matching.
- Pipeline summaries now explain station rejections as incomplete, too few seasons, or closed. Stations without a complete 2018 season retain `y2018: null`; the location page explicitly reports that 2018 is not available for that station.
- Added synthetic eligibility and pipeline regression coverage. The confirmed rebuild contains 31 eligible stations, each with at least 25 complete seasons and a 2018 season; maximum postcode-to-station distance is 39.9 km. The user's rebuild reported 42 tests passing before Phase 8.

## 2026-11-25 – Phase 7, location upgrade

- Expanded the KNMI pipeline to all returned stations with RH and EV24, applying the 95% threshold per April–October season before postcode matching or station modelling. The pipeline reports per-season completeness, kept/dropped stations, postcode distribution, and maximum station distance.
- Added compact per-station climate snapshots with 0.1 mm values, date-ordered seasonal arrays, and nulls for missing observations. The browser loader expands compact data and retains legacy `days` compatibility.
- Added the 25 km station-distance assumption; distant station-based use and storage checks are labelled estimated with the reason. The location page now reports water board, station/distance, checked soil and groundwater class, and drought context with sources.
- Added optional PDOK address search using address coordinates for nearest eligible station selection, with a 4-second timeout and postcode fallback. Only postcode, coordinates, and station are persisted.
- KNMI states that this script-download method stops at the end of 2026; future updates need the KNMI Data Platform (KDP) and an API key.
- No GIS or BOFEK lookup was added; non-test-course soil and groundwater are not inferred. This remains deferred and questionnaire soil is used instead.
- Evidence: synthetic three-station postcode-selection coverage and JavaScript tests for distance warnings, address success/error/timeout, drought fallback, and equivalent compact/legacy climate model results. Python pipeline tests pass. The all-station download and real postcode rebuild remain for the team to run; `node --test` could not be run in this environment.

## 2026-11-25 – Phase 6, questionnaire update

- Replaced the old questionnaire with 24 skippable course, water, storage, irrigation/system and notes questions; added year-aware inputs, choice and yes/no/don't-know controls, gated storage details, and an explicit area-estimate option. Previous saved answer shapes continue to load safely.
- Added the data-driven Staringreeks questionnaire soil map, consumption-year comparison with P90 fallback, fairway practice handling, storage self-sufficiency and new system/source flags. Storage seasons start full; seepage remains an optimistic zero-valued placeholder. No model equation or suggestion weight changed.
- `sprayers` removed: sprinkler count says nothing about efficiency without coverage and area (Phase 1 usability test at course B, 3 Nov 2026). `sprayDays` removed: a count does not describe daytime irrigation practice; replaced by the yes/no `dayspray` irrigation question. `smart` was replaced by explicit moisture-measurement and central-control questions because "smart" was ambiguous. `reduced` and the free-text `irrigation` question were removed because unstructured descriptions are not model inputs; optional `notes` remain. Free-text `tracking` and `alt` were replaced by explicit choices so flags do not parse prose.
- Added a note on golfer traffic, topography, wind and wetting agents as factors users name but the model does not yet represent.
- Evidence: `tests/checks.test.js`, `tests/questions.test.js`; run `node --test` and complete the questionnaire in Live Server.

## 2026-11-25 – Phase 5, model-based checks

- Replaced prototype report thresholds with modelled P90 course demand, P50 context, sensitivity ranges, soil envelopes, and explicit not-assessed reasons. Added the cached climate loader, runtime use bands, station context, system/source/storage checks, and synthetic check tests.
- Removed the sprayers-per-hectare check: sprinkler count says nothing about efficiency without coverage and area (Phase 1 usability test at course B, 3 Nov 2026). Removed the spraying-days check because the count alone does not measure demand or irrigation efficiency. Removed old per-surface reference thresholds and the use buffer because surface need is now calculated by the model. Removed source ranking; entered water-source shares are reported factually because they have no universal best-to-worst order.
- Removed the system-age pass/fail threshold and age suggestion flag; age remains contextual only. The age flag is removed until a sourced replacement criterion exists; Phase 6 can ask directly whether the system needs replacing. Removed all legacy report references from `parameters.json`; no model equation, physical model parameter value, CSS, or suggestion weight was changed.
- The retired `spph` scoring signal is no longer supplied for solutions u5, u6, u9 and u12. The retired `spray` signal is no longer supplied for u3, u4, u5, u7, u8, u10, u11 and u12. The weights remain unchanged; scoring ignores only these two obsolete inputs.
- Evidence: `tests/checks.test.js`; `node --test` and the Live Server flow should be run after this change.

## 2026-11-25 – Validation tools (between Phase 4 and 5)

- Added support for complete current-season KNMI downloads through 31 October, season-aware completeness reporting, and normalized station sense checks without modifying model results or parameter values.
- Added a private course-use comparison command using the existing model and sensitivity functions, synthetic fixtures, tests, and a validation log.
- Evidence: Phase 4 real-data run commit `e61dfc2`; course-specific values must be entered locally by the team and are not committed.

## 2026-11-25 – Phase 4, lean scope

- Added offline KNMI download/parsing, Staringreeks top-block soil building, nearest-station postcode assignment, and JavaScript-model station precomputation pipeline scripts.
- Reduced Phase 4 from the original brief: removed GIS/BOFEK lookup, the Python model twin, and the broad all-station requirement. GIS/BOFEK lookup remains out of scope after Phase 7; manually checked test-course records and the questionnaire soil answer are used instead.
- Added a synthetic KNMI fixture and pipeline tests. Real KNMI station data for 1991–2025 was subsequently generated and committed in `e61dfc2`.

## 2026-11-25 – Entered sourced physical parameters (v0.1.0)

- Replaced the physical parameter placeholders with the sourced, assumption and placeholder values from the literature-entering task.
- Preserved `season`, `soilWaterReference`, `capillaryRiseMmPerDay`, `shallowGroundwaterClasses`, `useBands`, and `legacyReferences`.
- Added `seepageMmPerDay` and updated the storage model to read it as a parameter object.
- Documented the entered sources and parameter assumptions.

## 2026-11-23 – Phase 1 foundations

- Built the single-document app shell from the prototype, removed its doubled HTML/body wrapper, and renamed the wordmark and page title to Free Drop while preserving the original flow and wording.
- Moved the prototype styles into `css/base.css`, `css/components.css`, and `css/print.css` without intentional visual changes.
- Extracted the prototype behaviour into a temporary UI page module and added the shared router plus versioned localStorage save, load, clear, JSON export, and JSON import.
- Restored postcode selection and questionnaire answers after refresh so an in-progress session remains usable.
- Evidence: Phase 1 of `COPILOT-BRIEF.md`; automated checks cover module syntax, document structure, and state round-tripping.

## 2026-11-23 – Phase 2 data files and loader

- Moved the prototype's postcode centroids, water-board regions/boundaries/drought labels, coastline shapes, questions, solutions, source order, legacy report thresholds, and suggestion configuration into structured JSON; preserved the old UI behavior through data-backed lookups.
- Added placeholder physical parameters, empty soil/station datasets, placeholder MCDA source scores, a source registry, and a loader that fetches all datasets, validates their shapes/source keys, and exposes every placeholder parameter.
- Added an accessible reusable warning banner to legacy reports so results explicitly identify the unsourced prototype assumptions they use; physical model placeholders are called out as not used by those results.
- Documented the current data provenance gaps and assumptions. No physical values or source citations were invented.
- Evidence: all 11 JSON files parse and the browser loader validates 11 datasets (4,073 postcodes, 21 water boards, 16 questions, 23 solutions, 39 placeholders); the app reaches the report and suggestions, shows the provisional-assumptions banner, and restores the postcode after refresh. The literal-only numeric audit is not clean: legacy map/rendering and UI calculations still contain numeric literals. Node checks could not run because Node.js is unavailable in this environment.

## 2026-11-23 – Phase 3 soil-water model and tests

- Added pure ES-module unit conversions, rounding and percentile helpers; an FAO-56 daily surface balance; annual course demand and area-weighted summaries; one-at-a-time sensitivity ranges; April–September drought-frequency calculation; and daily storage/self-sufficiency functions.
- Recorded the selected 1 April–31 October simulation window, zero initial depletion, April–October irrigation months, pF 2.0 field capacity, pF 4.2 wilting point, constant seasonal Kc and linear-interpolation percentiles in `parameters.json`.
- Added parameter provenance paths to model results, including the shallow-groundwater warning flag; expanded methods, assumptions and data-source documentation for the equations, conventions and current data limitations.
- Added hand-worked 10-day cases, per-day mass-balance and depletion-limit checks, irrigation-month and wetter-climate checks, course/sensitivity/storage/drought tests, plus a CSV/JSON Excel-reference loader. The reference comparison has a clear skip while `tests/cases/` has no CSV files.
- Evidence: all 12 non-reference test cases passed in a browser-executed harness; the synthetic Excel CSV and sidecar path also passed, and the empty-case skip path was verified. JSON conventions and the browser data loader passed. `node --test tests/` could not run because Node.js is not installed in this environment.

## 2026-11-25 – Fix: parameter sources as registry keys

- The v0.1.0 parameter entry put full citations in `source`, but `loadData.js` requires `source` to be a key in `data/meta.json`, so the app failed to load. Each `source` is now a registry key (e.g. `aamlid2016`); the full citation and the table/page are kept at the start of `note` ("Source detail: …"). Added 13 entries to the `meta.json` source registry and the Staringreeks URL.
- `seepageMmPerDay` note now starts with the required `TODO(team): source needed` text.
- Evidence: loader validates all datasets; `node --test` model tests pass (Phase 4 pipeline test still failing, see Phase 4).
