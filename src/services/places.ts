import { BUNDLED_GRAPH } from '@/routing/bundledGraph';
import { MIDTOWN_MANHATTAN_REGION } from '@/routing/constants';
import type { NamedPoint } from '@/state/store';
import type { Station } from '@/types';

export interface PlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
  kind: 'station' | 'place';
  point?: NamedPoint;
  placeId?: string;
}

function getGoogleMapsKey(): string | undefined {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}

export function hasGoogleMapsApiKey(): boolean {
  return Boolean(getGoogleMapsKey());
}

export function formatStationLabel(station: Station): string {
  const routeStr = station.routes.join(' ');
  return routeStr ? `${station.name} (${routeStr})` : station.name;
}

export function searchLocalStations(query: string, limit: number = 8): PlaceSuggestion[] {
  const q = query.trim().toLowerCase();
  const activeStations = BUNDLED_GRAPH.stations.filter((s) => s.routes.length > 0);

  if (!q) {
    return activeStations.slice(0, limit).map((st) => ({
      id: `station:${st.id}`,
      title: formatStationLabel(st),
      subtitle: 'Accessible subway station',
      kind: 'station',
      point: {
        label: formatStationLabel(st),
        lat: st.lat,
        lng: st.lng,
        stationId: st.id,
      },
    }));
  }

  const scored: { station: Station; score: number }[] = [];
  for (const st of activeStations) {
    const nameLower = st.name.toLowerCase();
    const routesLower = st.routes.join(' ').toLowerCase();
    let score = 0;
    if (nameLower === q) score = 100;
    else if (nameLower.startsWith(q)) score = 80;
    else if (nameLower.includes(q)) score = 60;
    else if (routesLower.split(' ').includes(q)) score = 40;
    else continue;

    scored.push({ station: st, score });
  }

  scored.sort((a, b) => b.score - a.score || a.station.name.localeCompare(b.station.name));
  return scored.slice(0, limit).map(({ station: st }) => ({
    id: `station:${st.id}`,
    title: formatStationLabel(st),
    subtitle: 'Accessible subway station',
    kind: 'station',
    point: {
      label: formatStationLabel(st),
      lat: st.lat,
      lng: st.lng,
      stationId: st.id,
    },
  }));
}

interface PlacesAutocompleteResponse {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      text?: { text?: string };
      structuredFormat?: {
        mainText?: { text?: string };
        secondaryText?: { text?: string };
      };
    };
  }[];
}

interface PlaceDetailsResponse {
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
}

interface PhotonFeatureCollection {
  features?: {
    geometry?: { coordinates?: [number, number] };
    properties?: {
      osm_id?: number;
      name?: string;
      housenumber?: string;
      street?: string;
      district?: string;
      locality?: string;
      city?: string;
      state?: string;
    };
  }[];
}

export function parsePhotonFeatures(data: PhotonFeatureCollection): PlaceSuggestion[] {
  const results: PlaceSuggestion[] = [];
  for (let i = 0; i < (data.features ?? []).length; i++) {
    const f = data.features![i]!;
    const coords = f.geometry?.coordinates;
    const p = f.properties;
    if (!coords || coords.length < 2) continue;
    const [lng, lat] = coords;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;

    const streetLine = [p?.housenumber, p?.street].filter(Boolean).join(' ').trim();
    const title = p?.name || streetLine || 'New York location';
    const areaParts = [streetLine !== title ? streetLine : '', p?.district || p?.locality, p?.city || p?.state].filter(
      Boolean,
    );
    const subtitle = areaParts.join(', ') || 'New York, NY';

    results.push({
      id: `photon:${p?.osm_id ?? i}:${lat.toFixed(5)}:${lng.toFixed(5)}`,
      title,
      subtitle,
      kind: 'place',
      point: {
        label: title,
        lat,
        lng,
      },
    });
  }
  return results;
}

async function autocompletePhotonNyc(query: string): Promise<PlaceSuggestion[]> {
  try {
    const url =
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}` +
      `&lat=${MIDTOWN_MANHATTAN_REGION.latitude}&lon=${MIDTOWN_MANHATTAN_REGION.longitude}` +
      `&bbox=-74.15,40.55,-73.75,40.90&limit=5&lang=en`;
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const data = (await resp.json()) as PhotonFeatureCollection;
    return parsePhotonFeatures(data);
  } catch {
    return [];
  }
}

export async function autocompletePlaces(query: string): Promise<PlaceSuggestion[]> {
  const local = searchLocalStations(query, 6);
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return local;
  }

  const apiKey = getGoogleMapsKey();
  if (!apiKey) {
    const photonResults = await autocompletePhotonNyc(trimmed);
    return [...local, ...photonResults];
  }

  try {
    const resp = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
      },
      body: JSON.stringify({
        input: trimmed,
        locationBias: {
          circle: {
            center: {
              latitude: MIDTOWN_MANHATTAN_REGION.latitude,
              longitude: MIDTOWN_MANHATTAN_REGION.longitude,
            },
            radius: 15000,
          },
        },
        includedRegionCodes: ['us'],
      }),
    });

    if (!resp.ok) {
      const photonResults = await autocompletePhotonNyc(trimmed);
      return [...local, ...photonResults];
    }
    const data = (await resp.json()) as PlacesAutocompleteResponse;
    const remote: PlaceSuggestion[] = [];
    for (const item of data.suggestions ?? []) {
      const pred = item.placePrediction;
      if (!pred?.placeId) continue;
      const mainText = pred.structuredFormat?.mainText?.text || pred.text?.text || 'NYC Location';
      const secondaryText = pred.structuredFormat?.secondaryText?.text || 'New York, NY';
      remote.push({
        id: `place:${pred.placeId}`,
        title: mainText,
        subtitle: secondaryText,
        kind: 'place',
        placeId: pred.placeId,
      });
    }
    return [...local, ...remote];
  } catch {
    const photonResults = await autocompletePhotonNyc(trimmed);
    return [...local, ...photonResults];
  }
}

export async function resolvePlaceSuggestion(
  suggestion: PlaceSuggestion,
): Promise<NamedPoint | null> {
  if (suggestion.point) return suggestion.point;
  const apiKey = getGoogleMapsKey();
  if (!apiKey || !suggestion.placeId) return null;

  try {
    const resp = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(suggestion.placeId)}`,
      {
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'displayName,formattedAddress,location',
        },
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as PlaceDetailsResponse;
    const lat = data.location?.latitude;
    const lng = data.location?.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    return {
      label: data.displayName?.text || suggestion.title,
      lat,
      lng,
    };
  } catch {
    return null;
  }
}
