"use client";

import posthog from "posthog-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { roughLocation } from "@/lib/analytics";
import { routeToGpx, validateGpxTrackMatchesRoute } from "@/lib/export/gpx";
import { MAX_KM, MIN_KM } from "@/lib/limits";
import type { RouteApiResponse, RouteOption } from "@/lib/routing/types";
import { buildShareUrl, formatPoints, parseShareHash, type SharedRoute } from "@/lib/share";
import DirectionsModal from "./DirectionsModal";
import RouteCards from "./RouteCards";
import RouteMap from "./RouteMap";
import { DistanceField, PaceField } from "./RunSettings";
import StartSearch, { type Start, type StartSearchHandle } from "./StartSearch";
import { usePace } from "./usePace";

const EXAMPLE_START: Start = {
  lat: 49.2827,
  lng: -123.1207,
  label: "Downtown Vancouver",
  source: "example",
};

const PRIMARY =
  "rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY =
  "rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50";

/** What the routes on screen were made from. */
type Search = { start: Start; km: number; variant: number };

function getPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 8000,
    });
  });
}

async function fetchRoutes(params: Record<string, string | number>) {
  const query = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  );
  const res = await fetch(`/api/route?${query}`);
  const data = (await res.json().catch(() => ({}))) as Partial<RouteApiResponse> & {
    error?: string;
  };
  if (!res.ok || !data.routes?.length) {
    throw new Error(data.error || "Couldn't plan a route. Try again.");
  }
  return data as RouteApiResponse;
}

