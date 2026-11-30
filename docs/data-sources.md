# Data sources

## Release 3.0.0-rc.1: versions, access dates and licences

| Dataset in Free Drop | Source | Version / built | Accessed | Licence | Status |
|---|---|---|---|---|---|
| `data/climate/*.json`, `data/stations.json` (daily RH, EV24; station names and coordinates) | KNMI daily station data (daggegevens script service) | built 2026-11-26; seasons up to 2026 | 2026-11-26 | **CC BY 4.0.** KNMI Data Platform, dataset "Meteo data - daily quality controlled climate data KNMI, the Netherlands" (`etmaalgegevensKNMIstations` v1): "License: Creative Commons Attribution 4.0 [Open Data]" (https://dataplatform.knmi.nl/dataset/groups/etmaalgegevensknmistations-1, checked 2026-11-26). Same licence on data.overheid.nl ("License CC-BY (4.0)"). | Verified. Attribution "Source: KNMI" is shown in the report's weather line. |
| Current-season climate (Phase 9, off by default) | KNMI Data Platform Open Data API | dataset name/version `TODO(team)` in `proxy/worker.js` | — | CC BY 4.0 (as above) | Not deployed. Needs an API key. |
| `data/soils.json` (B-block θ(h) values) | Heinen, Bakker & Wösten (2020), Staringreeks update 2018, WENR Rapport 2978, Tabel 3 | built 2026-11-25 | 2026-11-25 | Published report; values cited, not redistributed as a dataset | Each row still to be checked against Tabel 3 (see Phase 4). |
| `data/postcodes.json` (pc4 centroids) | Carried over from the prototype | version 0.0.0 lineage; station links rebuilt 2026-11-26 | — | `TODO(team)`: original source and licence unknown | Unverified. Replace with a documented pc4 source (e.g. CBS/PDOK) before public release. |
| `data/waterschappen.json`, `data/coastline.json` (boundaries, map shapes, drought labels) | Carried over from the prototype | 0.0.0 | — | `TODO(team)`: unknown | Unverified; drought labels are not used by the model. |
| Address search (optional, live) | PDOK Locatieserver free search API v3.1 (Kadaster) | live service | at use | `TODO(team)`: confirm PDOK terms of use. Only the address text typed by the user is sent; results are not stored except the chosen coordinates. | Optional; the postcode route works without it. |
| `data/parameters.json` | Literature listed below and team choices | 0.1.0, built 2026-11-25 | see each parameter note | Citations only | See `docs/assumptions.md`. |

KNMI note: KNMI announced that the daggegevens script service stops at the end of 2026; from the 2027 season the download must use the KNMI Data Platform (`pipeline/01b_download_kdp.py`, API key in `KNMI_KDP_API_KEY`). See `docs/handover.md`.

## Phase 2 inventory

The postcode centroids, simplified waterschap boundaries, coastline/map shapes, drought labels, questions, solutions, and prototype scores were moved from the legacy app to JSON without adding new source claims. Their original attribution comments are not sufficient to establish version, licence, date, or source URLs; the source registry therefore remains empty pending team verification.

`soils.json` and KNMI station results are empty until the offline pipeline is run. `sources.json`, MCDA criteria, and future model parameters contain explicitly labelled placeholders and are not represented as sourced evidence.

## Phase 3 model conventions

The pF 2.0 field-capacity reference, pF 4.2 wilting-point reference, April–October season, constant seasonal Kc, and linear-interpolation percentiles are team-selected modeling conventions recorded in `parameters.json`; they are not external source claims. No soil measurements or Excel reference cases have been added in this phase.

## Physical parameters (entered 2026-11-25)

| Author(s) | Year | Title | Location in source |
|---|---:|---|---|
| Aamlid, T.S., Knox, J.W., Riley, H., Kvalbein, A. & Pettersen, T. | 2016 | Crop coefficients, growth rates and quality of cool-season turfgrasses | Journal of Agronomy and Crop Science 202(1), pp. 69-80, Table 4 |
| Poro, J., Ebdon, J. & DaCosta, M. | 2012 | Efficient irrigation for recreational turf in the cool-humid Northeast: II. Summer rooting | ASA-CSSA-SSSA Annual Meeting, poster 366-20 |
| Allen, R.G., Pereira, L.S., Raes, D. & Smith, L. | 1998 | Crop evapotranspiration | FAO Irrigation and Drainage Paper 56, Table 22 |
| Irrigation Association; Walters, R. | 2024/2011 | Certified Golf Irrigation Auditor manual / Stewardship coefficient; golf audit guidance | Vogt, M.D. (2024), GCM article; Walters (2011), technical paper |
| Feddes, R.A. | 1987 | Crop factors in relation to Makkink reference-crop evapotranspiration | TNO Proceedings and Information No. 39, Tables 2-3 |
| Murphy, J.A. | 2002 | Best management practices for irrigating golf course turf | Rutgers Cooperative Extension Bulletin E278 |
| New York State Golf Course Environmental Program | — | New York State Golf BMPs | Section 4.5, Irrigation management decisions |
| USGA | 2018 | Recommendations for a Method of Putting Green Construction | Table 4, p. 11 |
| Heinen, M., Bakker, G. & Wösten, J.H.M. | 2020 | Staringreeks update 2018 | WENR Rapport 2978, Tabel 3, p. 20 |
| Bertelkamp, C., Hofman-Caris, R., Roelandse, A., van der Aa, R. & van der Hoek, J.P. | 2017 | Regenwater als bron voor drinkwater in Nederland: een haalbare kaart? | H2O-Online, p. 2 |
| KNMI | 2018 | De droogte van 2018 | Table 4.1, p. 27 |
| Shaddox, T.W., Unruh, J.B., Johnson, M.E., Brown, C.D. & Stacey, G. | 2023 | Land-use and energy practices on U.S. golf courses | HortTechnology 33(3), pp. 296-304 |
| De Boer, B. | 2020 | Maak de borst maar nat | Greenkeeper 3/2020, pp. 32-37 |

## Phase 4 lean pipeline

| Author(s) | Year | Title | Location in source |
|---|---:|---|---|
| Royal Netherlands Meteorological Institute (KNMI) | — | Daily station observations RH and EV24 | KNMI daily-data service: POST request fields `start`, `end`, `vars=RH:EV24`, `stns` |
| Heinen, M., Bakker, G. & Wösten, J.H.M. | 2020 | Staringreeks update 2018 | WENR Rapport 2978, Tabel 3, p. 20 |
| BRO | — | Soil map viewer | BRO soil map viewer; test-course assignments are deferred until each course is checked |

## Phase 7 location sources

| Source | Data used | Access |
|---|---|---|
| KNMI | Daily RH precipitation and EV24 reference evaporation; station name and coordinates | [KNMI daily-data service](https://www.daggegevens.knmi.nl/klimatologie/daggegevens); requested per station or for all stations returning both variables |
| PDOK / Kadaster | Optional Dutch address suggestions, postcodes, and WGS84 address centroids | [PDOK Locatieserver free search API](https://api.pdok.nl/bzk/locatieserver/search/v3_1/free); query filtered to `type:adres`, maximum five results, 4-second timeout |

The PDOK service is optional and is never needed for postcode-based operation. Address coordinates are used only to select the nearest eligible KNMI station and are saved with the postcode and station, not the entered address text. The Phase 7 location table labels KNMI, `staring2018`, `bro-soil-map`, and water-board data as the respective sources; soil and groundwater details are only reported when a test-course record was manually checked.
