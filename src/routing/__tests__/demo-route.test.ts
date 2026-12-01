import { describe, expect, it } from 'vitest';
import { loadFixtureFeeds } from '@/feeds/mta';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { getAffectedRemainingLegIndices, getWatchedStationIds } from '@/routing/replan';
import { useStepFreeStore } from '@/state/store';

describe('demo route and simulated outage reroute', () => {
  it('completes plan -> start trip -> simulated outage -> reroute on the NYC demo route within 5 s', () => {
    const startMs = Date.now();
    const store = useStepFreeStore.getState();

    // Load recorded MTA fixture snapshot (offline safe)
    const fixture = loadFixtureFeeds(0);
    store.applyFeedSuccess(fixture);
    store.clearSimulatedOutages();

    const originStation = BUNDLED_GRAPH_INDEX.stationById.get('R14')!; // 57 St-7 Av
    const destStation = BUNDLED_GRAPH_INDEX.stationById.get('L02')!; // 6 Av
    expect(originStation).toBeDefined();
    expect(destStation).toBeDefined();

    store.setOrigin({
      label: originStation.name,
      lat: originStation.lat,
      lng: originStation.lng,
      stationId: originStation.id,
    });
    store.setDestination({
      label: destStation.name,
      lat: destStation.lat,
      lng: destStation.lng,
      stationId: destStation.id,
    });

    const plan = store.planCurrentTrip();
    expect(plan).not.toBeNull();
    expect(plan!.noRoute).toBe(false);
    const fastest = plan!.journeys[0]!;
    expect(fastest.totalMinutes).toBe(18);

    // Start trip
    store.startTrip(fastest);
    const trip1 = useStepFreeStore.getState().activeTrip!;
    const watched = getWatchedStationIds(trip1.journey, trip1.currentLegIndex, BUNDLED_GRAPH_INDEX);
    expect(watched).toContain('R20'); // 14 St-Union Sq transfer hub

    // Simulate elevator outage at 14 St-Union Sq (R20)
    store.simulateStationOutage('R20');
    const stateAfterSim = useStepFreeStore.getState();
    expect(stateAfterSim.stationStatuses['R20']).toBe('out');
    expect(stateAfterSim.simulatedOutages.some((o) => o.source === 'simulated')).toBe(true);

    const affected = getAffectedRemainingLegIndices(
      stateAfterSim.activeTrip!.journey,
      stateAfterSim.activeTrip!.currentLegIndex,
      stateAfterSim.stationStatuses,
      BUNDLED_GRAPH_INDEX,
    );
    expect(affected.length).toBeGreaterThanOrEqual(1);

    // Reroute avoiding 14 St-Union Sq (R20)
    const reroute = stateAfterSim.rerouteActiveTrip();
    const elapsedMs = Date.now() - startMs;
    expect(elapsedMs).toBeLessThan(5000);
    expect(reroute).not.toBeNull();
    expect(reroute!.noRoute).toBe(false);

    const newJourney = reroute!.journeys[0]!;
    expect(newJourney.legs.some((l) => l.from === 'R20' || l.to === 'R20')).toBe(false);
    expect(newJourney.totalMinutes - fastest.totalMinutes).toBeLessThanOrEqual(15);
  });
});
