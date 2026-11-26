# Changelog

## 2026-11-26 — Phase 8, report and exports

- Added a decision-first report headline, per-surface P50/P90/2018 SVG and table, a plain-language storage summary, and detailed data/assumption provenance. The report links to missing questionnaire inputs when total use is not assessed.
- Added the review step before the report, including chapter-grouped answers and question-level editing that returns to review. Added BOM-prefixed `inputs.csv`, `results_by_year.csv`, and `parameters.csv` downloads and a board-summary print layout.
- Suggestions now score configured flag weights, show up to three solutions per category with their matched flags, and label the no-flag state as general practice. Null weights are not scored; `lowSelfSufficiency` and `noTrack` are recorded as open WaterBank/NGF decisions. Source ranking is withheld while its criteria weights or scores remain placeholders; synthetic tests cover ranking and ±25% sensitivity.
- `04_run_model.mjs` now removes stale numeric climate snapshots for rejected stations without deleting unrelated snapshots during a partial station run.

## 2026-11-26 — Station eligibility fix

- Added the team-assumption minimum of 20 complete seasons and maximum two-season recency gap, alongside the existing 95% per-season completeness rule. One shared JavaScript eligibility function is used by the Python postcode builder through its Node bridge, the station model pipeline, and browser address matching.
- Pipeline summaries now explain station rejections as incomplete, too few seasons, or closed. Stations without a complete 2018 season retain `y2018: null`; the location page explicitly reports that 2018 is not available for that station.
- Added synthetic eligibility and pipeline regression coverage. The confirmed rebuild contains 31 eligible stations, each with at least 25 complete seasons and a 2018 season; maximum postcode-to-station distance is 39.9 km. The user's rebuild reported 42 tests passing before Phase 8.

## 2026-11-25 — Phase 7, location upgrade

- Expanded the KNMI pipeline to all returned stations with RH and EV24, applying the 95% threshold per April–October season before postcode matching or station modelling. The pipeline reports per-season completeness, kept/dropped stations, postcode distribution, and maximum station distance.
- Added compact per-station climate snapshots with 0.1 mm values, date-ordered seasonal arrays, and nulls for missing observations. The browser loader expands compact data and retains legacy `days` compatibility.
- Added the 25 km station-distance assumption; distant station-based use and storage checks are labelled estimated with the reason. The location page now reports water board, station/distance, checked soil and groundwater class, and drought context with sources.
- Added optional PDOK address search using address coordinates for nearest eligible station selection, with a 4-second timeout and postcode fallback. Only postcode, coordinates, and station are persisted.
- KNMI states that this script-download method stops at the end of 2026; future updates need the KNMI Data Platform (KDP) and an API key.
- No GIS or BOFEK lookup was added; non-test-course soil and groundwater are not inferred. This remains deferred and questionnaire soil is used instead.
- Evidence: synthetic three-station postcode-selection coverage and JavaScript tests for distance warnings, address success/error/timeout, drought fallback, and equivalent compact/legacy climate model results. Python pipeline tests pass. The all-station download and real postcode rebuild remain for the team to run; `node --test` could not be run in this environment.

## 2026-11-25 — Phase 6, questionnaire update

- Replaced the old questionnaire with 24 skippable course, water, storage, irrigation/system and notes questions; added year-aware inputs, choice and yes/no/don't-know controls, gated storage details, and an explicit area-estimate option. Previous saved answer shapes continue to load safely.
- Added the data-driven Staringreeks questionnaire soil map, consumption-year comparison with P90 fallback, fairway practice handling, storage self-sufficiency and new system/source flags. Storage seasons start full; seepage remains an optimistic zero-valued placeholder. No model equation or suggestion weight changed.
- `sprayers` removed: sprinkler count says nothing about efficiency without coverage and area (usability test, de Hoge Kleij, 3 Nov 2026). `sprayDays` removed: a count does not describe daytime irrigation practice; replaced by the yes/no `dayspray` irrigation question. `smart` was replaced by explicit moisture-measurement and central-control questions because "smart" was ambiguous. `reduced` and the free-text `irrigation` question were removed because unstructured descriptions are not model inputs; optional `notes` remain. Free-text `tracking` and `alt` were replaced by explicit choices so flags do not parse prose.
- Added a note on golfer traffic, topography, wind and wetting agents as factors users name but the model does not yet represent.
- Evidence: `tests/checks.test.js`, `tests/questions.test.js`; run `node --test` and complete the questionnaire in Live Server.

## 2026-11-25 — Phase 5, model-based checks

- Replaced prototype report thresholds with modelled P90 course demand, P50 context, sensitivity ranges, soil envelopes, and explicit not-assessed reasons. Added the cached climate loader, runtime use bands, station context, system/source/storage checks, and synthetic check tests.
- Removed the sprayers-per-hectare check: sprinkler count says nothing about efficiency without coverage and area (usability test, de Hoge Kleij, 3 Nov 2026). Removed the spraying-days check because the count alone does not measure demand or irrigation efficiency. Removed old per-surface reference thresholds and the use buffer because surface need is now calculated by the model. Removed source ranking; entered water-source shares are reported factually because they have no universal best-to-worst order.
- Removed the system-age pass/fail threshold and age suggestion flag; age remains contextual only. The age flag is removed until a sourced replacement criterion exists; Phase 6 can ask directly whether the system needs replacing. Removed all legacy report references from `parameters.json`; no model equation, physical model parameter value, CSS, or suggestion weight was changed.
- The retired `spph` scoring signal is no longer supplied for solutions u5, u6, u9 and u12. The retired `spray` signal is no longer supplied for u3, u4, u5, u7, u8, u10, u11 and u12. The weights remain unchanged; scoring ignores only these two obsolete inputs.
- Evidence: `tests/checks.test.js`; `node --test` and the Live Server flow should be run after this change.