function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RunPlanner() {
  const [start, setStart] = useState<Start>(EXAMPLE_START);
  const [locating, setLocating] = useState(false);
  const [kmText, setKmText] = useState("5");
  const [pace, setPace] = usePace();
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState<Search | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [showDirections, setShowDirections] = useState(false);
  const [showPhoneForm, setShowPhoneForm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<number | null>(null);
  const searchRef = useRef<StartSearchHandle | null>(null);
  const latestRequest = useRef(0); // ignores answers to older requests

  const km = Number.parseFloat(kmText);
  const kmIsValid = Number.isFinite(km) && km >= MIN_KM && km <= MAX_KM;
  const selected = routes.find((r) => r.id === selectedId) ?? null;
  const isSameSearch =
    search !== null && routes.length > 0 && search.start === start && search.km === km;

  const getPadding = useCallback(() => {
    const gap = 40;
    const panel = topRef.current?.getBoundingClientRect();
    const isWide = window.matchMedia("(min-width: 768px)").matches;
    if (isWide) {
      return { top: gap, bottom: gap, left: (panel?.right ?? 0) + gap, right: gap };
    }
    const sheet = bottomRef.current?.offsetHeight ?? 0;
    return { top: (panel?.bottom ?? 0) + gap, bottom: sheet + gap, left: gap, right: gap };
  }, []);

  const showMapFailed = useCallback(() => setMapFailed(true), []);

  function clearRoutes() {
    latestRequest.current += 1;
    setRoutes([]);
    setSelectedId(null);
    setSearch(null);
    setLoading(false);
    setError(null);
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }

  function chooseStart(next: Start) {
    setStart(next);
    clearRoutes();
    posthog.capture("start_chosen", { source: next.source });
  }

  const showResult = useCallback((data: RouteApiResponse, made: Search) => {
    setRoutes(data.routes);
    setSelectedId(data.routes[0].id);
    setSearch(made);
    setShowPhoneForm(false);
  }, []);

  async function locate() {
    setLocating(true);
    try {
      const { coords } = await getPosition();
      chooseStart({
        lat: coords.latitude,
        lng: coords.longitude,
        label: "Your location",
        source: "location",
      });
    } catch {
      setError("We can't see your location. Type an address instead.");
    } finally {
      setLocating(false);
    }
  }

  async function generate() {
    if (!kmIsValid) {
      setError(`Enter a distance between ${MIN_KM} and ${MAX_KM} km.`);
      posthog.capture("route_generate_invalid_distance", { km_input: kmText });
      return;
    }

    // If an address was typed but not picked, use its best match. Planning
    // from the old start point would be a nasty surprise.
    setLoading(true);
    setError(null);
    const typed = await searchRef.current?.resolve();
    if (typed === null) {
      setLoading(false);
      setError("We couldn't find that address. Check the spelling, or add the city.");
      return;
    }
    if (typed) chooseStart(typed);

    const from = typed ?? start;
    const made: Search = {
      start: from,
      km,
      variant: isSameSearch && !typed ? search.variant + 1 : 0,
    };
    const request = ++latestRequest.current;
    const event = { target_km: km, variant: made.variant };
    setLoading(true);
    setError(null);
    posthog.capture("route_generate_requested", {
      ...event,
      ...roughLocation(from),
      start_source: from.source,
    });

    try {
      const data = await fetchRoutes({
        lat: from.lat,
        lng: from.lng,
        km,
        variant: made.variant,
      });
      if (request !== latestRequest.current) return;
      showResult(data, made);
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      posthog.capture("route_generated", {
        ...event,
        options: data.routes.length,
        route_km: Number((data.routes[0].distance_m / 1000).toFixed(2)),
        rating: data.routes[0].quality.rating,
        took_ms: data.meta.took_ms,
        lookups: data.meta.lookups,
      });
    } catch (err) {
      if (request !== latestRequest.current) return;
      const message = err instanceof Error ? err.message : "Couldn't plan a route.";
      setError(message);
      posthog.capture("route_generate_failed", { ...event, error: message });
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }

  // If the link holds a shared route, open it.
  useEffect(() => {
    async function openShared(shared: SharedRoute) {
      const sharedStart: Start = {
        ...shared.start,
        label: "Shared start point",
        source: "shared",
      };
      const request = ++latestRequest.current;
      setStart(sharedStart);
      setKmText(String(shared.km));
      setLoading(true);
      setError(null);
      try {
        const data = await fetchRoutes({
          lat: shared.start.lat,
          lng: shared.start.lng,
          km: shared.km,
          via: formatPoints(shared.waypoints),
        });
        if (request !== latestRequest.current) return;
        showResult(data, { start: sharedStart, km: shared.km, variant: -1 });
        posthog.capture("shared_route_opened", { target_km: shared.km });
      } catch (err) {
        if (request !== latestRequest.current) return;
        setError(err instanceof Error ? err.message : "Couldn't open this shared route.");
      } finally {
        if (request === latestRequest.current) setLoading(false);
      }
    }

    const openHash = () => {
      const shared = parseShareHash(window.location.hash);
      if (shared) void openShared(shared);
    };

    openHash();
    window.addEventListener("hashchange", openHash);
    return () => window.removeEventListener("hashchange", openHash);
  }, [showResult]);

  // Keeps the map's logo and credits above the phone panel.
  useEffect(() => {
    const panel = bottomRef.current;
    if (!panel) return;
    const observer = new ResizeObserver(() => {
      rootRef.current?.style.setProperty("--bottom-panel", `${panel.offsetHeight}px`);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    []
  );

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }

  function selectRoute(id: string, from: "card" | "map") {
    setSelectedId(id);
    posthog.capture("route_selected", {
      position: routes.findIndex((r) => r.id === id) + 1,
      from,
    });
    // The card may be scrolled out of sight, so bring it into view.
    if (from === "map") {
      for (const card of document.querySelectorAll(`[data-route="${id}"]`)) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
      }
    }
  }

  function exportGpx() {
    if (!selected) return;
    try {
      const gpx = routeToGpx(selected.geojson, {
        name: `RunRoutr ${selected.name}`,
        description: `${(selected.distance_m / 1000).toFixed(2)} km`,
      });
      const check = validateGpxTrackMatchesRoute(gpx, selected.geojson);
      if (!check.ok) throw new Error(check.reason || "GPX check failed.");

      const day = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
      downloadFile(`run-routr-${day}.gpx`, gpx, "application/gpx+xml;charset=utf-8");
      posthog.capture("gpx_exported", {
        route_km: Number((selected.distance_m / 1000).toFixed(2)),
        rating: selected.quality.rating,
      });
      showToast("GPX downloaded. Import it in Garmin Connect to send it to your watch.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't export this route.";
      posthog.capture("gpx_export_failed", { error: message });
      setError(message);
    }
  }

  async function share() {
    if (!selected || !search) return;
    const url = buildShareUrl(window.location.origin, {
      start: search.start,
      waypoints: selected.waypoints,
      km: search.km,
    });
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    try {
      if (onPhone && navigator.share) {
        await navigator.share({ title: `${selected.name} on RunRoutr`, url });
      } else {
        await navigator.clipboard.writeText(url);
        showToast("Link copied. It shows where this run starts.");
      }
      posthog.capture("route_shared", { target_km: search.km });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return; // cancelled
      setError("Couldn't share this route from this browser.");
    }
  }

  const generateLabel = loading
    ? "Finding routes…"
    : isSameSearch
      ? "New routes"
      : "Generate routes";

  const settings = (
    <>
      <DistanceField
        value={kmText}
        valid={kmIsValid}
        onChange={setKmText}
        onEnter={() => {
          if (!loading) void generate();
        }}
      />
      <div className="grid grid-cols-[140px_1fr] items-end gap-2">
        <PaceField pace={pace} onChange={setPace} />
        <button
          type="button"
          onClick={generate}
          disabled={loading}
          className={`${PRIMARY} h-[42px] px-2`}
        >
          {generateLabel}
        </button>
      </div>
    </>
  );

  const cards = (
    <RouteCards
      routes={routes}
      selectedId={selectedId}
      pace={pace}
      onSelect={(id) => selectRoute(id, "card")}
    />
  );

  return (
    <div ref={rootRef} className="relative h-dvh w-full overflow-hidden text-slate-900">
      {mapFailed ? (
        <div className="flex h-full items-center justify-center px-6 text-center md:pl-[430px]">
          <p className="max-w-sm text-sm text-slate-600">
            This browser can&apos;t show the map. You can still plan a route, read the
            directions and download it for your watch.
          </p>
        </div>
      ) : (
        <RouteMap
          start={start}
          routes={routes}
          selectedId={selectedId}
          getPadding={getPadding}
          onSelect={(id) => selectRoute(id, "map")}
          onUnavailable={showMapFailed}
        />
      )}

      {/* A side panel on wide screens, a card across the top on phones. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 p-3 md:bottom-0 md:right-auto md:w-[400px] md:p-4">
        <div
          ref={topRef}
          className="glass-panel pointer-events-auto flex max-h-full flex-col rounded-3xl p-4 md:p-5"
        >
          <h1 className="text-2xl font-semibold md:text-3xl">RunRoutr</h1>
          <p className={`text-sm text-slate-600 ${selected ? "hidden md:block" : ""}`}>
            Running loops from any front door.
          </p>

          <div className="mt-3 flex flex-col gap-3 md:mt-4">
            <StartSearch
              ref={searchRef}
              start={start}
              locating={locating}
              onChoose={chooseStart}
              onLocate={locate}
            />
            <div className="hidden flex-col gap-3 md:flex">{settings}</div>
          </div>

          <div aria-live="polite">
            {error ? (
              <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {error}
              </p>
            ) : (
              start.source === "example" &&
              !selected && (
                <p className="mt-2 text-sm text-slate-600">
                  Type any address, or try it from downtown Vancouver.
                </p>
              )
            )}
          </div>

          {selected && (
            <>
              <div className="mt-4 hidden min-h-0 overflow-y-auto md:block">{cards}</div>
              <div className="mt-3 hidden grid-cols-3 gap-2 md:grid">
                <button type="button" onClick={() => setShowDirections(true)} className={SECONDARY}>
                  Directions
                </button>
                <button type="button" onClick={exportGpx} className={SECONDARY}>
                  Export GPX
                </button>
                <button type="button" onClick={share} className={SECONDARY}>
                  Share
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div
        ref={bottomRef}
        className="fixed inset-x-0 bottom-0 z-20 p-3 md:hidden"
      >
        <div className="glass-panel space-y-3 rounded-3xl p-3">
          {selected && !showPhoneForm ? (
            <>
              {cards}
              <div className="grid grid-cols-4 gap-2">
                <button type="button" onClick={() => setShowPhoneForm(true)} className={`${SECONDARY} px-1`}>
                  Edit
                </button>
                <button type="button" onClick={() => setShowDirections(true)} className={`${SECONDARY} px-1`}>
                  Steps
                </button>
                <button type="button" onClick={exportGpx} className={`${SECONDARY} px-1`}>
                  GPX
                </button>
                <button type="button" onClick={share} className={`${SECONDARY} px-1`}>
                  Share
                </button>
              </div>
            </>
          ) : (
            settings
          )}
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-panel,0px)+1rem)] z-50 flex justify-center px-4"
        >
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900 shadow-lg">
            {toast}
          </p>
        </div>
      )}

      {selected && showDirections && (
        <DirectionsModal
          route={selected}
          pace={pace}
          onClose={() => setShowDirections(false)}
        />
      )}
    </div>
  );
}
