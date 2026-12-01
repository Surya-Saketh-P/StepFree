import {
  INITIAL_BOARDING_WAIT_MINUTES,
  NO_ROUTE_ASSISTANCE_PENALTY_MINUTES,
} from './constants';
import {
  isStationEnabled,
  stateKey,
  type CandidateStation,
  type GraphIndex,
} from './graph';
import type { RideEdge, StationStatus, TransferEdge } from '@/types';

export interface StartState {
  stationId: string;
  routeId: string;
  /** Real minutes accumulated before entering this state (e.g. walk + wait, or ride to next stop). */
  initialRealMinutes: number;
  /** Walk minutes from origin point (0 if already in station/train). */
  walkMinutes: number;
  /** True if the rider starts already aboard `routeId` (replan while riding). */
  alreadyOnBoard?: boolean;
  /** True if boarding at an out station (only in no-route assistance fallback). */
  requiresAssistance?: boolean;
}

export interface SearchOptions {
  stationStatuses: Record<string, StationStatus>;
  startStates: StartState[];
  endCandidates: CandidateStation[];
  transferPenaltyMinutes?: number;
  forbiddenTransferComplexIds?: Set<string>;
  allowOutStations?: boolean;
}

export type PathStep =
  | {
      kind: 'ride';
      edge: RideEdge;
    }
  | {
      kind: 'transfer';
      edge: TransferEdge;
      requiresAssistance: boolean;
    };

export interface DijkstraResult {
  startState: StartState;
  endCandidate: CandidateStation;
  steps: PathStep[];
  realTotalMinutes: number;
  searchCost: number;
  transfers: number;
  assistanceStations: string[];
}

interface HeapNode {
  key: string;
  stationId: string;
  routeId: string;
  cost: number;
  realMinutes: number;
  lastStepKind: 'start' | 'ride' | 'transfer';
  hasRidden: boolean;
}

class MinHeap {
  private items: HeapNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: HeapNode): void {
    this.items.push(node);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): HeapNode | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this.items[idx]!.cost >= this.items[parentIdx]!.cost) break;
      [this.items[idx], this.items[parentIdx]] = [this.items[parentIdx]!, this.items[idx]!];
      idx = parentIdx;
    }
  }

  private sinkDown(idx: number): void {
    const len = this.items.length;
    while (true) {
      let smallest = idx;
      const left = idx * 2 + 1;
      const right = idx * 2 + 2;
      if (left < len && this.items[left]!.cost < this.items[smallest]!.cost) smallest = left;
      if (right < len && this.items[right]!.cost < this.items[smallest]!.cost) smallest = right;
      if (smallest === idx) break;
      [this.items[idx], this.items[smallest]] = [this.items[smallest]!, this.items[idx]!];
      idx = smallest;
    }
  }
}

export function buildOriginStartStates(
  originCandidates: CandidateStation[],
  index: GraphIndex,
): StartState[] {
  const states: StartState[] = [];
  for (const cand of originCandidates) {
    const station = index.stationById.get(cand.station.id);
    if (!station) continue;
    const wait = INITIAL_BOARDING_WAIT_MINUTES;
    for (const routeId of station.routes) {
      states.push({
        stationId: station.id,
        routeId,
        initialRealMinutes: cand.walkMinutes + wait,
        walkMinutes: cand.walkMinutes,
        alreadyOnBoard: false,
        requiresAssistance: cand.isOut,
      });
    }
  }
  return states;
}

/**
 * State-space Dijkstra over (stationId, routeId).
 *
 * Disabled-station semantics:
 * - Ride edges (A, r) -> (B, r) are ALWAYS allowed (rider stays on the train).
 * - Transfer edges (A, r1) -> (B, r2) are allowed only when both A and B are enabled
 *   (unless allowOutStations is true for no-route assistance fallback).
 * - End/alight at station B is allowed only if B is enabled (unless allowOutStations is true).
 */
