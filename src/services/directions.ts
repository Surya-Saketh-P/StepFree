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

export async function fetchWalkingDirections(
  from: GeoPoint,
  to: GeoPoint,
): Promise<WalkingLegResult> {
  const apiKey = getGoogleMapsKey();
  if (!apiKey) {
    return fallbackWalkingLeg(from, to);
  }

  try {
    const url =
      `https://maps.googleapis.com/maps/api/directions/json` +
      `?origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&mode=walking&key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url);
    if (!resp.ok) return fallbackWalkingLeg(from, to);
    const data = (await resp.json()) as DirectionsApiResponse;
    const route = data.routes?.[0];
    const durationSec = route?.legs?.[0]?.duration?.value;
    const encoded = route?.overview_polyline?.points;
    if (data.status !== 'OK' || typeof durationSec !== 'number' || !encoded) {
      return fallbackWalkingLeg(from, to);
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
    return fallbackWalkingLeg(from, to);
  }
}
