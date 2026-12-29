import { NextResponse } from "next/server";
import { clientKey, createRateLimiter, isValidPoint } from "@/lib/limits";
import { areaFromHeaders, searchPlaces } from "@/lib/places";

const allow = createRateLimiter(90, 60_000);

/**
 * POST /api/geocode {q, lat?, lng?}. A POST keeps addresses out of URL logs.
 * lat and lng are the current start point. Without one, results near the
 * visitor's city come first.
 */
export async function POST(req: Request) {
  const token = process.env.MAPBOX_SECRET_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "Search isn't set up." }, { status: 500 });
  }
  if (!allow(clientKey(req))) {
    return NextResponse.json({ error: "Too many searches." }, { status: 429 });
  }

  const body = (await req.json().catch(() => null)) as {
    q?: unknown;
    lat?: unknown;
    lng?: unknown;
  } | null;
  const query = typeof body?.q === "string" ? body.q.trim().slice(0, 200) : "";
  if (query.length < 3) return NextResponse.json({ places: [] });

  const { lat, lng } = body ?? {};
  const near =
    typeof lat === "number" && typeof lng === "number" && isValidPoint({ lat, lng })
      ? { lat, lng }
      : areaFromHeaders(req.headers);

  try {
    return NextResponse.json({ places: await searchPlaces(query, near, token) });
  } catch {
    return NextResponse.json({ error: "Search isn't answering." }, { status: 502 });
  }
}
