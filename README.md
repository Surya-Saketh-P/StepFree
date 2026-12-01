# StepFree NYC

**Google Maps tells you the fastest route. StepFree tells you the possible one.**

StepFree NYC is a React Native (Expo + TypeScript) subway navigator for New York City that treats broken elevators like closed roads. It plans trips over a step-free-only subway graph built from MTA static GTFS and NY Open Data station accessibility records, checks live MTA elevator outages every 45 seconds, explains detours in plain English, and alerts riders to reroute mid-trip if an elevator goes out ahead.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system layout.

---

## Quick Start (Offline / Fixture Mode)

You can run StepFree NYC right away in Expo Go with recorded MTA fixtures (`EXPO_PUBLIC_FIXTURE_MODE=true`) and local station search — no external API keys needed:

1. **Prerequisites:** Node 20+, npm, and **Expo Go** on iOS or Android.
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   Set these flags in `.env` for offline fixture playback and on-demand simulated outages:
   ```env
   EXPO_PUBLIC_FIXTURE_MODE=true
   EXPO_PUBLIC_DEMO_MODE=true
   ```
   *(Optional: add `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` if you want native Google Maps SDK tiles and Google Places/Directions. When left blank, StepFree automatically uses a keyless Leaflet + CARTO/OpenStreetMap map, Photon NYC street search, and OSRM walking directions with estimated fallback.)*
4. **Run tests:**
   ```bash
   npm test
   ```
5. **Launch in Expo Go:**
   ```bash
   npx expo start
   ```
   Scan the QR code with Expo Go (Android) or the Camera app (iOS).

---

## Environment Variables

Copy `.env.example` to `.env` (`.env` is git-ignored):

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | *(empty)* | Google Maps SDK (Android/iOS), Places API (New), Directions API (walking legs only). Restrict key to those APIs. |
| `EXPO_PUBLIC_MTA_API_KEY` | *(empty)* | Optional `x-api-key` for MTA feeds (unauthenticated access currently works). |
| `EXPO_PUBLIC_FIXTURE_MODE` | `false` | `true` serves recorded MTA equipment/outage JSON (`src/data/fixtures/`) with zero network calls and replays a recorded outage on a loop, labelled `Fixture`. |
| `EXPO_PUBLIC_DEMO_MODE` | `false` | `true` (or **5 taps on the "StepFree NYC" title** in-app) opens the Demo panel to inject labelled `SIMULATED` outages on demand. |
| `EXPO_PUBLIC_FIREBASE_API_KEY` (+ project vars) | *(empty)* | Optional. Enables shared community reports via Firestore REST API. |

### Community Reports Storage
- **Default (`LocalReportsStore`)**: When Firebase environment variables are empty, community reports are saved locally on-device in `AsyncStorage`.
- **Shared (`FirebaseReportsStore`)**: Activates automatically when `EXPO_PUBLIC_FIREBASE_API_KEY` and `EXPO_PUBLIC_FIREBASE_PROJECT_ID` are set.
- Reports are rate-limited to 5/hour/device, expire after 6 hours, and never disable routing on their own (2+ distinct broken reports within 60 minutes mark an `in-service` station `unverified`).

---

## Scripts

- `npm test` — Run Vitest unit and integration tests
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — Expo ESLint check
- `npm run record-fixtures` — Fetch MTA elevator feeds, static GTFS zip, and NY Open Data station CSV into `src/data/fixtures/`
- `npm run build-graph` — Rebuild `src/data/graph.json`, `src/data/stations.json`, `docs/DATA_NOTES.md`, and `docs/UNMATCHED.md`
- `npm run pick-demo-route` — Find an accessible transfer route with a nearby step-free alternative and update `docs/DEMO.md`

---

## Data Attribution & Disclaimer

- **Sources:** MTA Static GTFS Subway Schedule, MTA NYCT Elevator & Escalator Equipment/Outage JSON feeds (`api-endpoint.mta.info`), and NY State Open Data MTA Subway Stations CSV (`data.ny.gov`).
- **Attribution:** StepFree NYC is an independent project and is not affiliated with, licensed, or endorsed by the MTA.
- **Safety Disclaimer:** Decision support only. Information may be incomplete. Check with station staff or the MTA for critical journeys.
