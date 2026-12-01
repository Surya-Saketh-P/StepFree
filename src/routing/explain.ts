import { buildOriginStartStates, runStateSpaceDijkstra, type DijkstraResult, type StartState } from './dijkstra';
import { findCandidateStations, type GeoPoint, type GraphIndex } from './graph';
import type { Journey, JourneyNote, Leg, Source, StationStatus } from '@/types';

export interface OutageDetail {
  stationId: string;
  stationName?: string;
  equipmentId: string;
  equipmentDescription: string;
  since?: string;
  estimatedReturn?: string;
  source: Source;
  isThirdParty?: boolean;
}

function formatOutageTime(raw?: string): string {
  if (!raw) return 'unknown';
  // If MTA format "MM/DD/YYYY hh:mm:ss AM", make concise e.g. "1:35 AM" or keep date if different
  const match = raw.match(/^\d{2}\/\d{2}\/\d{4}\s+(\d{1,2}):(\d{2}):\d{2}\s+(AM|PM)$/i);
  if (match) {
    return `${Number(match[1])}:${match[2]} ${match[3]!.toUpperCase()}`;
  }
  return raw;
}

export function extractBoardedAlightedTransferredStations(
  legs: Leg[],
  index: GraphIndex,
): Set<string> {
  const used = new Set<string>();
  for (const leg of legs) {
    if (leg.kind === 'ride' || leg.kind === 'transfer') {
      if (index.stationById.has(leg.from)) used.add(leg.from);
      if (index.stationById.has(leg.to)) used.add(leg.to);
    } else if (leg.kind === 'walk') {
      if (index.stationById.has(leg.from)) used.add(leg.from);
      if (index.stationById.has(leg.to)) used.add(leg.to);
    }
  }
  return used;
}

export function buildLegsFromDijkstra(result: DijkstraResult, index: GraphIndex): Leg[] {
  const legs: Leg[] = [];
  const { startState, endCandidate, steps } = result;

  if (startState.walkMinutes > 0) {
    const firstStation = index.stationById.get(startState.stationId);
    legs.push({
      kind: 'walk',
      from: 'Origin',
      to: startState.stationId,
      fromName: 'Origin',
      toName: firstStation?.name ?? startState.stationId,
      minutes: startState.walkMinutes,
      estimated: true,
      requiresAssistance: startState.requiresAssistance || undefined,
    });
  }

  let currentRide: {
    route: string;
    from: string;
    to: string;
    minutes: number;
    stopsPassed: string[];
  } | null = null;

  const flushRide = () => {
    if (!currentRide) return;
    const fromSt = index.stationById.get(currentRide.from);
    const toSt = index.stationById.get(currentRide.to);
    legs.push({
      kind: 'ride',
      route: currentRide.route,
      from: currentRide.from,
      to: currentRide.to,
      fromName: fromSt?.name ?? currentRide.from,
      toName: toSt?.name ?? currentRide.to,
      minutes: currentRide.minutes,
      stopsPassed: currentRide.stopsPassed,
    });
    currentRide = null;
  };

  for (const step of steps) {
    if (step.kind === 'ride') {
      if (currentRide && currentRide.route === step.edge.route && currentRide.to === step.edge.from) {
        const passedStation = index.stationById.get(step.edge.from);
        currentRide.to = step.edge.to;
        currentRide.minutes += step.edge.minutes;
        if (passedStation) {
          currentRide.stopsPassed.push(passedStation.name);
        }
        currentRide.stopsPassed.push(...step.edge.via);
      } else {
        flushRide();
        currentRide = {
          route: step.edge.route,
          from: step.edge.from,
          to: step.edge.to,
          minutes: step.edge.minutes,
          stopsPassed: [...step.edge.via],
        };
      }
    } else {
      flushRide();
      const fromSt = index.stationById.get(step.edge.from);
      const toSt = index.stationById.get(step.edge.to);
      legs.push({
        kind: 'transfer',
        from: step.edge.from,
        to: step.edge.to,
        fromName: fromSt?.name ?? step.edge.from,
        toName: toSt?.name ?? step.edge.to,
        minutes: step.edge.minutes,
        requiresAssistance: step.requiresAssistance || undefined,
      });
    }
  }
  flushRide();

  if (endCandidate.walkMinutes > 0) {
    legs.push({
      kind: 'walk',
      from: endCandidate.station.id,
      to: 'Destination',
      fromName: endCandidate.station.name,
      toName: 'Destination',
      minutes: endCandidate.walkMinutes,
      estimated: true,
      requiresAssistance: endCandidate.isOut || undefined,
    });
  }

  return legs;
}

