"use client";

import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Place, PlaceKind } from "@/lib/places";
import type { LngLat } from "@/lib/routing/types";

export type Start = LngLat & {
  label: string;
  source: "example" | "location" | "address" | "shared";
};

/** Lets the page use text that was typed but never picked from the list. */
export type StartSearchHandle = {
  /** undefined: nothing typed. null: typed, but no match. */
  resolve: () => Promise<Start | null | undefined>;
};

type Props = {
  ref?: Ref<StartSearchHandle>;
  start: Start;
  locating: boolean;
  onChoose: (start: Start) => void;
  onLocate: () => void;
};

type Results = { query: string; places: Place[] };

const MIN_LETTERS = 3;
const TYPING_PAUSE_MS = 200;

const KIND: Record<PlaceKind, string> = {
  address: "Address",
  street: "Street",
  area: "Area",
  place: "Place",
};

/** "Main Street, Vancouver" says more than "Main Street". */
function toStart({ lat, lng, name, city }: Place): Start {
  const label = city && city !== name ? `${name}, ${city}` : name;
  return { lat, lng, label, source: "address" };
}

export default function StartSearch({ ref, start, locating, onChoose, onLocate }: Props) {
  const id = useId();
  const [text, setText] = useState<string | null>(null); // null = showing the start point
  const [results, setResults] = useState<Results | null>(null);
  const [status, setStatus] = useState<"idle" | "searching" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const timer = useRef<number | null>(null);
  const request = useRef<AbortController | null>(null);

  const places = results?.places ?? [];

  function cancelSearch() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    request.current?.abort();
  }

  function reset() {
    cancelSearch();
    setText(null);
    setResults(null);
    setStatus("idle");
    setOpen(false);
  }

  async function search(query: string): Promise<Place[] | null> {
    cancelSearch();
    const controller = new AbortController();
    request.current = controller;
    setStatus("searching");
    try {
      // The example start says nothing about where the runner is, so leave it
      // out. The server then looks near the visitor's own city.
      const near = start.source === "example" ? {} : { lat: start.lat, lng: start.lng };
      const res = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: query, ...near }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { places: Place[] };
      if (controller.signal.aborted) return null;
      setResults({ query, places: data.places });
      setActive(0);
      setStatus("idle");
      return data.places;
    } catch {
      if (!controller.signal.aborted) {
        setResults(null);
        setStatus("failed");
      }
      return null;
    }
  }

  useImperativeHandle(ref, () => ({
    async resolve() {
      const query = text?.trim();
      if (!query) return undefined;
      const isCurrent = results?.query === query;
      const found = isCurrent ? results.places : await search(query);
      const best = isCurrent ? found?.[active] : found?.[0];
      if (!best) return null;
      reset();
      return toStart(best);
    },
  }));

  function handleType(value: string) {
    cancelSearch();
    setText(value);
    setOpen(true);
    const query = value.trim();
    if (query.length < MIN_LETTERS) {
      setResults(null);
      setStatus("idle");
      return;
    }
    // Keep the last results on screen meanwhile, so the list doesn't flicker.
    timer.current = window.setTimeout(() => void search(query), TYPING_PAUSE_MS);
  }

  function choose(place: Place) {
    onChoose(toStart(place));
    reset();
  }

  async function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    if (e.key === "Escape") {
      reset();
      input.blur();
    } else if (e.key === "ArrowDown" && places.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((active + 1) % places.length);
    } else if (e.key === "ArrowUp" && places.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((active - 1 + places.length) % places.length);
    } else if (e.key === "Enter" && text?.trim()) {
      e.preventDefault();
      const query = text.trim();
      // Fast typists press Enter before the list has caught up.
      const isCurrent = results?.query === query;
      const best = isCurrent ? places[active] : (await search(query))?.[0];
      if (!best) return;
      choose(best);
      input.blur();
    }
  }

  const query = text?.trim() ?? "";
  const message =
    query.length === 0
      ? null
      : query.length < MIN_LETTERS
        ? "Keep typing…"
        : status === "failed"
          ? "Address search isn't answering. Try again."
          : status === "searching" && places.length === 0
            ? "Searching…"
            : results?.query === query && places.length === 0
              ? "No matches. Check the spelling, or add the city."
              : null;
  const showList = open && places.length > 0 && query.length >= MIN_LETTERS;

  return (
    // ph-no-capture keeps typed addresses out of PostHog.
    <div className="ph-no-capture relative">
      <label
        htmlFor={id}
        className="text-xs font-medium uppercase tracking-[0.14em] text-slate-600"
      >
        Start from
      </label>
      <div className="mt-1 flex rounded-xl border border-slate-200 bg-white shadow-sm transition focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-200">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${id}-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          value={text ?? start.label}
          placeholder="Address, park or place"
          onFocus={(e) => {
            if (text === null) e.currentTarget.select();
            setOpen(true);
          }}
          onChange={(e) => handleType(e.target.value)}
          onKeyDown={handleKey}
          onBlur={() => {
            setOpen(false);
            if (!text?.trim()) reset();
          }}
          className="min-w-0 flex-1 truncate rounded-l-xl bg-transparent px-3 py-2 text-base text-slate-900 outline-none"
        />
        <button
          type="button"
          onClick={() => {
            reset();
            onLocate();
          }}
          disabled={locating}
          className="shrink-0 rounded-r-xl border-l border-slate-200 px-3 text-sm font-medium text-sky-800 transition hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-50"
        >
          {locating ? "Locating…" : "Use my location"}
        </button>
      </div>

      {open && (message || showList) && (
        <div
          // Keeps the cursor in the box, so a click isn't lost to the list closing.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          {message && (
            <p role="status" className="px-3 py-2.5 text-sm text-slate-600">
              {message}
            </p>
          )}
          <ul id={`${id}-list`} role="listbox" aria-label="Matching places">
            {showList &&
              places.map((place, i) => (
                <li
                  key={place.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onClick={() => choose(place)}
                  onPointerEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-baseline gap-3 px-3 py-2.5 ${
                    i === active ? "bg-sky-50" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">
                      {place.name}
                    </span>
                    <span className="block truncate text-xs text-slate-600">{place.detail}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{KIND[place.kind]}</span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}
