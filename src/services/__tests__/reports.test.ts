import { beforeEach, describe, expect, it } from 'vitest';
import { computeStationStatuses } from '@/feeds/status';
import { LocalReportsStore } from '@/services/reports/local';
import { filterActiveReports, isFirebaseConfigured } from '@/services/reports/store';
import { useStepFreeStore } from '@/state/store';
import type { Equipment, FeedHealth, Station } from '@/types';

describe('community reports store and rules', () => {
  beforeEach(() => {
    useStepFreeStore.getState().setCommunityReports([]);
  });

  it('defaults to local mode when Firebase env vars are absent', () => {
    expect(isFirebaseConfigured()).toBe(false);
    const store = new LocalReportsStore();
    expect(store.mode).toBe('local');
  });

  it('enforces 5 reports per hour rate limit and 6-hour expiration', async () => {
    const store = new LocalReportsStore();
    for (let i = 0; i < 5; i++) {
      await store.submit({
        stationId: 'L03',
        type: 'broken',
        deviceId: 'device-1',
        note: `Report ${i}`,
      });
    }

    await expect(
      store.submit({
        stationId: 'L03',
        type: 'broken',
        deviceId: 'device-1',
      }),
    ).rejects.toThrow(/5 reports per hour/i);

    const list = await store.list('L03');
    expect(list).toHaveLength(5);

    const sevenHoursLater = Date.now() + 7 * 60 * 60 * 1000;
    expect(filterActiveReports(list, 'L03', sevenHoursLater)).toHaveLength(0);
  });

  it('never disables routing on reports alone; 2+ distinct broken reports turn in-service to unverified', () => {
    const nowMs = 1_700_000_000_000;
    const stations: Station[] = [
      { id: 'L03', complexId: '602', name: '14 St-Union Sq', lat: 40.7347, lng: -73.9907, routes: ['L'] },
    ];
    const eqByStation: Record<string, Equipment[]> = {
      L03: [
        {
          id: 'EL218',
          stationId: 'L03',
          stationName: '14 St-Union Sq',
          type: 'EL',
          ada: true,
          shortDescription: 'Mezzanine to L platform',
          serves: ['L'],
          isActive: true,
          isThirdParty: false,
        },
      ],
    };
    const health: FeedHealth = {
      lastSuccess: nowMs,
      lastAttempt: nowMs,
      stale: false,
      error: null,
      mode: 'live',
    };

    // Single broken report keeps station in-service (reports never disable routing alone)
    const oneReport = computeStationStatuses({
      stations,
      equipmentByStation: eqByStation,
      outages: [],
      feedHealth: health,
      communityReports: [
        { id: '1', stationId: 'L03', type: 'broken', deviceId: 'dev-A', createdAt: nowMs - 10_000 },
      ],
      nowMs,
    });
    expect(oneReport.statuses['L03']).toBe('in-service');

    // Two distinct devices reporting broken within 60 min turns it unverified with exact note
    const twoReports = computeStationStatuses({
      stations,
      equipmentByStation: eqByStation,
      outages: [],
      feedHealth: health,
      communityReports: [
        { id: '1', stationId: 'L03', type: 'broken', deviceId: 'dev-A', createdAt: nowMs - 10_000 },
        { id: '2', stationId: 'L03', type: 'broken', deviceId: 'dev-B', createdAt: nowMs - 5_000 },
      ],
      nowMs,
    });
    expect(twoReports.statuses['L03']).toBe('unverified');
    expect(twoReports.communityNotesByStation['L03']).toContain(
      'Community reports a problem. MTA shows in service.',
    );

    // Working again on an MTA out station keeps station out and adds note
    const workingAgainOnOut = computeStationStatuses({
      stations,
      equipmentByStation: eqByStation,
      outages: [{ equipmentId: 'EL218', source: 'mta' }],
      feedHealth: health,
      communityReports: [
        {
          id: '3',
          stationId: 'L03',
          type: 'working_again',
          deviceId: 'dev-C',
          createdAt: nowMs - 2_000,
        },
      ],
      nowMs,
    });
    expect(workingAgainOnOut.statuses['L03']).toBe('out');
    expect(workingAgainOnOut.communityNotesByStation['L03']).toContain(
      'Community says working again (not confirmed by the MTA)',
    );
  });
});
