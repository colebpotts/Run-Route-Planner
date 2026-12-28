"use client";

import { useId, useRef, useState } from "react";
import type { Place } from "@/lib/mapbox";
import type { LngLat } from "@/lib/routing/types";

export type Start = LngLat & {
  label: string;
  source: "example" | "location" | "address" | "shared";
};

type Props = {
  start: Start;
  locating: boolean;
  onChoose: (start: Start) => void;
  onLocate: () => void;
};

const MIN_LETTERS = 3;
const TYPING_PAUSE_MS = 250;

export default function StartSearch({ start, locating, onChoose, onLocate }: Props) {
  const id = useId();
  const [text, setText] = useState<string | null>(null); // null = not editing
  const [places, setPlaces] = useState<Place[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const timer = useRef<number | null>(null);
  const request = useRef<AbortController | null>(null);

  function cancelSearch() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    request.current?.abort();
  }

  function close() {
    cancelSearch();
    setText(null);
    setPlaces([]);
    setMessage(null);
  }

  async function search(query: string) {
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: query, lat: start.lat, lng: start.lng }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { places: Place[] };
      if (controller.signal.aborted) return;
      setPlaces(data.places);
      setActive(0);
      setMessage(data.places.length === 0 ? "No matches. Try adding the city." : null);
    } catch {
      if (controller.signal.aborted) return;
      setPlaces([]);
      setMessage("Address search isn't answering. Try again.");
    }
  }

  function handleType(value: string) {
    cancelSearch();
    setText(value);
    setMessage(null);
    const query = value.trim();
    if (query.length < MIN_LETTERS) {
      setPlaces([]);
      return;
    }
    timer.current = window.setTimeout(() => search(query), TYPING_PAUSE_MS);
  }

  function choose(place: Place) {
    const { lat, lng, name } = place;
    onChoose({ lat, lng, label: name, source: "address" });
    close();
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      close();
      e.currentTarget.blur();
    }
    if (places.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((active + 1) % places.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((active - 1 + places.length) % places.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(places[active]);
      e.currentTarget.blur();
    }
  }

  const open = places.length > 0;

  return (
    // ph-no-capture keeps typed addresses out of PostHog.
    <div className="ph-no-capture relative">
      <label
        htmlFor={id}
        className="text-xs font-medium uppercase tracking-[0.14em] text-slate-500"
      >
        Start from
      </label>
      <div className="mt-1 flex rounded-xl border border-slate-200 bg-white shadow-sm transition focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-200">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${id}-${active}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          value={text ?? start.label}
          placeholder="Address, neighbourhood or city"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => handleType(e.target.value)}
          onKeyDown={handleKey}
          onBlur={close}
          className="min-w-0 flex-1 truncate rounded-l-xl bg-transparent px-3 py-2 text-base text-slate-900 outline-none"
        />
        <button
          type="button"
          onClick={onLocate}
          disabled={locating}
          className="shrink-0 rounded-r-xl border-l border-slate-200 px-3 text-sm font-medium text-sky-800 transition hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-50"
        >
          {locating ? "Locating…" : "Use my location"}
        </button>
      </div>

      {(open || message) && text !== null && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          {message && <p className="px-3 py-2.5 text-sm text-slate-600">{message}</p>}
          <ul id={`${id}-list`} role="listbox" aria-label="Matching places">
            {places.map((place, i) => (
              <li
                key={place.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                // Runs before the input loses focus, which would close the list.
                onPointerDown={(e) => {
                  e.preventDefault();
                  choose(place);
                }}
                onPointerEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2.5 ${i === active ? "bg-sky-50" : ""}`}
              >
                <span className="block truncate text-sm font-medium text-slate-900">
                  {place.name}
                </span>
                <span className="block truncate text-xs text-slate-600">{place.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
