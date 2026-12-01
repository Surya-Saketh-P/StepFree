import {
  DEFAULT_MAX_WALK_METERS,
  INITIAL_BOARDING_WAIT_MINUTES,
} from './constants';
import { buildOriginStartStates, type StartState } from './dijkstra';
import type { OutageDetail } from './explain';
import {
  findCandidateStations,
  isStationEnabled,
  stateKey,
  type GeoPoint,
  type GraphIndex,
} from './graph';
import { planJourneys, type PlanResult } from './plan';
import type { Journey, Leg, StationStatus } from '@/types';

/**
 * Watch list: boarding, alighting and transfer stations of
 * the remaining legs. Pass-through stations are NOT watched.
 */
export function getWatchedStationIds(
  journey: Journey,
  currentLegIndex: number,
  index: GraphIndex,
): string[] {
  const watched = new Set<string>();
  const remaining = journey.legs.slice(Math.max(0, currentLegIndex));
  for (const leg of remaining) {
    if (index.stationById.has(leg.from)) watched.add(leg.from);
    if (index.stationById.has(leg.to)) watched.add(leg.to);
  }
  return Array.from(watched);
}

export function getAffectedRemainingLegIndices(
  journey: Journey,
  currentLegIndex: number,
  stationStatuses: Record<string, StationStatus>,
  index: GraphIndex,
): number[] {
  const affected: number[] = [];
  for (let i = Math.max(0, currentLegIndex); i < journey.legs.length; i++) {
    const leg = journey.legs[i]!;
    const fromOut = index.stationById.has(leg.from) && stationStatuses[leg.from] === 'out';
    const toOut = index.stationById.has(leg.to) && stationStatuses[leg.to] === 'out';
    if (fromOut || toOut) {
      affected.push(i);
    }
  }
  return affected;
}

/**
 * Find the next downstream accessible, enabled station when riding `routeId`
 * from `fromStationId` toward `targetStationId`.
 */
function findNextDownstreamEnabledStop(
  index: GraphIndex,
  routeId: string,
  fromStationId: string,
  targetStationId: string,
  stationStatuses: Record<string, StationStatus>,
): { stationId: string; minutes: number } | null {
  // BFS on ride edges of `routeId` to find shortest hop path from `fromStationId` to `targetStationId`
  const queue: { stationId: string; path: string[]; minutes: number }[] = [
    { stationId: fromStationId, path: [fromStationId], minutes: 0 },
  ];
  const visited = new Set<string>([fromStationId]);
  let pathToTarget: { path: string[]; minutes: number } | null = null;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.stationId === targetStationId && cur.path.length > 1) {
      pathToTarget = { path: cur.path, minutes: cur.minutes };
      break;
    }
    const edges = index.rideEdgesByState.get(stateKey(cur.stationId, routeId)) ?? [];
    for (const edge of edges) {
      if (visited.has(edge.to)) continue;
      visited.add(edge.to);
      queue.push({
        stationId: edge.to,
        path: [...cur.path, edge.to],
        minutes: cur.minutes + edge.minutes,
      });
    }
  }

  // Walk downstream along pathToTarget first (skipping fromStationId itself)
  if (pathToTarget) {
    let elapsed = 0;
    for (let i = 0; i < pathToTarget.path.length - 1; i++) {
      const a = pathToTarget.path[i]!;
      const b = pathToTarget.path[i + 1]!;
      const edge = (index.rideEdgesByState.get(stateKey(a, routeId)) ?? []).find(
        (e) => e.to === b,
      );
      if (!edge) break;
      elapsed += edge.minutes;
      if (isStationEnabled(b, stationStatuses)) {
        return { stationId: b, minutes: elapsed };
      }
    }

    // If every stop up to and including targetStationId is disabled, continue downstream past targetStationId
    const contQueue: { stationId: string; minutes: number }[] = [
      { stationId: targetStationId, minutes: pathToTarget.minutes },
    ];
    const contVisited = new Set<string>(pathToTarget.path);
    while (contQueue.length > 0) {
      const cur = contQueue.shift()!;
      const edges = index.rideEdgesByState.get(stateKey(cur.stationId, routeId)) ?? [];
      for (const edge of edges) {
        if (contVisited.has(edge.to)) continue;
        contVisited.add(edge.to);
        const nextMin = cur.minutes + edge.minutes;
        if (isStationEnabled(edge.to, stationStatuses)) {
          return { stationId: edge.to, minutes: nextMin };
        }
        contQueue.push({ stationId: edge.to, minutes: nextMin });
      }
    }
  }

  // Fallback: any enabled downstream stop reachable from fromStationId on routeId
  const fbQueue: { stationId: string; minutes: number }[] = [
    { stationId: fromStationId, minutes: 0 },
  ];
  const fbVisited = new Set<string>([fromStationId]);
  while (fbQueue.length > 0) {
    const cur = fbQueue.shift()!;
    const edges = index.rideEdgesByState.get(stateKey(cur.stationId, routeId)) ?? [];
    for (const edge of edges) {
      if (fbVisited.has(edge.to)) continue;
      fbVisited.add(edge.to);
      const nextMin = cur.minutes + edge.minutes;
      if (isStationEnabled(edge.to, stationStatuses)) {
        return { stationId: edge.to, minutes: nextMin };
      }
      fbQueue.push({ stationId: edge.to, minutes: nextMin });
    }
  }

  return null;
}

