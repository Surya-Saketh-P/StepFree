import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFixtureFeeds } from '@/feeds/mta';
import { FeedPoller } from '@/feeds/poller';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { useStepFreeStore } from '@/state/store';

describe('feed failure and rapid polling resilience', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useStepFreeStore.getState().clearSimulatedOutages();
  });

  it('preserves cached stations as unverified when feed throws HTTP 500 or invalid JSON', async () => {
    const store = useStepFreeStore.getState();
    store.applyFeedSuccess(loadFixtureFeeds(0));
    expect(Object.values(useStepFreeStore.getState().stationStatuses)).toContain('in-service');

    // Simulate HTTP 500
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      }),
    );
    const poller = new FeedPoller({
      onSuccess: (r) => store.applyFeedSuccess(r),
      onError: (e) => store.applyFeedError(e.message),
    });
    await poller.pollNow();

    const after500 = useStepFreeStore.getState();
    expect(after500.feedHealth.stale).toBe(true);
    expect(after500.feedHealth.error).toContain('500');
    // Cached non-out stations become unverified rather than crashing
    expect(after500.stationStatuses['R14']).toBe('unverified');

    // Simulate malformed JSON parse error
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON');
        },
      }),
    );
    await poller.pollNow();
    poller.stop();

    const afterParseErr = useStepFreeStore.getState();
    expect(afterParseErr.feedHealth.stale).toBe(true);
    expect(afterParseErr.feedHealth.error).toContain('JSON');
  });

  it('survives 25 rapid Fixture Mode poll + plan + simulate + reroute cycles without error', () => {
    const store = useStepFreeStore.getState();
    const origin = BUNDLED_GRAPH_INDEX.stationById.get('R14')!;
    const dest = BUNDLED_GRAPH_INDEX.stationById.get('L02')!;

    for (let tick = 0; tick < 25; tick++) {
      store.applyFeedSuccess(loadFixtureFeeds(tick));
      store.setOrigin({ label: origin.name, lat: origin.lat, lng: origin.lng, stationId: origin.id });
      store.setDestination({ label: dest.name, lat: dest.lat, lng: dest.lng, stationId: dest.id });
      const plan = store.planCurrentTrip();
      expect(plan).not.toBeNull();
      const first = plan!.journeys[0];
      if (first) {
        store.startTrip(first);
        store.simulateStationOutage('R20');
        const reroute = store.rerouteActiveTrip();
        expect(reroute).not.toBeNull();
        store.clearSimulatedOutages();
        store.endTrip();
      }
    }
  });
});
