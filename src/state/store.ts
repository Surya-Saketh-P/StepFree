import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { fetchMtaFeeds, isFixtureModeEnabled, type FetchFeedsResult } from '@/feeds/mta';
import { matchEquipmentToStations } from '@/feeds/match';
import { computeStationStatuses } from '@/feeds/status';
import { BUNDLED_GRAPH, BUNDLED_GRAPH_INDEX, KNOWN_EXTERNAL_STOP_IDS } from '@/routing/bundledGraph';
import { DEFAULT_MAX_WALK_METERS } from '@/routing/constants';
import type { OutageDetail } from '@/routing/explain';
import type { GeoPoint } from '@/routing/graph';
import { planJourneys, type PlanResult } from '@/routing/plan';
import { replanJourney } from '@/routing/replan';
import type {
  CommunityReport,
  Equipment,
  FeedHealth,
  Journey,
  Outage,
  StationStatus,
} from '@/types';
import { getAppStorage } from './storage';

export interface ActiveTripState {
  journey: Journey;
  currentLegIndex: number;
  originPoint: GeoPoint;
  destinationPoint: GeoPoint;
  alertDismissed: boolean;
  lastAlertKey: string | null;
}

export interface NamedPoint extends GeoPoint {
  label: string;
}

function generateDeviceId(): string {
  return `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

function formatNowMta(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = d.getFullYear();
  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${mm}/${dd}/${yyyy} ${String(hours).padStart(2, '0')}:${mins}:${secs} ${ampm}`;
}

export interface StepFreeStore {
  // Persisted settings & cache
  maxWalkMeters: number;
  deviceId: string;
  demoModeEnabled: boolean;
  cachedEquipments: Equipment[];
  cachedOutages: Outage[];
  feedHealth: FeedHealth;
  localReports: CommunityReport[];

  // Derived feed/status state
  stationStatuses: Record<string, StationStatus>;
  equipmentByStation: Record<string, Equipment[]>;
  outageDetails: Record<string, OutageDetail[]>;
  activeOutagesByEquipment: Record<string, Outage[]>;
  communityNotesByStation: Record<string, string[]>;
  unmatchedEquipments: Equipment[];
  unmatchedStationIds: string[];
  externalEquipmentCount: number;
  simulatedOutages: Outage[];

  // Planner state
  origin: NamedPoint | null;
  destination: NamedPoint | null;
  isPlanning: boolean;
  planError: string | null;
  planResult: PlanResult | null;
  selectedJourneyId: string | null;

  // Active trip state
  activeTrip: ActiveTripState | null;

  // Actions
  setMaxWalkMeters: (meters: number) => void;
  setDemoModeEnabled: (enabled: boolean) => void;
  setOrigin: (point: NamedPoint | null) => void;
  setDestination: (point: NamedPoint | null) => void;
  selectJourney: (id: string) => void;
  refreshFeeds: () => Promise<void>;
  applyFeedSuccess: (result: FetchFeedsResult) => void;
  applyFeedError: (errorMessage: string) => void;
  recomputeStatuses: (nowMs?: number) => void;
  setCommunityReports: (reports: CommunityReport[]) => void;
  addLocalReport: (report: CommunityReport) => void;
  simulateStationOutage: (stationId: string) => void;
  clearSimulatedOutages: () => void;
  planCurrentTrip: () => PlanResult | null;
  startTrip: (journey: Journey) => void;
  advanceTripStep: () => void;
  endTrip: () => void;
  dismissTripAlert: () => void;
  rerouteActiveTrip: () => PlanResult | null;
}

function buildDerivedState(params: {
  equipments: Equipment[];
  outages: Outage[];
  simulatedOutages: Outage[];
  feedHealth: FeedHealth;
  communityReports: CommunityReport[];
  nowMs?: number;
}) {
  const matched = matchEquipmentToStations(
    params.equipments,
    BUNDLED_GRAPH.stations,
    BUNDLED_GRAPH.routes,
    KNOWN_EXTERNAL_STOP_IDS,
  );
  const computed = computeStationStatuses({
    stations: BUNDLED_GRAPH.stations,
    equipmentByStation: matched.byStationId,
    outages: params.outages,
    simulatedOutages: params.simulatedOutages,
    feedHealth: params.feedHealth,
    unmatchedStationIds: matched.unmatchedStationIds,
    communityReports: params.communityReports,
    nowMs: params.nowMs,
  });

  return {
    equipmentByStation: matched.byStationId,
    unmatchedEquipments: matched.unmatched,
    unmatchedStationIds: Array.from(matched.unmatchedStationIds),
    externalEquipmentCount: matched.externalCount,
    stationStatuses: computed.statuses,
    outageDetails: computed.outageDetails,
    activeOutagesByEquipment: computed.activeOutagesByEquipment,
    communityNotesByStation: computed.communityNotesByStation,
  };
}

