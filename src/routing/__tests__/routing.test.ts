import { describe, expect, it } from 'vitest';
import graphData from '@/data/graph.json';
import { buildGraphIndex } from '@/routing/graph';
import { planJourneys } from '@/routing/plan';
import { getWatchedStationIds, replanJourney } from '@/routing/replan';
import type { StationStatus, SubwayGraph } from '@/types';

/**
 * Tiny hand-built accessible subway graph (coords > 1km apart so walk radii don't overlap):
 *
 * Line R1: S1 -> S2 -> S3 -> S4 (each hop 4 min)
 * Line R2: S1 -> S5 -> S4 (each hop 6 min, fewer hops but slower overall unless S2/S3 blocked)
 * Line R3: S2 -> S6 -> S4 (transfer at S2 costs 3 min; S2->S6 3 min, S6->S4 3 min)
 * Complex C2 holds S2 so transferring R1 <-> R3 at S2 is valid when S2 is enabled.
 */
function makeTinyGraph(): SubwayGraph {
  return {
    generatedAt: '2026-12-01T00:00:00Z',
    bbox: { south: 40.6, north: 40.9, west: -74.1, east: -73.8 },
    routes: {
      R1: { id: 'R1', shortName: 'R1', longName: 'Route 1', color: '#0062CF', textColor: '#FFFFFF' },
      R2: { id: 'R2', shortName: 'R2', longName: 'Route 2', color: '#EB6800', textColor: '#FFFFFF' },
      R3: { id: 'R3', shortName: 'R3', longName: 'Route 3', color: '#15803D', textColor: '#FFFFFF' },
    },
    stations: [
      { id: 'S1', complexId: 'C1', name: 'Start Sq', lat: 40.70, lng: -74.00, routes: ['R1', 'R2'], ada: 1 },
      { id: 'S2', complexId: 'C2', name: 'Midtown Hub', lat: 40.72, lng: -74.00, routes: ['R1', 'R3'], ada: 1 },
      { id: 'S3', complexId: 'C3', name: 'Bridge St', lat: 40.74, lng: -74.00, routes: ['R1'], ada: 1 },
      { id: 'S4', complexId: 'C4', name: 'End Terminal', lat: 40.76, lng: -74.00, routes: ['R1', 'R2', 'R3'], ada: 1 },
      { id: 'S5', complexId: 'C5', name: 'Bypass Av', lat: 40.73, lng: -73.98, routes: ['R2'], ada: 1 },
      { id: 'S6', complexId: 'C6', name: 'Crosstown St', lat: 40.74, lng: -73.97, routes: ['R3'], ada: 1 },
    ],
    rideEdges: [
      { from: 'S1', to: 'S2', route: 'R1', minutes: 4, via: [] },
      { from: 'S2', to: 'S3', route: 'R1', minutes: 4, via: ['Skipped Local'] },
      { from: 'S3', to: 'S4', route: 'R1', minutes: 4, via: [] },
      { from: 'S1', to: 'S5', route: 'R2', minutes: 8, via: [] },
      { from: 'S5', to: 'S4', route: 'R2', minutes: 8, via: [] },
      { from: 'S2', to: 'S6', route: 'R3', minutes: 3, via: [] },
      { from: 'S6', to: 'S4', route: 'R3', minutes: 3, via: [] },
    ],
    transferEdges: [
      { from: 'S1', to: 'S1', fromRoute: 'R1', toRoute: 'R2', minutes: 5 },
      { from: 'S1', to: 'S1', fromRoute: 'R2', toRoute: 'R1', minutes: 5 },
      { from: 'S2', to: 'S2', fromRoute: 'R1', toRoute: 'R3', minutes: 3 },
      { from: 'S2', to: 'S2', fromRoute: 'R3', toRoute: 'R1', minutes: 3 },
    ],
  };
}

/**
 * Graph with a hub transfer required on fastest route so Fastest vs Fewest transfers vs Avoid hub differ:
 * Origin S1 -> Hub H1 (4 min on R1) -> S4 (4 min on R2) = 8 min + 3 min transfer + 4 wait = 15 min (1 transfer)
 * Direct slower R3: S1 -> S5 -> S4 = 16 min + 4 wait = 20 min (0 transfers, Fastest=15, Fewest transfers=20)
 * Alternate hub H2: S1 -> H2 (5 min on R1) -> S4 (5 min on R4) = 10 min + 3 min transfer + 4 wait = 17 min (Avoids H1)
 */
