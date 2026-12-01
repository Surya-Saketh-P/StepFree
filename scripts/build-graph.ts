import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { parse } from 'csv-parse/sync';
import {
  AVERAGE_TRANSFER_WAIT_MINUTES,
  DEFAULT_GRAPH_BBOX,
  DEFAULT_MIN_TRANSFER_MINUTES,
} from '../src/routing/constants';
import { matchEquipmentToStations } from '../src/feeds/match';
import { normalizeEquipments } from '../src/feeds/normalize';
import type {
  MtaRawEquipment,
  RideEdge,
  RouteMeta,
  Station,
  SubwayGraph,
  TransferEdge,
} from '../src/types';

interface Bbox {
  south: number;
  north: number;
  west: number;
  east: number;
}

interface CsvStationRow {
  'GTFS Stop ID': string;
  'Station ID': string;
  'Complex ID': string;
  Division: string;
  Line: string;
  'Stop Name': string;
  Borough: string;
  'Daytime Routes': string;
  'GTFS Latitude': string;
  'GTFS Longitude': string;
  ADA: string;
  'ADA Northbound': string;
  'ADA Southbound': string;
  'ADA Notes': string;
}

interface GtfsStop {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
  location_type: string;
  parent_station: string;
  wheelchair_boarding?: string;
}

interface GtfsRoute {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: string;
  route_color: string;
  route_text_color: string;
}

interface GtfsTrip {
  route_id: string;
  trip_id: string;
  service_id: string;
}

interface GtfsStopTime {
  trip_id: string;
  stop_id: string;
  arrival_time: string;
  departure_time: string;
  stop_sequence: string;
}

interface GtfsTransfer {
  from_stop_id: string;
  to_stop_id: string;
  transfer_type: string;
  min_transfer_time: string;
}

function parseBboxArg(argv: string[]): Bbox {
  const idx = argv.indexOf('--bbox');
  if (idx === -1 || !argv[idx + 1]) {
    return { ...DEFAULT_GRAPH_BBOX };
  }
  const parts = argv[idx + 1]!.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    throw new Error('Invalid --bbox format. Expected: --bbox south,north,west,east');
  }
  return {
    south: parts[0]!,
    north: parts[1]!,
    west: parts[2]!,
    east: parts[3]!,
  };
}

function inBbox(lat: number, lng: number, bbox: Bbox): boolean {
  return lat >= bbox.south && lat <= bbox.north && lng >= bbox.west && lng <= bbox.east;
}

function parseGtfsTimeSeconds(hms: string): number {
  const parts = hms.trim().split(':');
  if (parts.length !== 3) return NaN;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = Number(parts[2]);
  return h * 3600 + m * 60 + s;
}