export function runStateSpaceDijkstra(
  index: GraphIndex,
  options: SearchOptions,
): DijkstraResult | null {
  const {
    stationStatuses,
    startStates,
    endCandidates,
    transferPenaltyMinutes = 0,
    forbiddenTransferComplexIds,
    allowOutStations = false,
  } = options;

  if (startStates.length === 0 || endCandidates.length === 0) {
    return null;
  }

  const endCandidateMap = new Map<string, CandidateStation>();
  for (const cand of endCandidates) {
    endCandidateMap.set(cand.station.id, cand);
  }

  // Node keys distinguish whether the state was reached via ride/start vs transfer
  // so we never chain two transfer edges without riding a train.
  const bestCost = new Map<string, number>();
  const bestReal = new Map<string, number>();
  const prevStep = new Map<string, { prevKey: string | null; step: PathStep | null; start?: StartState }>();
  const heap = new MinHeap();

  for (const start of startStates) {
    const startEnabled = isStationEnabled(start.stationId, stationStatuses);
    if (!startEnabled && !allowOutStations && !start.alreadyOnBoard) {
      continue;
    }
    const assistancePenalty =
      !startEnabled && !start.alreadyOnBoard ? NO_ROUTE_ASSISTANCE_PENALTY_MINUTES : 0;
    const initCost = start.initialRealMinutes + assistancePenalty;
    const hasRidden = Boolean(start.alreadyOnBoard);
    const k = `${stateKey(start.stationId, start.routeId)}::start::${hasRidden ? '1' : '0'}`;

    const existing = bestCost.get(k);
    if (existing === undefined || initCost < existing) {
      bestCost.set(k, initCost);
      bestReal.set(k, start.initialRealMinutes);
      prevStep.set(k, { prevKey: null, step: null, start });
      heap.push({
        key: k,
        stationId: start.stationId,
        routeId: start.routeId,
        cost: initCost,
        realMinutes: start.initialRealMinutes,
        lastStepKind: 'start',
        hasRidden,
      });
    }
  }

  let bestGoal: {
    endCand: CandidateStation;
    finalNodeKey: string;
    totalSearchCost: number;
    totalRealMinutes: number;
  } | null = null;

  while (heap.size > 0) {
    const current = heap.pop()!;
    const knownBest = bestCost.get(current.key);
    if (knownBest !== undefined && current.cost > knownBest) continue;
    if (bestGoal && current.cost >= bestGoal.totalSearchCost) {
      break;
    }

    // Check if we can alight at current.stationId to finish at destination (must have ridden a train)
    const endCand = endCandidateMap.get(current.stationId);
    if (endCand && current.hasRidden) {
      const destEnabled = isStationEnabled(current.stationId, stationStatuses);
      // Note: alighting at a disabled station is only allowed in fallback mode
      if (destEnabled || allowOutStations) {
        const destPenalty = destEnabled ? 0 : NO_ROUTE_ASSISTANCE_PENALTY_MINUTES;
        const totalSearchCost = current.cost + endCand.walkMinutes + destPenalty;
        const totalRealMinutes = current.realMinutes + endCand.walkMinutes;
        if (!bestGoal || totalSearchCost < bestGoal.totalSearchCost) {
          bestGoal = {
            endCand,
            finalNodeKey: current.key,
            totalSearchCost,
            totalRealMinutes,
          };
        }
      }
    }

    // 1. Expand ride edges: (u, r) -> (v, r) — allowed even if u or v is out!
    const rides = index.rideEdgesByState.get(stateKey(current.stationId, current.routeId)) ?? [];
    for (const edge of rides) {
      const nextKey = `${stateKey(edge.to, edge.route)}::ride::1`;
      const nextCost = current.cost + edge.minutes;
      const nextReal = current.realMinutes + edge.minutes;
      const prev = bestCost.get(nextKey);
      if (prev === undefined || nextCost < prev) {
        bestCost.set(nextKey, nextCost);
        bestReal.set(nextKey, nextReal);
        prevStep.set(nextKey, { prevKey: current.key, step: { kind: 'ride', edge } });
        heap.push({
          key: nextKey,
          stationId: edge.to,
          routeId: edge.route,
          cost: nextCost,
          realMinutes: nextReal,
          lastStepKind: 'ride',
          hasRidden: true,
        });
      }
    }

    // 2. Expand transfer edges: (u, r1) -> (v, r2) — disallow consecutive transfers
    if (current.lastStepKind !== 'transfer') {
      const stationFrom = index.stationById.get(current.stationId);
      const complexForbidden =
        stationFrom && forbiddenTransferComplexIds?.has(stationFrom.complexId);
      if (!complexForbidden) {
        const transfers =
          index.transferEdgesByState.get(stateKey(current.stationId, current.routeId)) ?? [];
        for (const edge of transfers) {
          const fromEnabled = isStationEnabled(edge.from, stationStatuses);
          const toEnabled = isStationEnabled(edge.to, stationStatuses);
          const needsAssist = !fromEnabled || !toEnabled;
          if (needsAssist && !allowOutStations) continue;

          const toStation = index.stationById.get(edge.to);
          if (toStation && forbiddenTransferComplexIds?.has(toStation.complexId)) {
            continue;
          }

          const assistPenalty = needsAssist ? NO_ROUTE_ASSISTANCE_PENALTY_MINUTES : 0;
          const nextCost =
            current.cost + edge.minutes + transferPenaltyMinutes + assistPenalty;
          const nextReal = current.realMinutes + edge.minutes;
          const nextKey = `${stateKey(edge.to, edge.toRoute)}::transfer::${current.hasRidden ? '1' : '0'}`;
          const prev = bestCost.get(nextKey);
          if (prev === undefined || nextCost < prev) {
            bestCost.set(nextKey, nextCost);
            bestReal.set(nextKey, nextReal);
            prevStep.set(nextKey, {
              prevKey: current.key,
              step: { kind: 'transfer', edge, requiresAssistance: needsAssist },
            });
            heap.push({
              key: nextKey,
              stationId: edge.to,
              routeId: edge.toRoute,
              cost: nextCost,
              realMinutes: nextReal,
              lastStepKind: 'transfer',
              hasRidden: current.hasRidden,
            });
          }
        }
      }
    }
  }

  if (!bestGoal) return null;

  // Reconstruct steps backwards
  const reversedSteps: PathStep[] = [];
  let cursor: string | null = bestGoal.finalNodeKey;
  let startState: StartState | undefined;

  while (cursor) {
    const entry = prevStep.get(cursor);
    if (!entry) break;
    if (entry.step) {
      reversedSteps.push(entry.step);
    }
    if (entry.start) {
      startState = entry.start;
    }
    cursor = entry.prevKey;
  }

  if (!startState) return null;
  const steps = reversedSteps.reverse();
  const transfers = steps.filter((s) => s.kind === 'transfer').length;

  const assistanceStations = new Set<string>();
  if (!isStationEnabled(startState.stationId, stationStatuses)) {
    assistanceStations.add(startState.stationId);
  }
  for (const s of steps) {
    if (s.kind === 'transfer' && s.requiresAssistance) {
      if (!isStationEnabled(s.edge.from, stationStatuses)) assistanceStations.add(s.edge.from);
      if (!isStationEnabled(s.edge.to, stationStatuses)) assistanceStations.add(s.edge.to);
    }
  }
  if (!isStationEnabled(bestGoal.endCand.station.id, stationStatuses)) {
    assistanceStations.add(bestGoal.endCand.station.id);
  }

  return {
    startState,
    endCandidate: bestGoal.endCand,
    steps,
    realTotalMinutes: bestGoal.totalRealMinutes,
    searchCost: bestGoal.totalSearchCost,
    transfers,
    assistanceStations: Array.from(assistanceStations),
  };
}