const initialFeedHealth: FeedHealth = {
  lastSuccess: null,
  lastAttempt: null,
  stale: true,
  error: null,
  mode: isFixtureModeEnabled() ? 'fixture' : 'live',
};

const initialDerived = buildDerivedState({
  equipments: [],
  outages: [],
  simulatedOutages: [],
  feedHealth: initialFeedHealth,
  communityReports: [],
});

export const useStepFreeStore = create<StepFreeStore>()(
  persist(
    (set, get) => ({
      maxWalkMeters: DEFAULT_MAX_WALK_METERS,
      deviceId: generateDeviceId(),
      demoModeEnabled: process.env.EXPO_PUBLIC_DEMO_MODE === 'true',
      cachedEquipments: [],
      cachedOutages: [],
      feedHealth: initialFeedHealth,
      localReports: [],

      ...initialDerived,
      simulatedOutages: [],

      origin: null,
      destination: null,
      isPlanning: false,
      planError: null,
      planResult: null,
      selectedJourneyId: null,
      activeTrip: null,

      setMaxWalkMeters: (meters) => set({ maxWalkMeters: meters }),
      setDemoModeEnabled: (enabled) => set({ demoModeEnabled: enabled }),
      setOrigin: (point) => set({ origin: point, planError: null }),
      setDestination: (point) => set({ destination: point, planError: null }),
      selectJourney: (id) => set({ selectedJourneyId: id }),

      refreshFeeds: async () => {
        try {
          const result = await fetchMtaFeeds({ forceFixture: isFixtureModeEnabled() });
          get().applyFeedSuccess(result);
        } catch (err) {
          get().applyFeedError(err instanceof Error ? err.message : 'Feed unavailable');
        }
      },

      applyFeedSuccess: (result) => {
        const nextHealth: FeedHealth = {
          lastSuccess: result.fetchedAt,
          lastAttempt: result.fetchedAt,
          stale: false,
          error: null,
          mode: result.mode,
        };
        const state = get();
        const derived = buildDerivedState({
          equipments: result.equipments,
          outages: result.outages,
          simulatedOutages: state.simulatedOutages,
          feedHealth: nextHealth,
          communityReports: state.localReports,
          nowMs: result.fetchedAt,
        });
        set({
          cachedEquipments: result.equipments,
          cachedOutages: result.outages,
          feedHealth: nextHealth,
          ...derived,
        });
      },

      applyFeedError: (errorMessage) => {
        const now = Date.now();
        const state = get();
        const nextHealth: FeedHealth = {
          ...state.feedHealth,
          lastAttempt: now,
          stale: true,
          error: errorMessage,
        };
        const derived = buildDerivedState({
          equipments: state.cachedEquipments,
          outages: state.cachedOutages,
          simulatedOutages: state.simulatedOutages,
          feedHealth: nextHealth,
          communityReports: state.localReports,
          nowMs: now,
        });
        set({
          feedHealth: nextHealth,
          ...derived,
        });
      },

      recomputeStatuses: (nowMs = Date.now()) => {
        const state = get();
        const stale =
          state.feedHealth.error !== null ||
          state.feedHealth.lastSuccess === null ||
          nowMs - state.feedHealth.lastSuccess > 3 * 60 * 1000;
        const nextHealth: FeedHealth = { ...state.feedHealth, stale };
        const derived = buildDerivedState({
          equipments: state.cachedEquipments,
          outages: state.cachedOutages,
          simulatedOutages: state.simulatedOutages,
          feedHealth: nextHealth,
          communityReports: state.localReports,
          nowMs,
        });
        set({
          feedHealth: nextHealth,
          ...derived,
        });
      },

      setCommunityReports: (reports) => {
        const state = get();
        const derived = buildDerivedState({
          equipments: state.cachedEquipments,
          outages: state.cachedOutages,
          simulatedOutages: state.simulatedOutages,
          feedHealth: state.feedHealth,
          communityReports: reports,
        });
        set({
          localReports: reports,
          ...derived,
        });
      },

      addLocalReport: (report) => {
        const next = [report, ...get().localReports];
        get().setCommunityReports(next);
      },

      simulateStationOutage: (stationId) => {
        const state = get();
        const stationEq = (state.equipmentByStation[stationId] ?? []).find(
          (e) => e.isActive && e.type === 'EL' && e.ada,
        );
        const equipmentId = stationEq?.id ?? `SIM:${stationId}`;
        const existing = state.simulatedOutages.some((o) => o.equipmentId === equipmentId);
        const nextSim: Outage[] = existing
          ? state.simulatedOutages
          : [
              ...state.simulatedOutages,
              {
                equipmentId,
                reason: 'Simulated outage for Demo Mode',
                since: formatNowMta(),
                estimatedReturn: 'Unknown (Simulated)',
                source: 'simulated',
              },
            ];

        const derived = buildDerivedState({
          equipments: state.cachedEquipments,
          outages: state.cachedOutages,
          simulatedOutages: nextSim,
          feedHealth: state.feedHealth,
          communityReports: state.localReports,
        });
        set({
          simulatedOutages: nextSim,
          ...derived,
          activeTrip: state.activeTrip
            ? { ...state.activeTrip, alertDismissed: false }
            : null,
        });
      },

      clearSimulatedOutages: () => {
        const state = get();
        const derived = buildDerivedState({
          equipments: state.cachedEquipments,
          outages: state.cachedOutages,
          simulatedOutages: [],
          feedHealth: state.feedHealth,
          communityReports: state.localReports,
        });
        set({
          simulatedOutages: [],
          ...derived,
        });
      },

      planCurrentTrip: () => {
        const state = get();
        if (!state.origin || !state.destination) {
          set({ planError: 'Please choose both a starting point and destination.' });
          return null;
        }
        set({ isPlanning: true, planError: null });
        const result = planJourneys(
          BUNDLED_GRAPH_INDEX,
          state.origin,
          state.destination,
          state.stationStatuses,
          {
            maxWalkMeters: state.maxWalkMeters,
            outageDetails: state.outageDetails,
          },
        );
        set({
          isPlanning: false,
          planResult: result,
          selectedJourneyId:
            result.journeys[0]?.id ?? result.assistanceJourney?.id ?? null,
        });
        return result;
      },

      startTrip: (journey) => {
        const state = get();
        if (!state.origin || !state.destination) return;
        set({
          activeTrip: {
            journey,
            currentLegIndex: 0,
            originPoint: state.origin,
            destinationPoint: state.destination,
            alertDismissed: false,
            lastAlertKey: null,
          },
        });
      },

      advanceTripStep: () => {
        const trip = get().activeTrip;
        if (!trip) return;
        const nextIdx = Math.min(trip.currentLegIndex + 1, trip.journey.legs.length - 1);
        set({
          activeTrip: {
            ...trip,
            currentLegIndex: nextIdx,
          },
        });
      },

      endTrip: () => set({ activeTrip: null }),

      dismissTripAlert: () => {
        const trip = get().activeTrip;
        if (!trip) return;
        set({
          activeTrip: {
            ...trip,
            alertDismissed: true,
          },
        });
      },

      rerouteActiveTrip: () => {
        const state = get();
        const trip = state.activeTrip;
        if (!trip) return null;

        const result = replanJourney({
          index: BUNDLED_GRAPH_INDEX,
          journey: trip.journey,
          currentLegIndex: trip.currentLegIndex,
          originPoint: trip.originPoint,
          destinationPoint: trip.destinationPoint,
          stationStatuses: state.stationStatuses,
          maxWalkMeters: state.maxWalkMeters,
          outageDetails: state.outageDetails,
        });

        const nextJourney = result.journeys[0] ?? result.assistanceJourney;
        if (nextJourney) {
          set({
            planResult: result,
            selectedJourneyId: nextJourney.id,
            activeTrip: {
              ...trip,
              journey: nextJourney,
              currentLegIndex: 0,
              alertDismissed: false,
              lastAlertKey: null,
            },
          });
        } else {
          set({ planResult: result });
        }
        return result;
      },
    }),
    {
      name: 'stepfree-nyc-store',
      storage: createJSONStorage(() => getAppStorage()),
      partialize: (state) => ({
        maxWalkMeters: state.maxWalkMeters,
        deviceId: state.deviceId,
        demoModeEnabled: state.demoModeEnabled,
        cachedEquipments: state.cachedEquipments,
        cachedOutages: state.cachedOutages,
        feedHealth: state.feedHealth,
        localReports: state.localReports,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.recomputeStatuses();
        }
      },
    },
  ),
);