function roundUpHalfMin(minutes: number): number {
  const rounded = Math.ceil(minutes * 2) / 2;
  return Math.max(0.5, rounded);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function deriveComplexesFromTransfers(
  stationIds: string[],
  transfers: GtfsTransfer[],
): Map<string, string> {
  const parent = new Map<string, string>();
  for (const id of stationIds) parent.set(id, id);

  const find = (x: string): string => {
    let cur = x;
    while (parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const t of transfers) {
    if (parent.has(t.from_stop_id) && parent.has(t.to_stop_id)) {
      union(t.from_stop_id, t.to_stop_id);
    }
  }
  const result = new Map<string, string>();
  for (const id of stationIds) result.set(id, `derived-${find(id)}`);
  return result;
}

function largestConnectedComponent(
  stationIds: string[],
  rideEdges: RideEdge[],
  transferEdges: TransferEdge[],
): { largestCount: number; components: string[][] } {
  const adj = new Map<string, Set<string>>();
  for (const id of stationIds) adj.set(id, new Set());
  for (const e of rideEdges) {
    adj.get(e.from)?.add(e.to);
    adj.get(e.to)?.add(e.from);
  }
  for (const e of transferEdges) {
    adj.get(e.from)?.add(e.to);
    adj.get(e.to)?.add(e.from);
  }

  const visited = new Set<string>();
  const components: string[][] = [];
  for (const id of stationIds) {
    if (visited.has(id)) continue;
    const comp: string[] = [];
    const queue = [id];
    visited.add(id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const next of adj.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);
  return {
    largestCount: components[0]?.length ?? 0,
    components,
  };
}

async function main() {
  const bbox = parseBboxArg(process.argv.slice(2));
  const fixturesDir = path.resolve(process.cwd(), 'src/data/fixtures');
  const outDir = path.resolve(process.cwd(), 'src/data');
  const docsDir = path.resolve(process.cwd(), 'docs');

  const csvText = await fs.readFile(path.join(fixturesDir, 'MTA_Subway_Stations.csv'), 'utf8');
  const csvRows = parse(csvText, { columns: true, skip_empty_lines: true }) as CsvStationRow[];
  const csvByStopId = new Map<string, CsvStationRow>();
  for (const row of csvRows) {
    csvByStopId.set(row['GTFS Stop ID'].trim(), row);
  }

  const zip = new AdmZip(path.join(fixturesDir, 'gtfs_subway.zip'));
  const stops = parse(zip.readAsText('stops.txt'), {
    columns: true,
    skip_empty_lines: true,
  }) as GtfsStop[];
  const routesRaw = parse(zip.readAsText('routes.txt'), {
    columns: true,
    skip_empty_lines: true,
  }) as GtfsRoute[];
  const trips = parse(zip.readAsText('trips.txt'), {
    columns: true,
    skip_empty_lines: true,
  }) as GtfsTrip[];
  const stopTimes = parse(zip.readAsText('stop_times.txt'), {
    columns: true,
    skip_empty_lines: true,
  }) as GtfsStopTime[];
  const transfers = parse(zip.readAsText('transfers.txt'), {
    columns: true,
    skip_empty_lines: true,
  }) as GtfsTransfer[];

  const hasWheelchairBoardingColumn =
    stops.length > 0 && Object.prototype.hasOwnProperty.call(stops[0], 'wheelchair_boarding');

  // Map child stop_id -> parent_station, and parent stop metadata
  const childToParent = new Map<string, string>();
  const parentStops = new Map<string, GtfsStop>();
  for (const s of stops) {
    if (s.location_type === '1') {
      parentStops.set(s.stop_id, s);
    } else if (s.parent_station) {
      childToParent.set(s.stop_id, s.parent_station);
    }
  }

  // Filter subway routes (route_type === '1')
  const subwayRoutes: Record<string, RouteMeta> = {};
  for (const r of routesRaw) {
    if (r.route_type !== '1') continue;
    subwayRoutes[r.route_id] = {
      id: r.route_id,
      shortName: r.route_short_name || r.route_id,
      longName: r.route_long_name || r.route_id,
      color: `#${(r.route_color || '12263F').replace(/^#/, '')}`,
      textColor: `#${(r.route_text_color || 'FFFFFF').replace(/^#/, '')}`,
    };
  }

  // Group stop_times by trip_id (for Weekday subway trips only to keep memory/time tight)
  const weekdaySubwayTrips = new Map<string, GtfsTrip>();
  for (const t of trips) {
    if (t.service_id === 'Weekday' && subwayRoutes[t.route_id]) {
      weekdaySubwayTrips.set(t.trip_id, t);
    }
  }

  const tripStops = new Map<
    string,
    { parentId: string; arrSec: number; depSec: number; seq: number }[]
  >();
  for (const st of stopTimes) {
    if (!weekdaySubwayTrips.has(st.trip_id)) continue;
    const parentId = childToParent.get(st.stop_id) ?? st.stop_id;
    const arrSec = parseGtfsTimeSeconds(st.arrival_time);
    const depSec = parseGtfsTimeSeconds(st.departure_time);
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(arrSec) || Number.isNaN(depSec) || Number.isNaN(seq)) continue;
    let list = tripStops.get(st.trip_id);
    if (!list) {
      list = [];
      tripStops.set(st.trip_id, list);
    }
    list.push({ parentId, arrSec, depSec, seq });
  }

  // Determine weekday midday trips (first stop departure between 10:00:00 and 15:00:00)
  // Also track all subway stations served by route_type=1
  const subwayServedParentIds = new Set<string>();
  const middayTrips: { trip: GtfsTrip; stops: { parentId: string; arrSec: number; depSec: number }[] }[] =
    [];

  for (const [tripId, list] of tripStops.entries()) {
    list.sort((a, b) => a.seq - b.seq);
    for (const item of list) subwayServedParentIds.add(item.parentId);
    const firstDep = list[0]?.depSec;
    if (firstDep !== undefined && firstDep >= 10 * 3600 && firstDep <= 15 * 3600) {
      middayTrips.push({
        trip: weekdaySubwayTrips.get(tripId)!,
        stops: list.map(({ parentId, arrSec, depSec }) => ({ parentId, arrSec, depSec })),
      });
    }
  }

  // Build fallback complex map from transfers.txt
  const derivedComplexes = deriveComplexesFromTransfers(
    Array.from(parentStops.keys()),
    transfers,
  );
  const missingComplexLogs: string[] = [];
  const partialAccessibleNotes: string[] = [];
  const wheelchairMismatches: string[] = [];

  // Identify stations inside bbox and accessible stations
  const inBboxParents: GtfsStop[] = [];
  const accessibleStationsMap = new Map<string, Station>();
  const routeSetsByStation = new Map<string, Set<string>>();

  for (const s of parentStops.values()) {
    if (!subwayServedParentIds.has(s.stop_id)) continue;
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!inBbox(lat, lng, bbox)) continue;
    inBboxParents.push(s);

    const csv = csvByStopId.get(s.stop_id);
    const adaVal = csv ? Number(csv.ADA) : 0;

    if (hasWheelchairBoardingColumn && s.wheelchair_boarding) {
      const gtfsAda = s.wheelchair_boarding === '1';
      const csvAda = adaVal === 1;
      if (gtfsAda !== csvAda) {
        wheelchairMismatches.push(
          `${s.stop_id} (${s.stop_name}): CSV ADA=${adaVal}, GTFS wheelchair_boarding=${s.wheelchair_boarding}`,
        );
      }
    }

    if (adaVal === 2) {
      partialAccessibleNotes.push(
        `- \`${s.stop_id}\` **${csv?.['Stop Name'] ?? s.stop_name}** (${csv?.['Daytime Routes'] ?? ''}): ${csv?.['ADA Notes'] || 'Partially accessible'}`,
      );
      continue;
    }
    if (adaVal !== 1) continue;

    let complexId = csv?.['Complex ID']?.trim();
    if (!complexId) {
      complexId = derivedComplexes.get(s.stop_id) ?? s.stop_id;
      missingComplexLogs.push(`${s.stop_id} (${s.stop_name}) -> ${complexId}`);
    }

    accessibleStationsMap.set(s.stop_id, {
      id: s.stop_id,
      complexId,
      name: csv?.['Stop Name']?.trim() || s.stop_name,
      lat,
      lng,
      routes: [],
      ada: adaVal,
      borough: csv?.Borough?.trim(),
    });
    routeSetsByStation.set(s.stop_id, new Set());
  }

  // Group midday trips by (route_id, patternKey)
  interface PatternAccumulator {
    routeId: string;
    stationSeq: string[];
    trips: { arrSec: number; depSec: number }[][];
  }
  const patterns = new Map<string, PatternAccumulator>();
  for (const { trip, stops: stList } of middayTrips) {
    const seqIds = stList.map((s) => s.parentId);
    const key = `${trip.route_id}::${seqIds.join('>')}`;
    let acc = patterns.get(key);
    if (!acc) {
      acc = { routeId: trip.route_id, stationSeq: seqIds, trips: [] };
      patterns.set(key, acc);
    }
    acc.trips.push(stList.map(({ arrSec, depSec }) => ({ arrSec, depSec })));
  }

  // Build ride edges between consecutive accessible in-bbox stations along each pattern
  const bestRideEdges = new Map<string, RideEdge>();
  let outOfBboxGapCount = 0;

  for (const pattern of patterns.values()) {
    const accessibleIndices: number[] = [];
    for (let i = 0; i < pattern.stationSeq.length; i++) {
      if (accessibleStationsMap.has(pattern.stationSeq[i]!)) {
        accessibleIndices.push(i);
      }
    }

    for (let k = 0; k < accessibleIndices.length - 1; k++) {
      const idxA = accessibleIndices[k]!;
      const idxB = accessibleIndices[k + 1]!;
      const fromId = pattern.stationSeq[idxA]!;
      const toId = pattern.stationSeq[idxB]!;
      if (fromId === toId) continue;

      // Check if an intermediate station is outside the bbox (skip edge if the train exited bbox)
      const intermediateIds = pattern.stationSeq.slice(idxA + 1, idxB);
      const exitedBbox = intermediateIds.some((midId) => {
        const st = parentStops.get(midId);
        return !st || !inBbox(Number(st.stop_lat), Number(st.stop_lon), bbox);
      });
      if (exitedBbox) {
        outOfBboxGapCount++;
        continue;
      }

      const durationsMin: number[] = [];
      for (const tripTimes of pattern.trips) {
        const depA = tripTimes[idxA]?.depSec;
        const arrB = tripTimes[idxB]?.arrSec;
        if (depA !== undefined && arrB !== undefined && arrB >= depA) {
          durationsMin.push((arrB - depA) / 60);
        }
      }
      if (durationsMin.length === 0) continue;

      const medMinutes = roundUpHalfMin(median(durationsMin));
      const via = intermediateIds.map(
        (midId) => csvByStopId.get(midId)?.['Stop Name']?.trim() || parentStops.get(midId)?.stop_name || midId,
      );

      routeSetsByStation.get(fromId)?.add(pattern.routeId);
      routeSetsByStation.get(toId)?.add(pattern.routeId);

      const edgeKey = `${pattern.routeId}::${fromId}::${toId}`;
      const existing = bestRideEdges.get(edgeKey);
      if (!existing || medMinutes < existing.minutes) {
        bestRideEdges.set(edgeKey, {
          from: fromId,
          to: toId,
          route: pattern.routeId,
          minutes: medMinutes,
          via,
        });
      }
    }
  }

  // Finalize station routes sorted cleanly
  const stations: Station[] = Array.from(accessibleStationsMap.values())
    .map((st) => ({
      ...st,
      routes: Array.from(routeSetsByStation.get(st.id) ?? []).sort(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  // Build transfer lookup from transfers.txt (seconds -> minutes)
  const transferLookup = new Map<string, number>();
  for (const t of transfers) {
    if (t.min_transfer_time !== undefined && t.min_transfer_time !== '') {
      const mins = Number(t.min_transfer_time) / 60;
      if (!Number.isNaN(mins) && mins >= 0) {
        transferLookup.set(`${t.from_stop_id}::${t.to_stop_id}`, mins);
      }
    }
  }

  // Group accessible stations by complexId and create transfer edges
  const byComplex = new Map<string, Station[]>();
  for (const st of stations) {
    const group = byComplex.get(st.complexId) ?? [];
    group.push(st);
    byComplex.set(st.complexId, group);
  }

  const transferEdges: TransferEdge[] = [];
  for (const group of byComplex.values()) {
    for (const stA of group) {
      for (const stB of group) {
        const baseWalk =
          transferLookup.get(`${stA.id}::${stB.id}`) ??
          transferLookup.get(`${stB.id}::${stA.id}`) ??
          DEFAULT_MIN_TRANSFER_MINUTES;
        const minutes = roundUpHalfMin(baseWalk + AVERAGE_TRANSFER_WAIT_MINUTES);
        for (const r1 of stA.routes) {
          for (const r2 of stB.routes) {
            if (r1 === r2) continue;
            transferEdges.push({
              from: stA.id,
              to: stB.id,
              fromRoute: r1,
              toRoute: r2,
              minutes,
            });
          }
        }
      }
    }
  }

  const rideEdges = Array.from(bestRideEdges.values());
  const usedRouteIds = new Set<string>();
  for (const e of rideEdges) usedRouteIds.add(e.route);
  const routes: Record<string, RouteMeta> = {};
  for (const rId of Array.from(usedRouteIds).sort()) {
    if (subwayRoutes[rId]) routes[rId] = subwayRoutes[rId]!;
  }

  // Validation checks
  if (stations.length < 40) {
    throw new Error(`Validation failed: only ${stations.length} accessible stations in bbox (< 40)`);
  }
  const accessibleIdSet = new Set(stations.map((s) => s.id));
  for (const edge of rideEdges) {
    if (!accessibleIdSet.has(edge.from) || !accessibleIdSet.has(edge.to)) {
      throw new Error(`Validation failed: ride edge touches inaccessible station (${edge.from} -> ${edge.to})`);
    }
    if (edge.minutes <= 0) {
      throw new Error(`Validation failed: non-positive ride edge minutes on ${edge.route} ${edge.from}->${edge.to}`);
    }
  }
  for (const edge of transferEdges) {
    if (!accessibleIdSet.has(edge.from) || !accessibleIdSet.has(edge.to)) {
      throw new Error(`Validation failed: transfer edge touches inaccessible station (${edge.from} -> ${edge.to})`);
    }
    if (edge.minutes <= 0) {
      throw new Error(`Validation failed: non-positive transfer edge minutes`);
    }
  }

  const connectivity = largestConnectedComponent(
    stations.map((s) => s.id),
    rideEdges,
    transferEdges,
  );
  const coveragePct = (connectivity.largestCount / stations.length) * 100;
  if (coveragePct < 80) {
    console.warn(
      `WARNING: Largest connected component covers ${connectivity.largestCount}/${stations.length} (${coveragePct.toFixed(1)}%) — logging split components.`,
    );
  }

  const generatedAt = new Date().toISOString();
  const knownExternalStopIds = Array.from(parentStops.keys())
    .filter((id) => !accessibleIdSet.has(id))
    .sort();

  const graph: SubwayGraph = {
    generatedAt,
    bbox,
    routes,
    stations,
    rideEdges,
    transferEdges,
    knownExternalStopIds,
  };

  await fs.writeFile(path.join(outDir, 'graph.json'), JSON.stringify(graph, null, 2), 'utf8');
  await fs.writeFile(
    path.join(outDir, 'stations.json'),
    JSON.stringify(stations, null, 2),
    'utf8',
  );

  // Also record ALL in-bbox partially accessible stations from CSV (already collected above)
  const isolatedStations = stations.filter(
    (s) => !rideEdges.some((e) => e.from === s.id || e.to === s.id),
  );

  const dataNotes = `# Data Notes & Accessibility Audit

Generated at: \`${generatedAt}\`  
Coverage bbox: \`south=${bbox.south}, north=${bbox.north}, west=${bbox.west}, east=${bbox.east}\`

## Summary Coverage Report
- Total subway parent stations (\`location_type=1\`, \`route_type=1\`) in bbox: **${inBboxParents.length}**
- Fully ADA-accessible stations (\`ADA=1\`) in graph: **${stations.length}**
- Partially accessible stations (\`ADA=2\`) excluded in v1: **${partialAccessibleNotes.length}**
- Directed ride edges (weekday midday, 10:00–15:00): **${rideEdges.length}**
- Directed transfer edges (intra-complex): **${transferEdges.length}**
- Subway routes included: **${Object.keys(routes).length}** (\`${Object.keys(routes).join(', ')}\`)
- Largest connected component: **${connectivity.largestCount} / ${stations.length} (${coveragePct.toFixed(1)}%)** across **${connectivity.components.length}** component(s)
${isolatedStations.length > 0 ? `- Stations with zero midday ride edges: ${isolatedStations.map((s) => `${s.id} (${s.name})`).join(', ')}` : '- All accessible stations have active midday ride edges.'}

## GTFS \`wheelchair_boarding\` vs MTA Stations CSV \`ADA\` Cross-Check
${
  hasWheelchairBoardingColumn
    ? wheelchairMismatches.length > 0
      ? wheelchairMismatches.map((m) => `- ${m}`).join('\n')
      : '- No mismatches between GTFS \`wheelchair_boarding\` and MTA Stations CSV \`ADA\`.'
    : '- **Note:** MTA static GTFS \`stops.txt\` does **not** include a \`wheelchair_boarding\` column (`stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station`). Station accessibility therefore relies on the canonical NY Open Data \`MTA_Subway_Stations.csv\` \`ADA\` column (`1` = accessible, `0` = not accessible, `2` = partially accessible).'
}

## Partially Accessible Stations Excluded in v1 (\`ADA=2\`)
${partialAccessibleNotes.length > 0 ? partialAccessibleNotes.join('\n') : '- None inside default bbox.'}

## Simplifications & Known Limitations (v1)
1. **Intra-complex transfers assumed step-free:** Any interchange between two \`ADA=1\` accessible stations sharing a \`Complex ID\` is modeled as a valid step-free transfer (\`min_transfer_time\` from \`transfers.txt\` in minutes, or \`3 min\` default, plus \`3 min\` average wait). Individual mezzanine/corridor accessibility notes are deferred to the roadmap.
2. **Station-centre coordinates:** \`stations.json\` uses parent-station coordinates from GTFS/CSV rather than individual elevator street entrance coordinates. Walking legs start/end at the station centre.
3. **Core bounding box & weekday midday schedule:** Default build covers Manhattan south of ~125th St, Downtown Brooklyn, and Long Island City (\`${bbox.south}..${bbox.north}, ${bbox.west}..${bbox.east}\`) on weekday midday service (10:00–15:00); ${outOfBboxGapCount} segment gaps crossing outside the bbox were omitted.
4. **Derived complex IDs:** ${missingComplexLogs.length === 0 ? 'All accessible stations had an explicit `Complex ID` in `MTA_Subway_Stations.csv`.' : missingComplexLogs.join('; ')}
`;

  await fs.writeFile(path.join(docsDir, 'DATA_NOTES.md'), dataNotes, 'utf8');

  // Audit recorded MTA equipment feed against graph stations to produce docs/UNMATCHED.md
  const rawEquipPath = path.join(fixturesDir, 'nyct_ene_equipments.json');
  try {
    const rawEquip = JSON.parse(await fs.readFile(rawEquipPath, 'utf8')) as MtaRawEquipment[];
    const normalizedEq = normalizeEquipments(rawEquip);
    const matchAudit = matchEquipmentToStations(
      normalizedEq,
      stations,
      routes,
      new Set(knownExternalStopIds),
    );
    const matchedCoreCount = Object.values(matchAudit.byStationId).reduce(
      (sum, arr) => sum + arr.length,
      0,
    );
    const inactiveCount = normalizedEq.filter((e) => !e.isActive).length;
    const unmatchedDoc = `# Unmatched MTA Equipment Log

Generated at: \`${generatedAt}\`  
Source fixture: \`src/data/fixtures/nyct_ene_equipments.json\` (${normalizedEq.length} total records)

## Summary
- Active equipment matched to core bbox accessible stations: **${matchedCoreCount}** station-equipment assignments
- Active equipment mapped to known NYC stations outside core bbox or non-ADA stations: **${matchAudit.externalCount}**
- Inactive equipment (\`isactive = N\`) skipped: **${inactiveCount}**
- Truly unmatched equipment (missing ID / unmapped station): **${matchAudit.unmatched.length}**

${
  matchAudit.unmatched.length === 0
    ? 'All active MTA elevator and escalator records matched cleanly to either the core step-free graph or known external/non-ADA NYC stations.'
    : matchAudit.unmatched
        .map(
          (e) =>
            `- \`${e.id}\` (${e.type}, ADA=${e.ada ? 'Y' : 'N'}): ${e.stationName} [${e.serves.join('/')}] — stopIds=${(e.gtfsStopIds ?? []).join('/') || 'none'}, complex=${e.complexId || 'none'}`,
        )
        .join('\n')
}
`;
    await fs.writeFile(path.join(docsDir, 'UNMATCHED.md'), unmatchedDoc, 'utf8');
  } catch (err) {
    console.warn('Skipping UNMATCHED.md audit:', err);
  }

  console.log('--- Graph Build Coverage Report ---');
  console.log(`Parent subway stations in bbox: ${inBboxParents.length}`);
  console.log(`Accessible stations (ADA=1): ${stations.length}`);
  console.log(`Partially accessible excluded (ADA=2): ${partialAccessibleNotes.length}`);
  console.log(`Ride edges: ${rideEdges.length}`);
  console.log(`Transfer edges: ${transferEdges.length}`);
  console.log(`Routes: ${Object.keys(routes).join(', ')}`);
  console.log(
    `Connected component: ${connectivity.largestCount}/${stations.length} (${coveragePct.toFixed(1)}%), components=${connectivity.components.length}`,
  );
  if (connectivity.components.length > 1) {
    console.log(
      'Extra components:',
      connectivity.components.slice(1).map((c) => c.map((id) => accessibleStationsMap.get(id)?.name ?? id)),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