## 2026-11-25 — Validation tools (between Phase 4 and 5)

- Added support for complete current-season KNMI downloads through 31 October, season-aware completeness reporting, and normalized station sense checks without modifying model results or parameter values.
- Added a private course-use comparison command using the existing model and sensitivity functions, synthetic fixtures, tests, and a validation log.
- Evidence: Phase 4 real-data run commit `e61dfc2`; course-specific values must be entered locally by the team and are not committed.

## 2026-11-25 — Phase 4, lean scope

- Added offline KNMI download/parsing, Staringreeks top-block soil building, nearest-station postcode assignment, and JavaScript-model station precomputation pipeline scripts.
- Reduced Phase 4 from the original brief: removed GIS/BOFEK lookup, the Python model twin, and the broad all-station requirement. GIS/BOFEK lookup remains out of scope after Phase 7; manually checked test-course records and the questionnaire soil answer are used instead.
- Added a synthetic KNMI fixture and pipeline tests. Real KNMI station data for 1991–2025 was subsequently generated and committed in `e61dfc2`.

## 2026-11-25 — Entered sourced physical parameters (v0.1.0)

- Replaced the physical parameter placeholders with the sourced, assumption and placeholder values from the literature-entering task.
- Preserved `season`, `soilWaterReference`, `capillaryRiseMmPerDay`, `shallowGroundwaterClasses`, `useBands`, and `legacyReferences`.
- Added `seepageMmPerDay` and updated the storage model to read it as a parameter object.
- Documented the entered sources and parameter assumptions.

## 2026-11-23 — Phase 1 foundations

- Built the single-document app shell from the prototype, removed its doubled HTML/body wrapper, and renamed the wordmark and page title to Free Drop while preserving the original flow and wording.
- Moved the prototype styles into `css/base.css`, `css/components.css`, and `css/print.css` without intentional visual changes.
- Extracted the prototype behaviour into a temporary UI page module and added the shared router plus versioned localStorage save, load, clear, JSON export, and JSON import.
- Restored postcode selection and questionnaire answers after refresh so an in-progress session remains usable.
- Evidence: Phase 1 of `COPILOT-BRIEF.md`; automated checks cover module syntax, document structure, and state round-tripping.

## 2026-11-23 — Phase 2 data files and loader

- Moved the prototype's postcode centroids, water-board regions/boundaries/drought labels, coastline shapes, questions, solutions, source order, legacy report thresholds, and suggestion configuration into structured JSON; preserved the old UI behavior through data-backed lookups.
- Added placeholder physical parameters, empty soil/station datasets, placeholder MCDA source scores, a source registry, and a loader that fetches all datasets, validates their shapes/source keys, and exposes every placeholder parameter.
- Added an accessible reusable warning banner to legacy reports so results explicitly identify the unsourced prototype assumptions they use; physical model placeholders are called out as not used by those results.
- Documented the current data provenance gaps and assumptions. No physical values or source citations were invented.
- Evidence: all 11 JSON files parse and the browser loader validates 11 datasets (4,073 postcodes, 21 water boards, 16 questions, 23 solutions, 39 placeholders); the app reaches the report and suggestions, shows the provisional-assumptions banner, and restores the postcode after refresh. The literal-only numeric audit is not clean: legacy map/rendering and UI calculations still contain numeric literals. Node checks could not run because Node.js is unavailable in this environment.

## 2026-11-23 — Phase 3 soil-water model and tests

- Added pure ES-module unit conversions, rounding and percentile helpers; an FAO-56 daily surface balance; annual course demand and area-weighted summaries; one-at-a-time sensitivity ranges; April–September drought-frequency calculation; and daily storage/self-sufficiency functions.
- Recorded the selected 1 April–31 October simulation window, zero initial depletion, April–October irrigation months, pF 2.0 field capacity, pF 4.2 wilting point, constant seasonal Kc and linear-interpolation percentiles in `parameters.json`.
- Added parameter provenance paths to model results, including the shallow-groundwater warning flag; expanded methods, assumptions and data-source documentation for the equations, conventions and current data limitations.
- Added hand-worked 10-day cases, per-day mass-balance and depletion-limit checks, irrigation-month and wetter-climate checks, course/sensitivity/storage/drought tests, plus a CSV/JSON Excel-reference loader. The reference comparison has a clear skip while `tests/cases/` has no CSV files.
- Evidence: all 12 non-reference test cases passed in a browser-executed harness; the synthetic Excel CSV and sidecar path also passed, and the empty-case skip path was verified. JSON conventions and the browser data loader passed. `node --test tests/` could not run because Node.js is not installed in this environment.

## 2026-11-25 — Fix: parameter sources as registry keys

- The v0.1.0 parameter entry put full citations in `source`, but `loadData.js` requires `source` to be a key in `data/meta.json`, so the app failed to load. Each `source` is now a registry key (e.g. `aamlid2016`); the full citation and the table/page are kept at the start of `note` ("Source detail: …"). Added 13 entries to the `meta.json` source registry and the Staringreeks URL.
- `seepageMmPerDay` note now starts with the required `TODO(team): source needed` text.
- Evidence: loader validates all datasets; `node --test` model tests pass (Phase 4 pipeline test still failing, see Phase 4).
