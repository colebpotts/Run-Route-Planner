"use client";

import mapboxgl from "mapbox-gl";
import { useEffect, useRef, useState } from "react";
import type { LngLat, Position, RouteOption } from "@/lib/routing/types";
import { generateArrowMarkers } from "./arrows";

mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

type Props = {
  start: LngLat;
  routes: RouteOption[];
  selectedId: string | null;
  /** Space covered by the panels, so routes are never drawn behind them. */
  getPadding: () => { top: number; bottom: number; left: number; right: number };
  onSelect: (id: string) => void;
  onUnavailable: () => void;
};

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

const ARROW_ICON =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M 6 10 L 12 6 L 18 10 Z" stroke="#0369a1" stroke-width="2.5"
        stroke-linecap="round" stroke-linejoin="round" fill="#0369a1"/>
    </svg>`
  );

function addRouteLayers(map: mapboxgl.Map) {
  map.addSource("routes", { type: "geojson", data: EMPTY });
  map.addSource("route-arrows", { type: "geojson", data: EMPTY });

  // Draw under the first label layer, so street names stay readable.
  const labels = map
    .getStyle()
    ?.layers?.find((l) => l.type === "symbol" && l.layout?.["text-field"])?.id;
  const width = (z10: number, z13: number, z16: number): mapboxgl.ExpressionSpecification => [
    "interpolate", ["linear"], ["zoom"], 10, z10, 13, z13, 16, z16,
  ];
  const line = (
    id: string,
    selected: boolean,
    color: string,
    size: mapboxgl.ExpressionSpecification
  ): mapboxgl.LineLayerSpecification => ({
    id,
    type: "line",
    source: "routes",
    filter: ["==", ["get", "selected"], selected],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": color, "line-width": size, "line-opacity": 0.9 },
  });

  map.addLayer(line("route-others", false, "#94a3b8", width(2, 4, 5)), labels);
  // An invisible, finger-sized line over each grey one, so it is easy to tap.
  const tapArea = line("route-tap-area", false, "#94a3b8", width(24, 24, 24));
  map.addLayer({ ...tapArea, paint: { ...tapArea.paint, "line-opacity": 0 } });
  map.addLayer(line("route-casing", true, "#ffffff", width(5, 8, 11)), labels);
  map.addLayer(line("route-line", true, "#0284c7", width(3, 5, 7)), labels);

  const icon = new Image();
  icon.onload = () => {
    if (!map.getStyle() || map.hasImage("arrow-icon")) return;
    map.addImage("arrow-icon", icon);
    map.addLayer({
      id: "route-arrows",
      type: "symbol",
      source: "route-arrows",
      layout: {
        "icon-image": "arrow-icon",
        "icon-rotate": ["get", "bearing"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  };
  icon.src = ARROW_ICON;
}

export default function RouteMap({
  start,
  routes,
  selectedId,
  getPadding,
  onSelect,
  onUnavailable,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markerRef = useRef<mapboxgl.Marker | null>(null);
  const [ready, setReady] = useState(false);

  // The first start point only sets the opening view. Later ones pan the map.
  const openingView = useRef(start);
  // The map is created once, so it reads the latest callbacks from here.
  const callbacks = useRef({ onSelect, onUnavailable });
  useEffect(() => {
    callbacks.current = { onSelect, onUnavailable };
  }, [onSelect, onUnavailable]);

  useEffect(() => {
    if (!containerRef.current) return;
    let map: mapboxgl.Map;

    // Old browsers and some work laptops can't draw 3D graphics (WebGL), which
    // Mapbox needs. Without this check the whole page crashed for them.
    try {
      map = new mapboxgl.Map({
        container: containerRef.current,
        style: "mapbox://styles/mapbox/outdoors-v12",
        center: [openingView.current.lng, openingView.current.lat],
        zoom: 13,
        customAttribution:
          '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain data</a>',
      });
    } catch {
      callbacks.current.onUnavailable();
      return;
    }

    let loaded = false;
    map.on("error", () => {
      // One missing tile is fine. No map at all is not.
      if (!loaded && !map.isStyleLoaded()) callbacks.current.onUnavailable();
    });
    map.on("load", () => {
      loaded = true;
      addRouteLayers(map);
      map.on("click", "route-tap-area", (e) => {
        const id = e.features?.[0]?.properties?.id;
        if (typeof id === "string") callbacks.current.onSelect(id);
      });
      map.on("mouseenter", "route-tap-area", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "route-tap-area", () => {
        map.getCanvas().style.cursor = "";
      });
      setReady(true);
    });
    map.addControl(new mapboxgl.NavigationControl(), "bottom-right");

    mapRef.current = map;
    markerRef.current = new mapboxgl.Marker({ color: "#0f172a" })
      .setLngLat([openingView.current.lng, openingView.current.lat])
      .addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    markerRef.current?.setLngLat([start.lng, start.lat]);
    mapRef.current?.easeTo({ center: [start.lng, start.lat], padding: getPadding() });
  }, [start, getPadding]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    const selected = routes.find((r) => r.id === selectedId);
    map.getSource<mapboxgl.GeoJSONSource>("routes")?.setData({
      type: "FeatureCollection",
      features: routes.map((r) => ({
        ...r.geojson,
        properties: { id: r.id, selected: r.id === selectedId },
      })),
    });
    map
      .getSource<mapboxgl.GeoJSONSource>("route-arrows")
      ?.setData(
        selected
          ? generateArrowMarkers(selected.geojson.geometry.coordinates as Position[])
          : EMPTY
      );
  }, [routes, selectedId, ready]);

  // Frame all the options once, so switching between them doesn't move the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || routes.length === 0) return;

    const bounds = new mapboxgl.LngLatBounds();
    for (const r of routes) {
      for (const c of r.geojson.geometry.coordinates) bounds.extend(c as Position);
    }
    map.fitBounds(bounds, { padding: getPadding(), maxZoom: 15, duration: 800 });
  }, [routes, ready, getPadding]);

  return <div ref={containerRef} className="h-full w-full" />;
}
