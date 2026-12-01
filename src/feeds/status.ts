import type { OutageDetail } from '@/routing/explain';
import type {
  CommunityReport,
  Equipment,
  FeedHealth,
  Outage,
  Station,
  StationStatus,
} from '@/types';

export const FEED_STALE_MS = 3 * 60 * 1000; // 3 minutes
export const COMMUNITY_BROKEN_WINDOW_MS = 60 * 60 * 1000; // 60 minutes
export const COMMUNITY_REPORT_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface StationStatusComputation {
  statuses: Record<string, StationStatus>;
  outageDetails: Record<string, OutageDetail[]>;
  activeOutagesByEquipment: Record<string, Outage[]>;
  communityNotesByStation: Record<string, string[]>;
}

export function isFeedStale(feedHealth: FeedHealth, nowMs: number = Date.now()): boolean {
  if (feedHealth.stale) return true;
  if (feedHealth.error !== null) return true;
  if (feedHealth.lastSuccess === null) return true;
  return nowMs - feedHealth.lastSuccess > FEED_STALE_MS;
}

export function computeStationStatuses(params: {
  stations: Station[];
  equipmentByStation: Record<string, Equipment[]>;
  outages: Outage[];
  simulatedOutages?: Outage[];
  feedHealth: FeedHealth;
  unmatchedStationIds?: Set<string>;
  communityReports?: CommunityReport[];
  nowMs?: number;
}): StationStatusComputation {
  const {
    stations,
    equipmentByStation,
    outages,
    simulatedOutages = [],
    feedHealth,
    unmatchedStationIds = new Set<string>(),
    communityReports = [],
    nowMs = Date.now(),
  } = params;

  const activeOutagesByEquipment: Record<string, Outage[]> = {};
  for (const outage of [...outages, ...simulatedOutages]) {
    if (outage.isUpcoming) continue;
    const list = activeOutagesByEquipment[outage.equipmentId] ?? [];
    list.push(outage);
    activeOutagesByEquipment[outage.equipmentId] = list;
  }

  const globalFeedUnverified = isFeedStale(feedHealth, nowMs);
  const statuses: Record<string, StationStatus> = {};
  const outageDetails: Record<string, OutageDetail[]> = {};
  const communityNotesByStation: Record<string, string[]> = {};

  // Index non-expired community reports by station
  const reportsByStation = new Map<string, CommunityReport[]>();
  for (const r of communityReports) {
    if (nowMs - r.createdAt > COMMUNITY_REPORT_EXPIRY_MS) continue;
    const arr = reportsByStation.get(r.stationId) ?? [];
    arr.push(r);
    reportsByStation.set(r.stationId, arr);
  }

  for (const station of stations) {
    const eqList = equipmentByStation[station.id] ?? [];
    const detailsForStation: OutageDetail[] = [];

    for (const eq of eqList) {
      // Only active ADA elevators can mark a station out for routing.
      if (!eq.isActive || eq.type !== 'EL' || !eq.ada) continue;
      const eqOutages = activeOutagesByEquipment[eq.id] ?? [];
      for (const o of eqOutages) {
        detailsForStation.push({
          stationId: station.id,
          stationName: station.name,
          equipmentId: eq.id,
          equipmentDescription: eq.shortDescription || eq.serving || 'Elevator',
          since: o.since,
          estimatedReturn: o.estimatedReturn,
          source: o.source,
          isThirdParty: eq.isThirdParty,
        });
      }
    }

    // Also allow simulated station-level outages whose equipmentId uses `SIM:${station.id}`
    const simStationOutages = activeOutagesByEquipment[`SIM:${station.id}`] ?? [];
    for (const o of simStationOutages) {
      detailsForStation.push({
        stationId: station.id,
        stationName: station.name,
        equipmentId: o.equipmentId,
        equipmentDescription: 'Accessible elevator',
        since: o.since,
        estimatedReturn: o.estimatedReturn,
        source: o.source,
        isThirdParty: false,
      });
    }

    const stationReports = reportsByStation.get(station.id) ?? [];
    const notes: string[] = [];

    if (detailsForStation.length > 0) {
      statuses[station.id] = 'out';
      outageDetails[station.id] = detailsForStation;

      if (stationReports.some((r) => r.type === 'working_again')) {
        notes.push('Community says working again (not confirmed by the MTA)');
      }
    } else if (globalFeedUnverified || unmatchedStationIds.has(station.id)) {
      statuses[station.id] = 'unverified';
    } else {
      // 2+ distinct "broken" reports within 60 minutes on a station MTA shows in service turns it unverified.
      const recentBrokenDevices = new Set(
        stationReports
          .filter((r) => r.type === 'broken' && nowMs - r.createdAt <= COMMUNITY_BROKEN_WINDOW_MS)
          .map((r) => r.deviceId),
      );
      if (recentBrokenDevices.size >= 2) {
        statuses[station.id] = 'unverified';
        notes.push('Community reports a problem. MTA shows in service.');
      } else {
        statuses[station.id] = 'in-service';
      }
    }

    if (notes.length > 0) {
      communityNotesByStation[station.id] = notes;
    }
  }

  return {
    statuses,
    outageDetails,
    activeOutagesByEquipment,
    communityNotesByStation,
  };
}
