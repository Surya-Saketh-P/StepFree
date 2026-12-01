import fs from 'node:fs/promises';
import path from 'node:path';
import { loadFixtureFeeds } from '../src/feeds/mta';
import { matchEquipmentToStations } from '../src/feeds/match';
import { computeStationStatuses } from '../src/feeds/status';
import {
  BUNDLED_GRAPH,
  BUNDLED_GRAPH_INDEX,
  KNOWN_EXTERNAL_STOP_IDS,
} from '../src/routing/bundledGraph';
import { planJourneys } from '../src/routing/plan';
import type { FeedHealth, Station, StationStatus } from '../src/types';

interface CandidateDemoPair {
  origin: Station;
  destination: Station;
  transferStation: Station;
  baselineMinutes: number;
  detourMinutes: number;
  deltaMinutes: number;
  baselineLines: string[];
  detourLines: string[];
  detourNote: string;
  score: number;
}

function isHubPreference(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('union sq')) return 30;
  if (lower.includes('herald sq')) return 25;
  if (lower.includes('atlantic')) return 20;
  if (lower.includes('lexington')) return 18;
  if (lower.includes('jay st')) return 15;
  if (lower.includes('fulton')) return 12;
  return 0;
}

async function main() {
  // Base statuses from recorded live snapshot (tick 0 = real active outages only)
  const fixture = loadFixtureFeeds(0);
  const matched = matchEquipmentToStations(
    fixture.equipments,
    BUNDLED_GRAPH.stations,
    BUNDLED_GRAPH.routes,
    KNOWN_EXTERNAL_STOP_IDS,
  );
  const nowMs = Date.now();
  const health: FeedHealth = {
    lastSuccess: nowMs,
    lastAttempt: nowMs,
    stale: false,
    error: null,
    mode: 'fixture',
  };
  const baseComputed = computeStationStatuses({
    stations: BUNDLED_GRAPH.stations,
    equipmentByStation: matched.byStationId,
    outages: fixture.outages,
    feedHealth: health,
    unmatchedStationIds: matched.unmatchedStationIds,
    nowMs,
  });

  const activeStations = BUNDLED_GRAPH.stations.filter(
    (s) => s.routes.length > 0 && baseComputed.statuses[s.id] !== 'out',
  );

  // Deduplicate by station name+id, limit search cleanly across active accessible stations
  const candidates: CandidateDemoPair[] = [];

  for (const origin of activeStations) {
    for (const dest of activeStations) {
      if (origin.id === dest.id || origin.complexId === dest.complexId) continue;

      const baseline = planJourneys(
        BUNDLED_GRAPH_INDEX,
        { lat: origin.lat, lng: origin.lng, stationId: origin.id },
        { lat: dest.lat, lng: dest.lng, stationId: dest.id },
        baseComputed.statuses,
      );
      if (baseline.noRoute || baseline.journeys.length === 0) continue;

      const fastest = baseline.journeys[0]!;
      const transferLegs = fastest.legs.filter((l) => l.kind === 'transfer');
      if (transferLegs.length !== 1) continue;

      const transferStationId = transferLegs[0]!.from;
      const transferStation = BUNDLED_GRAPH_INDEX.stationById.get(transferStationId);
      if (!transferStation) continue;
      if (
        transferStation.complexId === origin.complexId ||
        transferStation.complexId === dest.complexId
      ) {
        continue;
      }

      // Fail ALL stations in that transfer station (or just that transfer station id)
      const failedStatuses: Record<string, StationStatus> = {
        ...baseComputed.statuses,
        [transferStation.id]: 'out',
      };
      const reroute = planJourneys(
        BUNDLED_GRAPH_INDEX,
        { lat: origin.lat, lng: origin.lng, stationId: origin.id },
        { lat: dest.lat, lng: dest.lng, stationId: dest.id },
        failedStatuses,
        {
          outageDetails: {
            ...baseComputed.outageDetails,
            [transferStation.id]: [
              {
                stationId: transferStation.id,
                stationName: transferStation.name,
                equipmentId: 'DEMO-SIM',
                equipmentDescription: 'Platform elevator',
                since: '12/01/2026 12:00:00 PM',
                estimatedReturn: 'Unknown (Simulated)',
                source: 'simulated',
              },
            ],
          },
        },
      );

      if (reroute.noRoute || reroute.journeys.length === 0) continue;
      const alt = reroute.journeys[0]!;
      const delta = alt.totalMinutes - fastest.totalMinutes;
      if (delta < 1 || delta > 15) continue;

      // Ensure alternative actually uses a different route sequence (not just walking across complex)
      const baseLines = fastest.legs.filter((l) => l.kind === 'ride').map((l) => l.route ?? '');
      const altLines = alt.legs.filter((l) => l.kind === 'ride').map((l) => l.route ?? '');
      if (baseLines.join('>') === altLines.join('>')) continue;

      const score =
        isHubPreference(transferStation.name) +
        (delta >= 2 && delta <= 10 ? 20 : 5) +
        (fastest.totalMinutes >= 12 && fastest.totalMinutes <= 28 ? 10 : 0);

      candidates.push({
        origin,
        destination: dest,
        transferStation,
        baselineMinutes: fastest.totalMinutes,
        detourMinutes: alt.totalMinutes,
        deltaMinutes: delta,
        baselineLines: baseLines,
        detourLines: altLines,
        detourNote: alt.notes[0]?.text ?? '',
        score,
      });
    }
  }

  candidates.sort(
    (a, b) => b.score - a.score || a.deltaMinutes - b.deltaMinutes || a.baselineMinutes - b.baselineMinutes,
  );

  const chosen = candidates[0];
  if (!chosen) {
    throw new Error('No qualifying demo route found where failing transfer station yields +1..+15 min step-free alternative.');
  }

  const demoDoc = `# StepFree NYC — Demo Walkthrough

## Demo Route (+${chosen.deltaMinutes} min step-free alternative)
- **Origin:** \`${chosen.origin.name} (${chosen.origin.routes.join(' ')})\` — Station ID \`${chosen.origin.id}\`
- **Destination:** \`${chosen.destination.name} (${chosen.destination.routes.join(' ')})\` — Station ID \`${chosen.destination.id}\`
- **Fastest baseline route:** **${chosen.baselineMinutes} min** via lines **${chosen.baselineLines.join(' → ')}** (transfers at **${chosen.transferStation.name}**)
- **Station to fail in Demo Mode:** \`${chosen.transferStation.name}\` (Station ID \`${chosen.transferStation.id}\`)
- **Rerouted step-free alternative:** **${chosen.detourMinutes} min** (**+${chosen.deltaMinutes} min**) via lines **${chosen.detourLines.join(' → ')}**
- **Explanation note:** \`${chosen.detourNote}\`

## Other Tested Route Pairs
${candidates
  .slice(0, 5)
  .map(
    (c, i) =>
      `${i + 1}. **${c.origin.name} (${c.origin.routes.join('/')}) → ${c.destination.name} (${c.destination.routes.join('/')})**: ${c.baselineMinutes} min (${c.baselineLines.join('→')}, transfer at **${c.transferStation.name}**) → fails → **${c.detourMinutes} min** (+${c.deltaMinutes} min, ${c.detourLines.join('→')})`,
  )
  .join('\n')}

## Walkthrough Flow
| Time | Beat | Screen |
| --- | --- | --- |
| 0:00–0:20 | Intro: *"The app said step-free. The elevator was out."* | Home screen |
| 0:20–0:40 | Live status: *"A broken elevator isn't a delay — it's a closed road."* | Home Map with live green OK / red X / amber ! chips & legend |
| 0:40–1:10 | Plan **${chosen.origin.name}** to **${chosen.destination.name}**. Show up to 3 routes with line bullets and detour notes. | Plan → Results screen |
| 1:10–1:40 | Tap **Start trip**. Enable Demo Mode (env flag or 5 taps on header). Tap **Simulate elevator outage at ${chosen.transferStation.name}**. Alert banner, haptic, and screen-reader announcement fire. Tap **Find new step-free route** → switches to the **${chosen.detourMinutes} min** (**+${chosen.deltaMinutes} min**) detour. | Active Trip screen with Demo panel & SIMULATED badge |
| 1:40–2:00 | Open station detail, submit a report, and view feed attribution in Settings. | Station Detail → Report → Settings |

## Key Screens
1. **Home / Map (\`/\`):** Midtown Manhattan with live green \`OK\`, red \`X\`, amber \`!\` markers, legend, and \`"Updated N s ago"\`.
2. **Plan (\`/plan\`):** \`${chosen.origin.name}\` → \`${chosen.destination.name}\` with max walk \`800 m\`.
3. **Results (\`/results\`):** Navy 5px polyline, grey alternative, GTFS line bullets, and explained detour card.
4. **Active Trip Reroute (\`/trip\`):** \`SIMULATED\` banner \`"Elevator out at ${chosen.transferStation.name}. This route is no longer step-free."\` with Demo panel visible.
5. **Station Detail (\`/station/[id]\`):** Per-elevator status, MTA travel alternative, and oversized \`"Report an issue"\` / \`"Confirm working again"\` buttons.
`;

  await fs.writeFile(path.resolve(process.cwd(), 'docs/DEMO.md'), demoDoc, 'utf8');
  console.log(`Found ${candidates.length} qualifying demo pairs.`);
  console.log(
    `Selected: ${chosen.origin.name} (${chosen.origin.id}) -> ${chosen.destination.name} (${chosen.destination.id})`,
  );
  console.log(
    `Fail station: ${chosen.transferStation.name} (${chosen.transferStation.id}) | Baseline ${chosen.baselineMinutes}m (${chosen.baselineLines.join('->')}) -> Detour ${chosen.detourMinutes}m (+${chosen.deltaMinutes}m, ${chosen.detourLines.join('->')})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