function makeAlternativesGraph(): SubwayGraph {
  return {
    generatedAt: '2026-12-01T00:00:00Z',
    bbox: { south: 40.6, north: 40.9, west: -74.1, east: -73.8 },
    routes: {
      R1: { id: 'R1', shortName: 'R1', longName: 'R1', color: '#0062CF', textColor: '#FFFFFF' },
      R2: { id: 'R2', shortName: 'R2', longName: 'R2', color: '#EB6800', textColor: '#FFFFFF' },
      R3: { id: 'R3', shortName: 'R3', longName: 'R3', color: '#15803D', textColor: '#FFFFFF' },
      R4: { id: 'R4', shortName: 'R4', longName: 'R4', color: '#799534', textColor: '#FFFFFF' },
    },
    stations: [
      { id: 'S1', complexId: 'C1', name: 'Origin St', lat: 40.70, lng: -74.00, routes: ['R1', 'R3'], ada: 1 },
      { id: 'H1', complexId: 'CH1', name: 'Busy Hub', lat: 40.72, lng: -74.00, routes: ['R1', 'R2', 'R4'], ada: 1 },
      { id: 'H2', complexId: 'CH2', name: 'Quiet Hub', lat: 40.72, lng: -73.98, routes: ['R1', 'R4'], ada: 1 },
      { id: 'S5', complexId: 'C5', name: 'Direct Mid', lat: 40.73, lng: -73.96, routes: ['R3'], ada: 1 },
      { id: 'S4', complexId: 'C4', name: 'Dest St', lat: 40.76, lng: -74.00, routes: ['R2', 'R3', 'R4'], ada: 1 },
    ],
    rideEdges: [
      { from: 'S1', to: 'H1', route: 'R1', minutes: 4, via: [] },
      { from: 'H1', to: 'S4', route: 'R2', minutes: 4, via: [] },
      { from: 'S1', to: 'H2', route: 'R1', minutes: 5, via: [] },
      { from: 'H2', to: 'S4', route: 'R4', minutes: 5, via: [] },
      { from: 'S1', to: 'S5', route: 'R3', minutes: 8, via: [] },
      { from: 'S5', to: 'S4', route: 'R3', minutes: 8, via: [] },
    ],
    transferEdges: [
      { from: 'H1', to: 'H1', fromRoute: 'R1', toRoute: 'R2', minutes: 3 },
      { from: 'H1', to: 'H1', fromRoute: 'R1', toRoute: 'R4', minutes: 3 },
      { from: 'H1', to: 'H1', fromRoute: 'R2', toRoute: 'R4', minutes: 3 },
      { from: 'H2', to: 'H2', fromRoute: 'R1', toRoute: 'R4', minutes: 3 },
    ],
  };
}

