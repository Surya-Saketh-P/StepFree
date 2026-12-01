export type StationStatus = 'in-service' | 'out' | 'unverified';
export type Source = 'mta' | 'simulated' | 'community' | 'fixture';

export interface Station {
  id: string;
  complexId: string;
  name: string;
  lat: number;
  lng: number;
  routes: string[];
  ada?: number;
  borough?: string;
}

export interface RouteMeta {
  id: string;
  shortName: string;
  longName: string;
  color: string;
  textColor: string;
}

export interface RideEdge {
  from: string;
  to: string;
  route: string;
  minutes: number;
  via: string[];
}

export interface TransferEdge {
  from: string;
  to: string;
  fromRoute: string;
  toRoute: string;
  minutes: number;
}

export interface SubwayGraph {
  generatedAt: string;
  bbox: {
    south: number;
    north: number;
    west: number;
    east: number;
  };
  routes: Record<string, RouteMeta>;
  stations: Station[];
  rideEdges: RideEdge[];
  transferEdges: TransferEdge[];
  /** Parent GTFS stop IDs outside the core bbox or non-ADA, so feed matching distinguishes external stations from unmatched equipment. */
  knownExternalStopIds?: string[];
}

/** Raw JSON schema from MTA nyct_ene_equipments.json (verified 2026-12-01). */
export interface MtaRawEquipment {
  station: string;
  borough: string;
  trainno: string;
  equipmentno: string;
  equipmenttype: 'EL' | 'ES' | string;
  serving: string;
  ADA: 'Y' | 'N' | string;
  isactive: 'Y' | 'N' | string;
  nonNYCT: 'Y' | 'N' | string;
  shortdescription: string;
  linesservedbyelevator: string;
  elevatorsgtfsstopid: string;
  elevatormrn: string;
  stationcomplexid: string;
  nextadanorth: string;
  nextadasouth: string;
  redundant: number;
  busconnections: string;
  alternativeroute: string;
}

/** Raw JSON schema from MTA nyct_ene.json (verified 2026-12-01). */
export interface MtaRawOutage {
  station: string;
  borough: string;
  trainno: string;
  equipment: string;
  equipmenttype: 'EL' | 'ES' | string;
  serving: string;
  ADA: 'Y' | 'N' | string;
  outagedate: string;
  estimatedreturntoservice: string;
  reason: string;
  isupcomingoutage: 'Y' | 'N' | string;
  ismaintenanceoutage: 'Y' | 'N' | string;
}

export interface Equipment {
  id: string;
  stationId?: string;
  complexId?: string;
  gtfsStopIds?: string[];
  stationName: string;
  type: 'EL' | 'ES';
  ada: boolean;
  shortDescription: string;
  serving?: string;
  serves: string[];
  alternative?: string;
  isActive: boolean;
  isThirdParty: boolean;
}

export interface Outage {
  equipmentId: string;
  reason?: string;
  since?: string;
  estimatedReturn?: string;
  source: Source;
  isUpcoming?: boolean;
  isMaintenance?: boolean;
}

export interface Leg {
  kind: 'walk' | 'ride' | 'transfer';
  route?: string;
  from: string;
  to: string;
  fromName?: string;
  toName?: string;
  minutes: number;
  stopsPassed?: string[];
  estimated?: boolean;
  requiresAssistance?: boolean;
}

export interface JourneyNote {
  text: string;
  stationId?: string;
  source: Source;
  at?: string;
}

export interface Journey {
  id: string;
  legs: Leg[];
  totalMinutes: number;
  transfers: number;
  tags: string[];
  notes: JourneyNote[];
  unverified: boolean;
  requiresAssistance?: boolean;
  assistanceStationId?: string;
  assistanceStationName?: string;
}

export interface FeedHealth {
  lastSuccess: number | null;
  lastAttempt: number | null;
  stale: boolean;
  error: string | null;
  mode: 'live' | 'fixture';
}

export type CommunityReportType = 'broken' | 'blocked' | 'working_again';

export interface CommunityReport {
  id: string;
  stationId: string;
  type: CommunityReportType;
  note?: string;
  deviceId: string;
  createdAt: number;
}
