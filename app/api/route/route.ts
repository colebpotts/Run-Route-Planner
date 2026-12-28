import { NextResponse } from "next/server";
import {
  clientKey,
  createRateLimiter,
  isValidPoint,
  MAX_KM,
  MIN_KM,
  numberParam,
} from "@/lib/limits";
import { mapboxClimb, mapboxDirections } from "@/lib/mapbox";
import { BusyError, generateRoutes, rebuildRoute } from "@/lib/routing/generate";
import type { RouteApiResponse } from "@/lib/routing/types";
import { parsePoints } from "@/lib/share";

const allow = createRateLimiter(10, 60_000);

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

const BUSY = "Lots of people are planning runs right now. Try again in a minute.";
const NOT_FOUND = "No running loop found from here. Try another distance or start.";

/**
 * GET /api/route?lat=&lng=&km=[&variant=]   three loops to choose from
 * GET /api/route?lat=&lng=&km=&via=         one exact loop, for shared links
 */
export async function GET(req: Request) {
  const startedAt = performance.now();
  const { searchParams } = new URL(req.url);

  const lat = numberParam(searchParams, "lat");
  const lng = numberParam(searchParams, "lng");
  const targetKm = numberParam(searchParams, "km");
  const variant = numberParam(searchParams, "variant") ?? 0;

  if (lat === null || lng === null || !isValidPoint({ lat, lng })) {
    return fail(400, "Choose a start point first.");
  }
  if (targetKm === null || targetKm < MIN_KM || targetKm > MAX_KM) {
    return fail(400, `Enter a distance between ${MIN_KM} and ${MAX_KM} km.`);
  }
  if (!Number.isInteger(variant) || variant < 0 || variant > 1000) {
    return fail(400, "Invalid variant.");
  }

  const token = process.env.MAPBOX_SECRET_TOKEN;
  if (!token) return fail(500, "Route planning isn't set up on this server.");
  if (!allow(clientKey(req))) return fail(429, BUSY);

  const start = { lat, lng };
  const getDirections = mapboxDirections(token);
  const getClimb = mapboxClimb(token);

  try {
    let result: { options: RouteApiResponse["routes"]; lookups: number };

    if (searchParams.has("via")) {
      const waypoints = parsePoints(searchParams.get("via"));
      if (!waypoints || waypoints.length > 3) {
        return fail(400, "This shared link is incomplete.");
      }
      const route = await rebuildRoute({ start, waypoints, targetKm, getDirections, getClimb });
      result = { options: route ? [route] : [], lookups: 1 };
    } else {
      result = await generateRoutes({ start, targetKm, variant, getDirections, getClimb });
    }

    if (result.options.length === 0) return fail(404, NOT_FOUND);

    const body: RouteApiResponse = {
      routes: result.options,
      meta: {
        lookups: result.lookups,
        took_ms: Math.round(performance.now() - startedAt),
      },
    };
    // The same request gives the same loops, so let the browser reuse them.
    return NextResponse.json(body, {
      headers: { "Cache-Control": "private, max-age=600" },
    });
  } catch (err) {
    if (err instanceof BusyError) return fail(503, BUSY);
    console.error("Route generation failed:", err instanceof Error ? err.message : err);
    return fail(502, "The map service didn't answer. Try again.");
  }
}
