import { describe, expect, it } from 'vitest';
import { decodePolyline, fetchWalkingDirections } from '@/services/directions';
import { autocompletePlaces, searchLocalStations } from '@/services/places';
import { formatRouteCardSentence } from '@/ui/format';
import type { Journey } from '@/types';

describe('Places, Directions, and UI helpers', () => {
  it('searches local NYC accessible stations cleanly even without a Google API key', async () => {
    const local = searchLocalStations('Union Sq', 5);
    expect(local.length).toBeGreaterThanOrEqual(2);
    expect(local[0]?.title).toContain('14 St-Union Sq');
    expect(local[0]?.point?.stationId).toBeDefined();

    const ac = await autocompletePlaces('Times Sq');
    expect(ac.some((item) => item.title.includes('Times Sq-42 St'))).toBe(true);
  });

  it('computes straight-line x 1.3 at 4 km/h estimated walking legs when Directions key is absent', async () => {
    const prevKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    const walk = await fetchWalkingDirections(
      { lat: 40.75529, lng: -73.987495 },
      { lat: 40.7484, lng: -73.9857 },
    );
    if (prevKey !== undefined) process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = prevKey;

    expect(walk.estimated).toBe(true);
    expect(walk.minutes).toBeGreaterThanOrEqual(1);
    expect(walk.coordinates).toHaveLength(2);
  });

  it('decodes Google encoded polylines accurately', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts).toHaveLength(3);
    expect(pts[0]?.latitude).toBeCloseTo(38.5, 4);
    expect(pts[0]?.longitude).toBeCloseTo(-120.2, 4);
  });

  it('formats route cards as a single accessible sentence', () => {
    const journey: Journey = {
      id: 'j1',
      legs: [],
      totalMinutes: 34,
      transfers: 1,
      tags: ['Fastest'],
      notes: [],
      unverified: false,
    };
    expect(formatRouteCardSentence(journey)).toBe(
      '34 minutes, 1 transfer, all elevators in service',
    );
  });
});
