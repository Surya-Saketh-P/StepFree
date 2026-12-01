/**
 * Routing and walking constants.
 */
export const DEFAULT_MIN_TRANSFER_MINUTES = 3;
export const AVERAGE_TRANSFER_WAIT_MINUTES = 3;
export const INITIAL_BOARDING_WAIT_MINUTES = 4;

export const FEWEST_TRANSFERS_PENALTY_MINUTES = 8;
export const NO_ROUTE_ASSISTANCE_PENALTY_MINUTES = 30;

export const DEFAULT_MAX_WALK_METERS = 800;
export const WALK_RADIUS_OPTIONS_METERS = [400, 800, 1200] as const;
export const MAX_CANDIDATE_STATIONS = 4;

/** Fallback walking speed and detour factor when Google Directions API is unavailable. */
export const WALK_DETOUR_FACTOR = 1.3;
export const WALK_SPEED_METERS_PER_MINUTE = (4 * 1000) / 60; // 4 km/h

/** Default Midtown Manhattan map region. */
export const MIDTOWN_MANHATTAN_REGION = {
  latitude: 40.7549,
  longitude: -73.984,
  latitudeDelta: 0.035,
  longitudeDelta: 0.035,
};

/** Default core NYC subway bounding box for graph generation. */
export const DEFAULT_GRAPH_BBOX = {
  south: 40.675,
  north: 40.835,
  west: -74.03,
  east: -73.915,
};
