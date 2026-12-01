# StepFree NYC — Demo Walkthrough

## Demo Route (+2 min step-free alternative)
- **Origin:** `57 St-7 Av (N Q R W)` — Station ID `R14`
- **Destination:** `6 Av (L)` — Station ID `L02`
- **Fastest baseline route:** **18 min** via lines **Q → L** (transfers at **14 St-Union Sq**)
- **Station to fail in Demo Mode:** `14 St-Union Sq` (Station ID `R20`)
- **Rerouted step-free alternative:** **20 min** (**+2 min**) via lines **M**
- **Explanation note:** `Avoids 14 St-Union Sq: Platform elevator out since 12:00 PM; MTA estimate back Unknown (Simulated). Adds 2 min.`

## Other Tested Route Pairs
1. **57 St-7 Av (N/Q/R/W) → 6 Av (L)**: 18 min (Q→L, transfer at **14 St-Union Sq**) → fails → **20 min** (+2 min, M)
2. **14 St (A/C/E) → Times Sq-42 St (N/Q/R/W)**: 21 min (L→Q, transfer at **14 St-Union Sq**) → fails → **23 min** (+2 min, A→B→Q)
3. **34 St-Herald Sq (B/D/F/M) → Lorimer St (L)**: 21 min (N→L, transfer at **14 St-Union Sq**) → fails → **23 min** (+2 min, M→L)
4. **8 Av (L) → 57 St-7 Av (N/Q/R/W)**: 21 min (L→Q, transfer at **14 St-Union Sq**) → fails → **23 min** (+2 min, A)
5. **14 St (A/C/E) → Times Sq-42 St (GS)**: 24 min (L→Q, transfer at **14 St-Union Sq**) → fails → **26 min** (+2 min, A→B→Q)

## Walkthrough Flow
| Time | Beat | Screen |
| --- | --- | --- |
| 0:00–0:20 | Intro: *"The app said step-free. The elevator was out."* | Home screen |
| 0:20–0:40 | Live status: *"A broken elevator isn't a delay — it's a closed road."* | Home Map with live green OK / red X / amber ! chips & legend |
| 0:40–1:10 | Plan **57 St-7 Av** to **6 Av**. Show up to 3 routes with line bullets and detour notes. | Plan → Results screen |
| 1:10–1:40 | Tap **Start trip**. Enable Demo Mode (env flag or 5 taps on header). Tap **Simulate elevator outage at 14 St-Union Sq**. Alert banner, haptic, and screen-reader announcement fire. Tap **Find new step-free route** → switches to the **20 min** (**+2 min**) detour. | Active Trip screen with Demo panel & SIMULATED badge |
| 1:40–2:00 | Open station detail, submit a report, and view feed attribution in Settings. | Station Detail → Report → Settings |

## Key Screens
1. **Home / Map (`/`):** Midtown Manhattan with live green `OK`, red `X`, amber `!` markers, legend, and `"Updated N s ago"`.
2. **Plan (`/plan`):** `57 St-7 Av` → `6 Av` with max walk `800 m`.
3. **Results (`/results`):** Navy 5px polyline, grey alternative, GTFS line bullets, and explained detour card.
4. **Active Trip Reroute (`/trip`):** `SIMULATED` banner `"Elevator out at 14 St-Union Sq. This route is no longer step-free."` with Demo panel visible.
5. **Station Detail (`/station/[id]`):** Per-elevator status, MTA travel alternative, and oversized `"Report an issue"` / `"Confirm working again"` buttons.
