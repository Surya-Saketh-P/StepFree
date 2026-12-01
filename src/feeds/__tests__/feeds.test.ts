import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUNDLED_GRAPH, KNOWN_EXTERNAL_STOP_IDS } from '@/routing/bundledGraph';
import { loadFixtureFeeds, resetFixtureLoopForTest } from '@/feeds/mta';
import { matchEquipmentToStations } from '@/feeds/match';
import { normalizeEquipments, normalizeOutages } from '@/feeds/normalize';
import { FeedPoller, nextBackoffDelayMs } from '@/feeds/poller';
import { computeStationStatuses, FEED_STALE_MS } from '@/feeds/status';
import type { Equipment, FeedHealth, MtaRawEquipment, MtaRawOutage, Station } from '@/types';

describe('feeds normalization, matching, status, and poller', () => {
  beforeEach(() => {
    resetFixtureLoopForTest();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('joins equipment and outages, ignores upcoming outages, and preserves ADA flags', () => {
    const rawEquip: MtaRawEquipment[] = [
      {
        station: '14 St-Union Sq',
        borough: '',
        trainno: 'L/N/Q/R/W',
        equipmentno: 'EL218',
        equipmenttype: 'EL',
        serving: 'mezzanine to L platform',
        ADA: 'Y',
        isactive: 'Y',
        nonNYCT: 'N',
        shortdescription: 'Mezzanine to L platform',
        linesservedbyelevator: 'L',
        elevatorsgtfsstopid: 'L03/R20',
        elevatormrn: '117',
        stationcomplexid: '602',
        nextadanorth: '',
        nextadasouth: '',
        redundant: 0,
        busconnections: '',
        alternativeroute: 'Use bus M14',
      },
      {
        station: '14 St-Union Sq',
        borough: '',
        trainno: 'L/N/Q/R/W',
        equipmentno: 'ES257X',
        equipmenttype: 'ES',
        serving: 'mezzanine to street',
        ADA: 'N',
        isactive: 'Y',
        nonNYCT: 'Y',
        shortdescription: 'Mezzanine to street',
        linesservedbyelevator: 'L/N/Q/R',
        elevatorsgtfsstopid: 'L03/R20',
        elevatormrn: '117',
        stationcomplexid: '602',
        nextadanorth: '',
        nextadasouth: '',
        redundant: 0,
        busconnections: '',
        alternativeroute: '',
      },
      {
        station: 'Clark St',
        borough: '',
        trainno: '2/3',
        equipmentno: 'EL330',
        equipmenttype: 'EL',
        serving: 'street to mezzanine',
        ADA: 'N',
        isactive: 'Y',
        nonNYCT: 'N',
        shortdescription: 'Non-ADA mezzanine lift',
        linesservedbyelevator: '2/3',
        elevatorsgtfsstopid: '231',
        elevatormrn: '334',
        stationcomplexid: '334',
        nextadanorth: '',
        nextadasouth: '',
        redundant: 0,
        busconnections: '',
        alternativeroute: '',
      },
    ];

    const rawOutages: MtaRawOutage[] = [
      {
        station: '14 St-Union Sq',
        borough: '',
        trainno: 'L/N/Q/R/W',
        equipment: 'ES257X',
        equipmenttype: 'ES',
        serving: 'mezzanine to street',
        ADA: 'N',
        outagedate: '12/01/2026 08:00:00 AM',
        estimatedreturntoservice: '12/01/2026 06:00:00 PM',
        reason: 'Repair',
        isupcomingoutage: 'N',
        ismaintenanceoutage: 'N',
      },
      {
        station: 'Clark St',
        borough: '',
        trainno: '2/3',
        equipment: 'EL330',
        equipmenttype: 'EL',
        serving: 'street to mezzanine',
        ADA: 'N',
        outagedate: '12/01/2026 08:00:00 AM',
        estimatedreturntoservice: '',
        reason: 'Repair',
        isupcomingoutage: 'N',
        ismaintenanceoutage: 'N',
      },
      {
        station: '14 St-Union Sq',
        borough: '',
        trainno: 'L',
        equipment: 'EL218',
        equipmenttype: 'EL',
        serving: 'mezzanine to L platform',
        ADA: 'Y',
        outagedate: '01/26/2027 10:00:00 PM',
        estimatedreturntoservice: '01/27/2027 06:00:00 AM',
        reason: 'Maintenance',
        isupcomingoutage: 'Y',
        ismaintenanceoutage: 'N',
      },
    ];

    const equipments = normalizeEquipments(rawEquip);
    const outages = normalizeOutages(rawOutages, equipments);
    // Upcoming outage EL218 is filtered out; ES257X and EL330 remain in normalized outages
    expect(outages.map((o) => o.equipmentId)).toEqual(['ES257X', 'EL330']);

    const stations: Station[] = [
      { id: 'L03', complexId: '602', name: '14 St-Union Sq', lat: 40.7347, lng: -73.9907, routes: ['L'] },
      { id: 'R20', complexId: '602', name: '14 St-Union Sq', lat: 40.7357, lng: -73.9905, routes: ['N', 'Q', 'R', 'W'] },
      { id: '231', complexId: '334', name: 'Clark St', lat: 40.6974, lng: -73.993, routes: ['2', '3'] },
    ];

    const matched = matchEquipmentToStations(equipments, stations);
    // EL218 only serves L, so it narrows to L03 and does not falsely disable R20
    expect(matched.byStationId['L03']?.map((e) => e.id)).toContain('EL218');
    expect(matched.byStationId['R20']?.map((e) => e.id)).not.toContain('EL218');

    const nowMs = 1_700_000_000_000;
    const freshHealth: FeedHealth = {
      lastSuccess: nowMs - 10_000,
      lastAttempt: nowMs - 10_000,
      stale: false,
      error: null,
      mode: 'live',
    };

    const statusComp = computeStationStatuses({
      stations,
      equipmentByStation: matched.byStationId,
      outages,
      feedHealth: freshHealth,
      nowMs,
    });
    // Escalators (ES257X) and non-ADA elevators (EL330) do NOT disable routing!
    expect(statusComp.statuses['L03']).toBe('in-service');
    expect(statusComp.statuses['R20']).toBe('in-service');
    expect(statusComp.statuses['231']).toBe('in-service');

    // Stale feed (> 3 min old) yields unverified
    const staleComp = computeStationStatuses({
      stations,
      equipmentByStation: matched.byStationId,
      outages: [],
      feedHealth: { ...freshHealth, lastSuccess: nowMs - FEED_STALE_MS - 1_000 },
      nowMs,
    });
    expect(staleComp.statuses['L03']).toBe('unverified');
    expect(staleComp.statuses['R20']).toBe('unverified');
  });

  it('matches recorded MTA fixture data cleanly against the bundled NYC graph', () => {
    const tick0 = loadFixtureFeeds(0);
    const tick1 = loadFixtureFeeds(1);
    expect(tick0.mode).toBe('fixture');
    expect(tick1.replayedFixtureEquipmentId).toBe('EL307');
    expect(tick1.outages.some((o) => o.equipmentId === 'EL307' && o.source === 'fixture')).toBe(
      true,
    );

    const matched = matchEquipmentToStations(
      tick0.equipments,
      BUNDLED_GRAPH.stations,
      BUNDLED_GRAPH.routes,
      KNOWN_EXTERNAL_STOP_IDS,
    );
    expect(matched.unmatched).toHaveLength(0);
    expect(matched.externalCount).toBeGreaterThan(200);
  });

  it('marks unmatched ADA equipment stations as unverified and never as an outage', () => {
    const stations: Station[] = [
      { id: 'L03', complexId: '602', name: '14 St-Union Sq', lat: 40.7347, lng: -73.9907, routes: ['L'] },
    ];
    const unmatchedEq: Equipment[] = [
      {
        id: 'EL999',
        stationName: '14 St-Union Sq',
        type: 'EL',
        ada: true,
        shortDescription: 'Mystery lift',
        serves: ['Z'], // wrong line and missing IDs -> cannot match cleanly
        isActive: true,
        isThirdParty: false,
      },
    ];
    const matched = matchEquipmentToStations(unmatchedEq, stations);
    expect(matched.unmatched).toHaveLength(1);
    expect(matched.unmatchedStationIds.has('L03')).toBe(true);

    const nowMs = 1_700_000_000_000;
    const result = computeStationStatuses({
      stations,
      equipmentByStation: matched.byStationId,
      outages: [{ equipmentId: 'EL999', source: 'mta' }],
      feedHealth: {
        lastSuccess: nowMs,
        lastAttempt: nowMs,
        stale: false,
        error: null,
        mode: 'live',
      },
      unmatchedStationIds: matched.unmatchedStationIds,
      nowMs,
    });
    expect(result.statuses['L03']).toBe('unverified');
  });

  it('handles feed failures gracefully in FeedPoller without crashing and backs off exponentially', async () => {
    expect(nextBackoffDelayMs(1)).toBe(15_000);
    expect(nextBackoffDelayMs(2)).toBe(30_000);
    expect(nextBackoffDelayMs(3)).toBe(60_000);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network down')));
    const onError = vi.fn();
    const onSuccess = vi.fn();
    const poller = new FeedPoller({ onSuccess, onError });
    await poller.pollNow();
    poller.stop();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });
});
