# Validation log

| Date | What was tested | Result | What changed | Evidence (file or commit) |
|---|---|---|---|---|
| 2026-11-25 | First real-data sense check, typical 18-hole course, station 290, soil B01, 1991–2025 | P50 38,556 m³ (2.1× Lumbricus ~18,000 m³, outside factor 2); 2018 64,339 m³ (within factor 2). Station deficits plausible: median 160 mm, 2018 321 mm (KNMI national 309 mm). | No parameter changes. Likely causes: benchmark not like-for-like (100 mm deficit and 18 ha versus median 160 mm and 13.6 ha); model irrigates fairways to full demand while Dutch practice under-waters them; shallow root zones on sand lose rain to drainage. Normalised comparison and course comparison tool added. | commit after Phase 4 real-data run |
