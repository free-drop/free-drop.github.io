# Free Drop

**Every drop should have a job.** Free Drop is a free web tool for Dutch golf courses. A greenkeeper or course manager enters a postcode and a few facts about the course and gets a short situation report: how much irrigation water the course needs in a normal year (P50), a 1-in-10 dry year (P90) and a year like 2018; how actual use compares; how far an existing pond goes; and which measures from the NGF guide *Duurzaam waterbeheer, een handreiking* fit the course.

It was built in the University of Twente minor *From Prototype to Society* (Module 10, 2026) for De WaterBank and the Nederlandse Golf Federatie. Version **3.0.0-rc.5** is a test release: results are for testing and discussion, not for decisions.

## How it works

- Daily FAO-56 soil-water balance for greens, tees, fairways and other turf, driven by KNMI precipitation and Makkink reference evaporation from the nearest eligible station (1991 to the latest season) and Staringreeks soil properties.
- Every parameter in `data/parameters.json` is either sourced, a stated assumption or a placeholder, and the report lists the ones it used.
- Runs entirely in the browser. Answers stay in the browser's local storage; only the optional address search contacts PDOK.

## Run it locally

No build step. From the repository root:

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```

(ES modules do not load from `file://`.)

## Tests

```bash
node --test                                   # model, checks, UI helpers, accessibility, performance
python3 -m unittest pipeline/test_pipeline.py pipeline/test_kdp_downloader.py
```

## Repository map

| Folder | Contents |
|---|---|
| `index.html`, `css/`, `assets/` | The page, styles, fonts and images |
| `js/model/` | Pure, tested model: water balance, demand, storage, checks, sources, suggestions |
| `js/data/` | Data loading and validation, climate format, location and station matching, live-data fallback |
| `js/ui/` | Page modules (`pages/`), report sections, review, CSV export |
| `js/app/` | Router, saved state, error handler |
| `data/` | Parameters, soils, stations, climate per station, postcodes, questions, solutions, weights, source registry |
| `pipeline/` | Offline scripts that download KNMI data and rebuild `data/` (see `pipeline/README.md`) |
| `proxy/` | Optional live-data proxy for the KNMI Data Platform (not deployed) |
| `tests/` | Node tests; `tests/cases/private/` holds course data and is git-ignored |
| `docs/` | Documentation (below) |

## Documentation

- `docs/methods.md`: equations, checks, storage, station rules, hardening
- `docs/assumptions.md`: every placeholder and assumption with its effect on a typical course
- `docs/data-sources.md`: sources, versions, access dates and licences
- `docs/validation-log.md`: sense checks and comparisons with real courses
- `docs/handover.md`: yearly update, who decides what, open decisions, manual test script
- `docs/deploy.md`: publishing on GitHub Pages or Netlify
- `docs/magic-numbers.md`: remaining hard-coded values and proposals
- `docs/changelog.md`: from the v1 prototype to v3

## Data and licences

Climate data: KNMI, CC BY 4.0. Soil data: Heinen, Bakker & Wösten (2020), Staringreeks update 2018. Address search: PDOK Locatieserver. See `docs/data-sources.md` for details and open checks.