export function attachOutageExplanations(params: {
  journeys: Journey[];
  index: GraphIndex;
  origin: GeoPoint;
  destination: GeoPoint;
  maxWalkMeters: number;
  stationStatuses: Record<string, StationStatus>;
  outageDetails?: Record<string, OutageDetail[]>;
  startStatesOverride?: StartState[];
  nowIso?: string;
}): void {
  const {
    journeys,
    index,
    origin,
    destination,
    maxWalkMeters,
    stationStatuses,
    outageDetails = {},
    startStatesOverride,
    nowIso = new Date().toISOString(),
  } = params;

  const hasAnyOutStation = Object.values(stationStatuses).some((s) => s === 'out');
  if (!hasAnyOutStation || journeys.length === 0) return;

  // Plan baseline assuming all stations are in-service
  const baselineStatuses: Record<string, StationStatus> = {};
  const baselineStartStates =
    startStatesOverride ??
    buildOriginStartStates(
      findCandidateStations(origin, index, baselineStatuses, maxWalkMeters),
      index,
    );
  const baselineEndCandidates = findCandidateStations(
    destination,
    index,
    baselineStatuses,
    maxWalkMeters,
  );

  const baselineResult = runStateSpaceDijkstra(index, {
    stationStatuses: baselineStatuses,
    startStates: baselineStartStates,
    endCandidates: baselineEndCandidates,
  });
  if (!baselineResult) return;

  const baselineLegs = buildLegsFromDijkstra(baselineResult, index);
  const baselineUsedStations = extractBoardedAlightedTransferredStations(baselineLegs, index);
  const baselineOutStations = Array.from(baselineUsedStations).filter(
    (id) => stationStatuses[id] === 'out',
  );
  if (baselineOutStations.length === 0) return;

  for (const journey of journeys) {
    const journeyUsedStations = extractBoardedAlightedTransferredStations(journey.legs, index);
    const deltaMin = Math.max(
      0,
      Math.round(journey.totalMinutes - baselineResult.realTotalMinutes),
    );
    const seenStationIds = new Set<string>();

    for (const outStationId of baselineOutStations) {
      if (journeyUsedStations.has(outStationId) || seenStationIds.has(outStationId)) continue;
      seenStationIds.add(outStationId);

      const station = index.stationById.get(outStationId);
      const stationName = station?.name ?? outStationId;
      const details = outageDetails[outStationId] ?? [];
      const detail = details[0];
      const eqDesc = detail?.equipmentDescription || 'elevator';
      const sinceStr = formatOutageTime(detail?.since);
      const returnStr = detail?.estimatedReturn
        ? detail.isThirdParty
          ? `estimate ${formatOutageTime(detail.estimatedReturn)}`
          : formatOutageTime(detail.estimatedReturn)
        : 'unknown';

      const note: JourneyNote = {
        text: `Avoids ${stationName}: ${eqDesc} out since ${sinceStr}; MTA estimate back ${returnStr}. Adds ${deltaMin} min.`,
        stationId: outStationId,
        source: detail?.source ?? 'mta',
        at: nowIso,
      };
      journey.notes.push(note);
    }
  }
}
