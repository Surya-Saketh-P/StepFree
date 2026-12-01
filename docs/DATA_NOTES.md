# Data Notes & Accessibility Audit

Generated at: `2026-12-01T09:22:45.611Z`  
Coverage bbox: `south=40.675, north=40.835, west=-74.03, east=-73.915`

## Summary Coverage Report
- Total subway parent stations (`location_type=1`, `route_type=1`) in bbox: **225**
- Fully ADA-accessible stations (`ADA=1`) in graph: **90**
- Partially accessible stations (`ADA=2`) excluded in v1: **7**
- Directed ride edges (weekday midday, 10:00–15:00): **326**
- Directed transfer edges (intra-complex): **730**
- Subway routes included: **24** (`1, 2, 3, 4, 5, 6, 7, 6X, 7X, A, B, C, D, E, F, G, GS, J, L, M, N, Q, R, W`)
- Largest connected component: **89 / 90 (98.9%)** across **2** component(s)
- Stations with zero midday ride edges: S01 (Franklin Av)

## GTFS `wheelchair_boarding` vs MTA Stations CSV `ADA` Cross-Check
- **Note:** MTA static GTFS `stops.txt` does **not** include a `wheelchair_boarding` column (`stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station`). Station accessibility therefore relies on the canonical NY Open Data `MTA_Subway_Stations.csv` `ADA` column (`1` = accessible, `0` = not accessible, `2` = partially accessible).

## Partially Accessible Stations Excluded in v1 (`ADA=2`)
- `233` **Hoyt St** (2 3): Outbound only
- `626` **86 St** (4 5 6): Uptown local only
- `633` **28 St** (6): Downtown only
- `A25` **50 St** (C E): Downtown only
- `A33` **Spring St** (C E): Downtown only
- `F09` **Court Sq-23 St** (E F): Manhattan-bound only
- `R15` **49 St** (N R W): Uptown only

## Simplifications & Known Limitations (v1)
1. **Intra-complex transfers assumed step-free:** Any interchange between two `ADA=1` accessible stations sharing a `Complex ID` is modeled as a valid step-free transfer (`min_transfer_time` from `transfers.txt` in minutes, or `3 min` default, plus `3 min` average wait). Individual mezzanine/corridor accessibility notes are deferred to the roadmap.
2. **Station-centre coordinates:** `stations.json` uses parent-station coordinates from GTFS/CSV rather than individual elevator street entrance coordinates. Walking legs start/end at the station centre.
3. **Core bounding box & weekday midday schedule:** Default build covers Manhattan south of ~125th St, Downtown Brooklyn, and Long Island City (`40.675..40.835, -74.03..-73.915`) on weekday midday service (10:00–15:00); 0 segment gaps crossing outside the bbox were omitted.
4. **Derived complex IDs:** All accessible stations had an explicit `Complex ID` in `MTA_Subway_Stations.csv`.
