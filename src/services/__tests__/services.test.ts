import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodePolyline,
  fetchWalkingDirections,
  parseOsrmWalkingResponse,
} from '@/services/directions';
import { autocompletePlaces, parsePhotonFeatures, searchLocalStations } from '@/services/places';
import { formatRouteCardSentence } from '@/ui/format';
import type { Journey } from '@/types';

describe('Places, Directions, and UI helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('searches local NYC accessible stations cleanly even when offline/keyless', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const local = searchLocalStations('Union Sq', 5);
    expect(local.length).toBeGreaterThanOrEqual(2);
    expect(local[0]?.title).toContain('14 St-Union Sq');
    expect(local[0]?.point?.stationId).toBeDefined();

    const ac = await autocompletePlaces('Times Sq');
    expect(ac.some((item) => item.title.includes('Times Sq-42 St'))).toBe(true);
  });

  it('parses Photon NYC address results cleanly', () => {
    const parsed = parsePhotonFeatures({
      features: [
        {
          geometry: { coordinates: [-73.9856, 40.7484] },
          properties: {
            osm_id: 34633854,
            name: 'Empire State Building',
            housenumber: '350',
            street: '5th Avenue',
            district: 'Manhattan',
            city: 'New York',
          },
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe('Empire State Building');
    expect(parsed[0]?.point?.lat).toBeCloseTo(40.7484, 4);
    expect(parsed[0]?.point?.lng).toBeCloseTo(-73.9856, 4);
  });

  it('parses OSRM walking geometry using accessible 4 km/h pace and falls back to estimated offline', async () => {
    const osrm = parseOsrmWalkingResponse(
      {
        code: 'Ok',
        routes: [
          {
            distance: 800,
            geometry: {
              coordinates: [
                [-73.9875, 40.7553],
                [-73.986, 40.752],
                [-73.9857, 40.7484],
              ],
            },
          },
        ],
      },
      { lat: 40.7553, lng: -73.9875 },
      { lat: 40.7484, lng: -73.9857 },
    );
    expect(osrm).not.toBeNull();
    expect(osrm?.estimated).toBe(false);
    expect(osrm?.minutes).toBe(12); // 800m / (4000/60) = 12 min
    expect(osrm?.coordinates).toHaveLength(3);

    const prevKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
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
