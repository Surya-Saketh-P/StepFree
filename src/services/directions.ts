import { WALK_SPEED_METERS_PER_MINUTE } from '@/routing/constants';
import { estimateWalkMinutes, haversineMeters, type GeoPoint } from '@/routing/graph';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface WalkingLegResult {
  minutes: number;
  estimated: boolean;
  coordinates: LatLng[];
}

function getGoogleMapsKey(): string | undefined {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}

/** Standard Google Encoded Polyline decoder. */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    result = 0;
    shift = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}

function fallbackWalkingLeg(from: GeoPoint, to: GeoPoint): WalkingLegResult {
  const meters = haversineMeters(from, to);
  return {
    minutes: estimateWalkMinutes(meters),
    estimated: true,
    coordinates: [
      { latitude: from.lat, longitude: from.lng },
      { latitude: to.lat, longitude: to.lng },
    ],
  };
}

interface DirectionsApiResponse {
  status?: string;
  routes?: {
    overview_polyline?: { points?: string };
    legs?: { duration?: { value?: number } }[];
  }[];
}

interface OsrmRouteResponse {
  code?: string;
  routes?: {
    distance?: number;
    geometry?: {
      coordinates?: [number, number][];
    };
  }[];
}

export function parseOsrmWalkingResponse(
  data: OsrmRouteResponse,
  from: GeoPoint,
  to: GeoPoint,
): WalkingLegResult | null {
  const route = data.routes?.[0];
  const rawCoords = route?.geometry?.coordinates;
  if (data.code !== 'Ok' || !rawCoords || rawCoords.length < 2) {
    return null;
  }
  const coordinates = rawCoords.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
  const distMeters =
    typeof route.distance === 'number' && route.distance > 0
      ? route.distance
      : haversineMeters(from, to) * 1.3;
  const minutes = Math.max(1, Math.round(distMeters / WALK_SPEED_METERS_PER_MINUTE));
  return {
    minutes,
    estimated: false,
    coordinates,
  };
}

async function fetchOsrmWalkingDirections(
  from: GeoPoint,
  to: GeoPoint,
): Promise<WalkingLegResult> {
  try {
    const url =
      `https://router.project-osrm.org/route/v1/foot/` +
      `${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const resp = await fetch(url);
    if (!resp.ok) return fallbackWalkingLeg(from, to);
    const data = (await resp.json()) as OsrmRouteResponse;
    return parseOsrmWalkingResponse(data, from, to) ?? fallbackWalkingLeg(from, to);
  } catch {
    return fallbackWalkingLeg(from, to);
  }
}

export async function fetchWalkingDirections(
  from: GeoPoint,
  to: GeoPoint,
): Promise<WalkingLegResult> {
  const apiKey = getGoogleMapsKey();
  if (!apiKey) {
    return fetchOsrmWalkingDirections(from, to);
  }

  try {
    const url =
      `https://maps.googleapis.com/maps/api/directions/json` +
      `?origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&mode=walking&key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url);
    if (!resp.ok) return fetchOsrmWalkingDirections(from, to);
    const data = (await resp.json()) as DirectionsApiResponse;
    const route = data.routes?.[0];
    const durationSec = route?.legs?.[0]?.duration?.value;
    const encoded = route?.overview_polyline?.points;
    if (data.status !== 'OK' || typeof durationSec !== 'number' || !encoded) {
      return fetchOsrmWalkingDirections(from, to);
    }

    const decoded = decodePolyline(encoded);
    return {
      minutes: Math.max(1, Math.round(durationSec / 60)),
      estimated: false,
      coordinates:
        decoded.length >= 2
          ? decoded
          : [
              { latitude: from.lat, longitude: from.lng },
              { latitude: to.lat, longitude: to.lng },
            ],
    };
  } catch {
    return fetchOsrmWalkingDirections(from, to);
  }
}
