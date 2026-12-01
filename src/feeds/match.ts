import type { Equipment, RouteMeta, Station } from '@/types';

export interface MatchResult {
  byStationId: Record<string, Equipment[]>;
  unmatched: Equipment[];
  unmatchedStationIds: Set<string>;
  externalCount: number;
}

export function normalizeStationName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bstreet\b/g, 'st')
    .replace(/\bavenue\b/g, 'av')
    .replace(/\bave\b/g, 'av')
    .replace(/\bsquare\b/g, 'sq')
    .replace(/\bparkway\b/g, 'pkwy')
    .replace(/\bboulevard\b/g, 'blvd')
    .replace(/\bcenter\b/g, 'ctr')
    .replace(/\bheights\b/g, 'hts')
    .replace(/[^a-z0-9]/g, '');
}

function stationRouteTokens(station: Station, routes?: Record<string, RouteMeta>): Set<string> {
  const tokens = new Set<string>();
  for (const r of station.routes) {
    const upper = r.toUpperCase();
    tokens.add(upper);
    const meta = routes?.[r];
    if (meta?.shortName) tokens.add(meta.shortName.toUpperCase());
    if (upper === '6X') tokens.add('6');
    if (upper === '7X') tokens.add('7');
    if (upper === 'FX') tokens.add('F');
    if (upper === 'GS' || upper === 'FS' || upper === 'H') tokens.add('S');
  }
  return tokens;
}

function narrowByServingLines(
  candidates: Station[],
  serves: string[],
  routes?: Record<string, RouteMeta>,
): Station[] {
  if (candidates.length <= 1 || serves.length === 0) return candidates;
  const serveSet = new Set(serves.map((s) => s.toUpperCase()));
  const filtered = candidates.filter((st) => {
    const tokens = stationRouteTokens(st, routes);
    for (const s of serveSet) {
      if (tokens.has(s)) return true;
    }
    return false;
  });
  return filtered.length > 0 ? filtered : candidates;
}

export function matchEquipmentToStations(
  equipments: Equipment[],
  stations: Station[],
  routes?: Record<string, RouteMeta>,
  knownExternalStopIds?: Set<string>,
): MatchResult {
  const byStationId: Record<string, Equipment[]> = {};
  const stationById = new Map<string, Station>();
  const stationsByComplex = new Map<string, Station[]>();
  const stationsByNormName = new Map<string, Station[]>();

  for (const st of stations) {
    byStationId[st.id] = [];
    stationById.set(st.id, st);

    const complexGroup = stationsByComplex.get(st.complexId) ?? [];
    complexGroup.push(st);
    stationsByComplex.set(st.complexId, complexGroup);

    const norm = normalizeStationName(st.name);
    const nameGroup = stationsByNormName.get(norm) ?? [];
    nameGroup.push(st);
    stationsByNormName.set(norm, nameGroup);
  }

  const unmatched: Equipment[] = [];
  const unmatchedStationIds = new Set<string>();
  let externalCount = 0;

  for (const eq of equipments) {
    if (!eq.isActive) continue;

    // 1. Prefer GTFS stop ID(s) if provided
    const stopIds = eq.gtfsStopIds && eq.gtfsStopIds.length > 0
      ? eq.gtfsStopIds
      : eq.stationId
        ? [eq.stationId]
        : [];
    const directMatches = stopIds
      .map((id) => stationById.get(id))
      .filter((s): s is Station => Boolean(s));

    if (directMatches.length > 0) {
      const narrowed = narrowByServingLines(directMatches, eq.serves, routes);
      for (const st of narrowed) {
        byStationId[st.id]!.push({ ...eq, stationId: st.id });
      }
      continue;
    }

    // Check if stopIds explicitly point to a known NYC station outside our bbox / non-ADA
    if (knownExternalStopIds && stopIds.some((id) => knownExternalStopIds.has(id))) {
      externalCount++;
      continue;
    }

    // 2. Match by complexId if provided
    if (eq.complexId && stationsByComplex.has(eq.complexId)) {
      const complexMatches = stationsByComplex.get(eq.complexId)!;
      const narrowed = narrowByServingLines(complexMatches, eq.serves, routes);
      for (const st of narrowed) {
        byStationId[st.id]!.push({ ...eq, stationId: st.id });
      }
      continue;
    }

    // 3. Fallback: match by normalized station name + serving lines
    const normEqName = normalizeStationName(eq.stationName);
    const nameCandidates = stationsByNormName.get(normEqName) ?? [];
    if (nameCandidates.length > 0 && eq.serves.length > 0) {
      const lineMatched = nameCandidates.filter((st) => {
        const tokens = stationRouteTokens(st, routes);
        return eq.serves.some((line) => tokens.has(line.toUpperCase()));
      });
      if (lineMatched.length > 0) {
        for (const st of lineMatched) {
          byStationId[st.id]!.push({ ...eq, stationId: st.id });
        }
        continue;
      }
      // Name matches a graph station, but serving lines didn't match cleanly:
      // treat equipment as unmatched and flag the ADA station unverified (never as outage).
      if (eq.ada && eq.type === 'EL') {
        for (const st of nameCandidates) unmatchedStationIds.add(st.id);
      }
    } else if (nameCandidates.length > 0 && eq.ada && eq.type === 'EL') {
      for (const st of nameCandidates) unmatchedStationIds.add(st.id);
    }

    unmatched.push(eq);
  }

  return {
    byStationId,
    unmatched,
    unmatchedStationIds,
    externalCount,
  };
}
