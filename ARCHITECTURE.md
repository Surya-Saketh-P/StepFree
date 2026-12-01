# StepFree NYC Architecture

StepFree NYC runs **100% on-device** with zero custom backend: a pre-built step-free NYC subway graph is bundled at build time (`scripts/build-graph.ts`), fused with live MTA elevator outage feeds every 45 seconds, and queried by an on-device state-space Dijkstra router.

```
[Bundled Static Graph: src/data/graph.json + stations.json]  <-- built from MTA GTFS + NY Open Data Stations CSV
                         │
                         ▼
[Feed Poller (45s)] ──► [Normalize & Match (src/feeds)] ──► [Station Status: in-service / out / unverified]
   ▲ (Live MTA JSON / Fixture Mode / Demo Mode)                         │
   └────────────────── [AsyncStorage Cache + Zustand] ◄─────────────────┤
                                                                        ▼
[Expo Router UI + Accessibility (app/)] ◄──► [Trip Guard (replan.ts)] ◄── [State-Space Dijkstra (src/routing)]
   │                                                                        ▲
   ├──► [Maps & Routing UI: Keyless Leaflet/CARTO/Photon/OSRM (or Google Maps if key set)]   │
   └──► [ReportsStore: Local AsyncStorage default | Firestore REST optional]
```

- **Graph (`src/data/graph.json`)**: 90 fully ADA-accessible core stations (`ADA=1`), 326 ride edges, 730 intra-complex transfer edges, 24 GTFS routes.
- **Router (`src/routing/`)**: State-space `(stationId, routeId)` Dijkstra where `out` stations are never boarded, alighted, or transferred at, but can be ridden through.
- **Honesty & Safety**: Stale (>3 min), failed, or unmatched feeds yield `unverified` (amber); impossible routes fall back to an explicitly labelled `requiresAssistance` option.
