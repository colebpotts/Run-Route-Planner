export type LngLat = { lng: number; lat: number };
export type Position = [number, number]; // [lng, lat]

// The parts of a Mapbox Directions response this app uses.
export type MapboxStep = {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: {
    instruction?: string;
    location?: Position;
    type?: string;
    modifier?: string;
  };
};

export type MapboxRoute = {
  distance: number;
  geometry: { coordinates: Position[] };
  legs?: { steps?: MapboxStep[] }[];
};

export type RouteStep = {
  instruction: string;
  distance_m: number;
  duration_s: number;
  location: Position | null;
  type: string | null;
  modifier: string | null;
  name: string | null;
};

export type RouteMetrics = {
  score: number; // lower is better
  routeKm: number;
  distanceDiffKm: number;
  repeatedRatio: number;
  hasMicroSpur: boolean;
  pathRatio: number;
  scenicRatio: number;
  majorRoadRatio: number;
  turnCount: number;
};

export type RouteRating = "great" | "good" | "rough";

export type RouteOption = {
  id: string;
  name: string;
  badge: string | null;
  geojson: GeoJSON.Feature<GeoJSON.LineString>;
  waypoints: LngLat[];
  distance_m: number;
  climb_m: number | null; // null when terrain data wasn't available
  steps: RouteStep[];
  quality: {
    rating: RouteRating;
    distance_diff_km: number;
    repeated_ratio: number;
    path_ratio: number;
    scenic_ratio: number;
    turn_count: number;
    notes: string[];
  };
};

export type RouteApiResponse = {
  routes: RouteOption[];
  meta: { lookups: number; took_ms: number };
};
