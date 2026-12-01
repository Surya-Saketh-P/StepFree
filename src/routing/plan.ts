import {
  DEFAULT_MAX_WALK_METERS,
  FEWEST_TRANSFERS_PENALTY_MINUTES,
} from './constants';
import {
  buildOriginStartStates,
  runStateSpaceDijkstra,
  type DijkstraResult,
  type StartState,
} from './dijkstra';
import {
  attachOutageExplanations,
  buildLegsFromDijkstra,
  extractBoardedAlightedTransferredStations,
  type OutageDetail,
} from './explain';
import {
  findCandidateStations,
  type GeoPoint,
  type GraphIndex,
} from './graph';
import type { Journey, Leg, StationStatus } from '@/types';

export interface PlanOptions {
  maxWalkMeters?: number;
  startStatesOverride?: StartState[];
  outageDetails?: Record<string, OutageDetail[]>;
  nowIso?: string;
}

export interface PlanResult {
  journeys: Journey[];
  noRoute: boolean;
  assistanceJourney?: Journey;
  message?: string;
}

function routeSignature(legs: Leg[]): string {
  return legs
    .filter((l) => l.kind === 'ride' || l.kind === 'transfer')
    .map((l) => `${l.kind}:${l.route ?? ''}:${l.from}->${l.to}`)
    .join('|');
}

function findBusiestTransferComplex(result: DijkstraResult, index: GraphIndex): string | null {
  let bestComplexId: string | null = null;
  let bestDegree = -1;

  for (const step of result.steps) {
    if (step.kind !== 'transfer') continue;
    const st = index.stationById.get(step.edge.from);
    if (!st) continue;
    const deg = index.complexDegree.get(st.complexId) ?? 0;
    if (deg > bestDegree) {
      bestDegree = deg;
      bestComplexId = st.complexId;
    }
  }

  return bestComplexId;
}

function toJourney(
  id: string,
  result: DijkstraResult,
  index: GraphIndex,
  stationStatuses: Record<string, StationStatus>,
): Journey {
  const legs = buildLegsFromDijkstra(result, index);
  const usedStations = extractBoardedAlightedTransferredStations(legs, index);
  const unverified = Array.from(usedStations).some(
    (stationId) => stationStatuses[stationId] === 'unverified',
  );

  return {
    id,
    legs,
    totalMinutes: Math.max(1, Math.round(result.realTotalMinutes)),
    transfers: result.transfers,
    tags: [],
    notes: [],
    unverified,
  };
}

