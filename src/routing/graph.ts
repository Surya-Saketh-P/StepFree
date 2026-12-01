import {
  DEFAULT_MAX_WALK_METERS,
  MAX_CANDIDATE_STATIONS,
  WALK_DETOUR_FACTOR,
  WALK_SPEED_METERS_PER_MINUTE,
} from './constants';
import type { RideEdge, Station, StationStatus, SubwayGraph, TransferEdge } from '@/types';

export interface GeoPoint {
  lat: number;
  lng: number;
  stationId?: string;
}

export interface CandidateStation {
  station: Station;
  distanceMeters: number;
  walkMinutes: number;
  isOut: boolean;
}

export interface GraphIndex {
  graph: SubwayGraph;
  stationById: Map<string, Station>;
  stationsByComplex: Map<string, Station[]>;
  rideEdgesByState: Map<string, RideEdge[]>;
  transferEdgesByState: Map<string, TransferEdge[]>;
  stationDegree: Map<string, number>;
  complexDegree: Map<string, number>;
}

const EARTH_RADIUS_METERS = 6371000;

export function stateKey(stationId: string, routeId: string): string {
  return `${stationId}::${routeId}`;
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function estimateWalkMinutes(meters: number): number {
  if (meters <= 15) return 0;
  const raw = (meters * WALK_DETOUR_FACTOR) / WALK_SPEED_METERS_PER_MINUTE;
  return Math.max(1, Math.round(raw * 2) / 2);
}

export function buildGraphIndex(graph: SubwayGraph): GraphIndex {
  const stationById = new Map<string, Station>();
  const stationsByComplex = new Map<string, Station[]>();
  const rideEdgesByState = new Map<string, RideEdge[]>();
  const transferEdgesByState = new Map<string, TransferEdge[]>();
  const stationDegree = new Map<string, number>();
  const complexDegree = new Map<string, number>();

  for (const station of graph.stations) {
    stationById.set(station.id, station);
    const group = stationsByComplex.get(station.complexId) ?? [];
    group.push(station);
    stationsByComplex.set(station.complexId, group);
    stationDegree.set(station.id, station.routes.length);
  }

  for (const edge of graph.rideEdges) {
    const key = stateKey(edge.from, edge.route);
    const list = rideEdgesByState.get(key) ?? [];
    list.push(edge);
    rideEdgesByState.set(key, list);
    stationDegree.set(edge.from, (stationDegree.get(edge.from) ?? 0) + 1);
    stationDegree.set(edge.to, (stationDegree.get(edge.to) ?? 0) + 1);
  }

  for (const edge of graph.transferEdges) {
    const key = stateKey(edge.from, edge.fromRoute);
    const list = transferEdgesByState.get(key) ?? [];
    list.push(edge);
    transferEdgesByState.set(key, list);
    stationDegree.set(edge.from, (stationDegree.get(edge.from) ?? 0) + 1);
  }

  for (const [complexId, group] of stationsByComplex.entries()) {
    let total = 0;
    for (const st of group) {
      total += stationDegree.get(st.id) ?? 0;
    }
    complexDegree.set(complexId, total);
  }

  return {
    graph,
    stationById,
    stationsByComplex,
    rideEdgesByState,
    transferEdgesByState,
    stationDegree,
    complexDegree,
  };
}

export function isStationEnabled(
  stationId: string,
  stationStatuses: Record<string, StationStatus>,
): boolean {
  return stationStatuses[stationId] !== 'out';
}

export function findCandidateStations(
  point: GeoPoint,
  index: GraphIndex,
  stationStatuses: Record<string, StationStatus>,
  maxWalkMeters: number = DEFAULT_MAX_WALK_METERS,
  options: {
    allowOutStations?: boolean;
    limit?: number;
  } = {},
): CandidateStation[] {
  const allowOut = options.allowOutStations ?? false;
  const limit = options.limit ?? MAX_CANDIDATE_STATIONS;

  // If point explicitly pins a stationId and it exists + is allowed, include it at 0 walk
  const candidates: CandidateStation[] = [];
  for (const station of index.graph.stations) {
    if (station.routes.length === 0) continue;
    const isOut = !isStationEnabled(station.id, stationStatuses);
    if (isOut && !allowOut) continue;

    const isPinned = point.stationId === station.id;
    const distanceMeters = isPinned ? 0 : haversineMeters(point, station);
    if (!isPinned && distanceMeters > maxWalkMeters) continue;

    candidates.push({
      station,
      distanceMeters,
      walkMinutes: isPinned ? 0 : estimateWalkMinutes(distanceMeters),
      isOut,
    });
  }

  candidates.sort((a, b) => {
    if (a.isOut !== b.isOut) return a.isOut ? 1 : -1;
    return a.distanceMeters - b.distanceMeters;
  });

  return candidates.slice(0, limit);
}