export function computeReplanStartStates(params: {
  journey: Journey;
  currentLegIndex: number;
  originPoint: GeoPoint;
  index: GraphIndex;
  stationStatuses: Record<string, StationStatus>;
  maxWalkMeters: number;
}): { startStates?: StartState[]; anchorStationId?: string } {
  const { journey, currentLegIndex, originPoint, index, stationStatuses, maxWalkMeters } = params;
  const leg: Leg | undefined = journey.legs[currentLegIndex];
  if (!leg) {
    return {};
  }

  if (leg.kind === 'walk') {
    // Walk-in from origin (not boarded yet): let planJourneys plan fresh from originPoint
    if (!index.stationById.has(leg.from)) {
      return {};
    }
    const fromStation = index.stationById.get(leg.from)!;
    if (isStationEnabled(fromStation.id, stationStatuses)) {
      return {
        anchorStationId: fromStation.id,
        startStates: fromStation.routes.map((routeId) => ({
          stationId: fromStation.id,
          routeId,
          initialRealMinutes: INITIAL_BOARDING_WAIT_MINUTES,
          walkMinutes: 0,
          alreadyOnBoard: false,
        })),
      };
    }
    return {
      startStates: buildOriginStartStates(
        findCandidateStations(fromStation, index, stationStatuses, maxWalkMeters),
        index,
      ),
    };
  }

  if (leg.kind === 'transfer') {
    // Has not boarded the next train yet: start from current transfer origin station (or nearby if it went out)
    const fromStation = index.stationById.get(leg.from);
    if (fromStation && isStationEnabled(fromStation.id, stationStatuses)) {
      return {
        anchorStationId: fromStation.id,
        startStates: fromStation.routes.map((routeId) => ({
          stationId: fromStation.id,
          routeId,
          initialRealMinutes: INITIAL_BOARDING_WAIT_MINUTES,
          walkMinutes: 0,
          alreadyOnBoard: false,
        })),
      };
    }
    const anchor = fromStation ?? originPoint;
    return {
      startStates: buildOriginStartStates(
        findCandidateStations(anchor, index, stationStatuses, maxWalkMeters),
        index,
      ),
    };
  }

  // Riding on leg.route from leg.from toward leg.to: next downstream accessible enabled station
  const routeId = leg.route ?? '';
  const downstream = findNextDownstreamEnabledStop(
    index,
    routeId,
    leg.from,
    leg.to,
    stationStatuses,
  );
  if (downstream) {
    return {
      anchorStationId: downstream.stationId,
      startStates: [
        {
          stationId: downstream.stationId,
          routeId,
          initialRealMinutes: downstream.minutes,
          walkMinutes: 0,
          alreadyOnBoard: true,
        },
      ],
    };
  }

  // Fallback if no downstream enabled station on this line (e.g. terminal out)
  const fallbackStation = index.stationById.get(leg.from);
  if (fallbackStation && isStationEnabled(fallbackStation.id, stationStatuses)) {
    return {
      anchorStationId: fallbackStation.id,
      startStates: fallbackStation.routes.map((r) => ({
        stationId: fallbackStation.id,
        routeId: r,
        initialRealMinutes: INITIAL_BOARDING_WAIT_MINUTES,
        walkMinutes: 0,
        alreadyOnBoard: false,
      })),
    };
  }

  return {
    startStates: buildOriginStartStates(
      findCandidateStations(fallbackStation ?? originPoint, index, stationStatuses, maxWalkMeters),
      index,
    ),
  };
}

export function replanJourney(params: {
  index: GraphIndex;
  journey: Journey;
  currentLegIndex: number;
  originPoint: GeoPoint;
  destinationPoint: GeoPoint;
  stationStatuses: Record<string, StationStatus>;
  maxWalkMeters?: number;
  outageDetails?: Record<string, OutageDetail[]>;
  nowIso?: string;
}): PlanResult & { replanStartStationId?: string } {
  const maxWalkMeters = params.maxWalkMeters ?? DEFAULT_MAX_WALK_METERS;
  const { startStates, anchorStationId } = computeReplanStartStates({
    journey: params.journey,
    currentLegIndex: params.currentLegIndex,
    originPoint: params.originPoint,
    index: params.index,
    stationStatuses: params.stationStatuses,
    maxWalkMeters,
  });

  const planOrigin: GeoPoint = anchorStationId
    ? {
        ...(params.index.stationById.get(anchorStationId) ?? params.originPoint),
        stationId: anchorStationId,
      }
    : params.originPoint;

  const result = planJourneys(
    params.index,
    planOrigin,
    params.destinationPoint,
    params.stationStatuses,
    {
      maxWalkMeters,
      startStatesOverride: startStates,
      outageDetails: params.outageDetails,
      nowIso: params.nowIso,
    },
  );

  return {
    ...result,
    replanStartStationId: anchorStationId,
  };
}