export function planJourneys(
  index: GraphIndex,
  origin: GeoPoint,
  destination: GeoPoint,
  stationStatuses: Record<string, StationStatus> = {},
  options: PlanOptions = {},
): PlanResult {
  const maxWalkMeters = options.maxWalkMeters ?? DEFAULT_MAX_WALK_METERS;
  const startStates =
    options.startStatesOverride ??
    buildOriginStartStates(
      findCandidateStations(origin, index, stationStatuses, maxWalkMeters),
      index,
    );
  const endCandidates = findCandidateStations(
    destination,
    index,
    stationStatuses,
    maxWalkMeters,
  );

  // Variant 1: Fastest
  const fastest = runStateSpaceDijkstra(index, {
    stationStatuses,
    startStates,
    endCandidates,
  });

  if (fastest) {
    const candidates: { key: string; journey: Journey }[] = [];
    const seenSignatures = new Set<string>();

    const pushIfDistinct = (label: string, res: DijkstraResult | null) => {
      if (!res) return;
      const journey = toJourney(label, res, index, stationStatuses);
      const sig = routeSignature(journey.legs);
      if (seenSignatures.has(sig)) return;
      seenSignatures.add(sig);
      candidates.push({ key: label, journey });
    };

    pushIfDistinct('route-fastest', fastest);

    // Variant 2: Fewest transfers (+8 min per transfer)
    const fewestTransfers = runStateSpaceDijkstra(index, {
      stationStatuses,
      startStates,
      endCandidates,
      transferPenaltyMinutes: FEWEST_TRANSFERS_PENALTY_MINUTES,
    });
    pushIfDistinct('route-fewest-transfers', fewestTransfers);

    // Variant 3: Avoid hub (forbid transferring at busiest transfer station/complex used by fastest)
    const busiestComplex = findBusiestTransferComplex(fastest, index);
    if (busiestComplex) {
      const avoidHub = runStateSpaceDijkstra(index, {
        stationStatuses,
        startStates,
        endCandidates,
        forbiddenTransferComplexIds: new Set([busiestComplex]),
      });
      pushIfDistinct('route-avoid-hub', avoidHub);
    }

    // Sort by real duration (and fewer transfers on ties)
    candidates.sort((a, b) => {
      if (a.journey.totalMinutes !== b.journey.totalMinutes) {
        return a.journey.totalMinutes - b.journey.totalMinutes;
      }
      return a.journey.transfers - b.journey.transfers;
    });

    const journeys = candidates.slice(0, 3).map((c) => c.journey);

    // Assign tags cleanly
    if (journeys.length > 0) {
      journeys[0]!.tags.push('Fastest');
      let minTransfersIdx = 0;
      for (let i = 1; i < journeys.length; i++) {
        if (journeys[i]!.transfers < journeys[minTransfersIdx]!.transfers) {
          minTransfersIdx = i;
        }
      }
      journeys[minTransfersIdx]!.tags.push('Fewest transfers');
    }

    attachOutageExplanations({
      journeys,
      index,
      origin,
      destination,
      maxWalkMeters,
      stationStatuses,
      outageDetails: options.outageDetails,
      startStatesOverride: options.startStatesOverride,
      nowIso: options.nowIso,
    });

    return {
      journeys,
      noRoute: false,
    };
  }

  // No-route fallback: allow out stations with +30 min penalty and mark requiresAssistance
  const fallbackStartStates =
    options.startStatesOverride ??
    buildOriginStartStates(
      findCandidateStations(origin, index, stationStatuses, maxWalkMeters, {
        allowOutStations: true,
      }),
      index,
    );
  const fallbackEndCandidates = findCandidateStations(
    destination,
    index,
    stationStatuses,
    maxWalkMeters,
    { allowOutStations: true },
  );

  const assistanceResult = runStateSpaceDijkstra(index, {
    stationStatuses,
    startStates: fallbackStartStates,
    endCandidates: fallbackEndCandidates,
    allowOutStations: true,
  });

  if (!assistanceResult) {
    return {
      journeys: [],
      noRoute: true,
      message: 'No step-free route found. Try a nearby station.',
    };
  }

  const assistanceJourney = toJourney('route-assistance', assistanceResult, index, stationStatuses);
  const firstAssistId = assistanceResult.assistanceStations[0];
  const firstAssistName = firstAssistId
    ? index.stationById.get(firstAssistId)?.name ?? firstAssistId
    : 'a station along the route';

  const message = `No fully step-free route is available right now. The closest option needs assistance at ${firstAssistName}.`;
  assistanceJourney.requiresAssistance = true;
  assistanceJourney.assistanceStationId = firstAssistId;
  assistanceJourney.assistanceStationName = firstAssistName;
  assistanceJourney.tags = ['Needs assistance'];
  assistanceJourney.notes = [
    {
      text: message,
      stationId: firstAssistId,
      source: 'mta',
      at: options.nowIso ?? new Date().toISOString(),
    },
  ];

  // Mark ride/walk legs touching assistance stations if not already marked
  for (const leg of assistanceJourney.legs) {
    if (
      assistanceResult.assistanceStations.includes(leg.from) ||
      assistanceResult.assistanceStations.includes(leg.to)
    ) {
      leg.requiresAssistance = true;
    }
  }

  return {
    journeys: [],
    noRoute: true,
    assistanceJourney,
    message,
  };
}