describe('step-free routing engine', () => {
  it('computes shortest path on a tiny hand-built graph with expected legs and minutes', () => {
    const index = buildGraphIndex(makeTinyGraph());
    const result = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
    );

    expect(result.noRoute).toBe(false);
    expect(result.journeys.length).toBeGreaterThanOrEqual(1);
    const fastest = result.journeys[0]!;
    // Walk 0 + wait 4 + ride S1->S2(4) + S2->S3(4) + S3->S4(4) = 16 min, 0 transfers
    expect(fastest.totalMinutes).toBe(16);
    expect(fastest.transfers).toBe(0);
    expect(fastest.legs).toHaveLength(1);
    expect(fastest.legs[0]).toMatchObject({
      kind: 'ride',
      route: 'R1',
      from: 'S1',
      to: 'S4',
      minutes: 12,
    });
    expect(fastest.legs[0]?.stopsPassed).toEqual(['Midtown Hub', 'Skipped Local', 'Bridge St']);
  });

  it('never boards, alights, or transfers at an out station, but CAN ride through it', () => {
    const index = buildGraphIndex(makeTinyGraph());
    // S2 (Midtown Hub) and S3 (Bridge St) are out:
    // - Rider can STILL ride R1 from S1 -> S4 passing through S2 and S3!
    // - Rider CANNOT transfer at S2, board at S2, or alight at S2.
    const statuses: Record<string, StationStatus> = { S2: 'out', S3: 'out' };

    // 1. Riding through S2 and S3 works
    const rideThrough = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
      statuses,
    );
    expect(rideThrough.noRoute).toBe(false);
    expect(rideThrough.journeys[0]?.legs[0]?.from).toBe('S1');
    expect(rideThrough.journeys[0]?.legs[0]?.to).toBe('S4');

    // 2. Trying to go to S6 (which requires transferring at S2) fails step-free routing!
    const transferBlocked = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.74, lng: -73.97, stationId: 'S6' },
      { S2: 'out' },
    );
    expect(transferBlocked.noRoute).toBe(true);
    expect(transferBlocked.journeys).toEqual([]);
    expect(transferBlocked.assistanceJourney?.requiresAssistance).toBe(true);

    // 3. Trying to board at S2 (even with stationId pinned) is disallowed
    const boardBlocked = planJourneys(
      index,
      { lat: 40.72, lng: -74.00, stationId: 'S2' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
      { S2: 'out' },
    );
    expect(boardBlocked.noRoute).toBe(true);
    expect(boardBlocked.journeys).toEqual([]);

    // 4. Trying to alight at S3 is disallowed
    const alightBlocked = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.74, lng: -74.00, stationId: 'S3' },
      { S3: 'out' },
    );
    expect(alightBlocked.noRoute).toBe(true);
    expect(alightBlocked.journeys).toEqual([]);
  });

  it('returns distinct sorted alternatives with Fastest and Fewest transfers tags and explanation notes', () => {
    const index = buildGraphIndex(makeAlternativesGraph());

    // Normal run: should find Fastest (via H1, 15m, 1 transfer), Avoid hub (via H2, 17m, 1 transfer), Fewest transfers (via S5, 20m, 0 transfers)
    const normal = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
    );
    expect(normal.noRoute).toBe(false);
    expect(normal.journeys).toHaveLength(3);
    expect(normal.journeys.map((j) => j.totalMinutes)).toEqual([15, 17, 20]);
    expect(normal.journeys[0]!.tags).toContain('Fastest');
    expect(normal.journeys[2]!.tags).toContain('Fewest transfers');

    // Now fail Busy Hub (H1): fastest baseline used H1 to transfer -> new fastest uses H2 (17m, +2 min) with explanation!
    const withOutage = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
      { H1: 'out', H2: 'unverified' },
      {
        outageDetails: {
          H1: [
            {
              stationId: 'H1',
              equipmentId: 'EL100',
              equipmentDescription: 'Mezzanine to platform',
              since: '12/01/2026 08:00:00 AM',
              estimatedReturn: '12/01/2026 02:00:00 PM',
              source: 'simulated',
            },
          ],
        },
        nowIso: '2026-12-01T10:00:00Z',
      },
    );

    expect(withOutage.noRoute).toBe(false);
    const rerouted = withOutage.journeys[0]!;
    expect(rerouted.totalMinutes).toBe(17);
    expect(rerouted.unverified).toBe(true); // H2 was unverified
    expect(rerouted.notes[0]?.text).toContain('Avoids Busy Hub: Mezzanine to platform');
    expect(rerouted.notes[0]?.text).toContain('Adds 2 min.');
    expect(rerouted.notes[0]?.source).toBe('simulated');
  });

  it('builds correct watch list and replans from current state when a remaining stop fails', () => {
    const index = buildGraphIndex(makeAlternativesGraph());
    const initial = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.76, lng: -74.00, stationId: 'S4' },
    );
    const activeJourney = initial.journeys[0]!; // ride R1 S1->H1, transfer H1->H1, ride R2 H1->S4
    expect(activeJourney.legs).toHaveLength(3);

    // Watch list should include S1, H1, S4 (no pass-throughs)
    const watched = getWatchedStationIds(activeJourney, 0, index);
    expect(watched.sort()).toEqual(['H1', 'S1', 'S4']);

    // While riding leg 0 (R1: S1 -> H1), H1 goes out!
    // S1 -> H1 is the only hop on R1 to H1 and H1 is now out; fallback or next downstream enabled stop is checked.
    // Test on tinyGraph where R1 goes S1 -> S2 -> S3 -> S4 and S2 is skipped/disabled:
    const tinyIndex = buildGraphIndex(makeTinyGraph());
    const tinyPlan = planJourneys(
      tinyIndex,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.74, lng: -73.97, stationId: 'S6' },
    );
    // Journey: ride R1 S1->S2, transfer S2->S2 (R1->R3), ride R3 S2->S6
    const tinyJourney = tinyPlan.journeys[0]!;
    expect(tinyJourney.legs.map((l) => l.kind)).toEqual(['ride', 'transfer', 'ride']);

    // Now simulate rider is on leg 0 (riding R1 S1 -> S2) and S2 goes out, while S4 has a transfer?
    // Even simpler: add transfer on AlternativesGraph where S1->H1 (R1) transfers to H1->S4 (R2),
    // and let's test riding S1 -> H1 on R1 when H1 goes out with no downstream R1 stops vs transfer leg!
    const replanFromTransfer = replanJourney({
      index,
      journey: activeJourney,
      currentLegIndex: 1, // at transfer H1 (not boarded R2 yet) -> walks/restarts from nearby if H1 out
      originPoint: { lat: 40.70, lng: -74.00, stationId: 'S1' },
      destinationPoint: { lat: 40.76, lng: -74.00, stationId: 'S4' },
      stationStatuses: { H1: 'out' },
      maxWalkMeters: 2500, // H2 is ~1.7 km from H1
    });
    expect(replanFromTransfer.noRoute).toBe(false);
    expect(replanFromTransfer.journeys[0]?.legs.some((l) => l.from === 'H1' || l.to === 'H1')).toBe(
      false,
    );

    // Also test riding multi-stop R1 (S1 -> S2 -> S3 -> S4) when S3 goes out while riding leg 0 from S1 -> S3:
    const tinyS1ToS3 = planJourneys(
      tinyIndex,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.74, lng: -74.00, stationId: 'S3' },
    ).journeys[0]!;
    // Suppose S3 goes out while riding R1 from S1 -> S3, and destination is S4!
    const replanWhileRiding = replanJourney({
      index: tinyIndex,
      journey: tinyS1ToS3,
      currentLegIndex: 0,
      originPoint: { lat: 40.70, lng: -74.00, stationId: 'S1' },
      destinationPoint: { lat: 40.76, lng: -74.00, stationId: 'S4' },
      stationStatuses: { S3: 'out' },
    });
    expect(replanWhileRiding.noRoute).toBe(false);
    // Next downstream enabled station on R1 from S1 toward S3 is S2!
    expect(replanWhileRiding.replanStartStationId).toBe('S2');
    // From S2 (already aboard R1), it rides through disabled S3 to S4!
    expect(replanWhileRiding.journeys[0]?.legs[0]?.to).toBe('S4');
  });

  it('returns structured assistance result when no step-free route exists', () => {
    const index = buildGraphIndex(makeTinyGraph());
    const result = planJourneys(
      index,
      { lat: 40.70, lng: -74.00, stationId: 'S1' },
      { lat: 40.74, lng: -73.97, stationId: 'S6' },
      { S2: 'out' },
    );

    expect(result.noRoute).toBe(true);
    expect(result.journeys).toEqual([]);
    expect(result.assistanceJourney).toBeDefined();
    expect(result.assistanceJourney?.requiresAssistance).toBe(true);
    expect(result.assistanceJourney?.assistanceStationId).toBe('S2');
    expect(result.message).toBe(
      'No fully step-free route is available right now. The closest option needs assistance at Midtown Hub.',
    );
    expect(result.assistanceJourney?.legs.some((l) => l.requiresAssistance)).toBe(true);
  });

  it('plans a real step-free route across the bundled NYC subway graph', () => {
    const nycIndex = buildGraphIndex(graphData as SubwayGraph);
    // Times Sq-42 St (127: 40.75529, -73.987495) to Atlantic Av-Barclays Ctr (235 / D24: 40.68446, -73.97689)
    const result = planJourneys(
      nycIndex,
      { lat: 40.75529, lng: -73.987495 },
      { lat: 40.68446, lng: -73.97689 },
    );
    expect(result.noRoute).toBe(false);
    expect(result.journeys.length).toBeGreaterThanOrEqual(1);
    expect(result.journeys.length).toBeLessThanOrEqual(3);
    expect(result.journeys[0]!.tags).toContain('Fastest');
  });
});
