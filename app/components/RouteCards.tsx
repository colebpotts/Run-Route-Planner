import { runTime } from "@/lib/pace";
import type { RouteOption, RouteRating } from "@/lib/routing/types";

const RATING: Record<RouteRating, { label: string; style: string }> = {
  great: { label: "Great match", style: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  good: { label: "Good match", style: "border-sky-200 bg-sky-50 text-sky-800" },
  rough: { label: "Rough match", style: "border-amber-200 bg-amber-50 text-amber-900" },
};

type Props = {
  routes: RouteOption[];
  selectedId: string | null;
  pace: number;
  onSelect: (id: string) => void;
};

export default function RouteCards({ routes, selectedId, pace, onSelect }: Props) {
  return (
    <div
      role="group"
      aria-label="Routes to choose from"
      className="flex snap-x snap-mandatory gap-2 overflow-x-auto p-0.5 md:flex-col md:overflow-visible"
    >
      {routes.map((route) => {
        const selected = route.id === selectedId;
        const rating = RATING[route.quality.rating];
        const path = route.quality.path_ratio + route.quality.scenic_ratio;
        return (
          <button
            key={route.id}
            data-route={route.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(route.id)}
            className={`flex w-[78%] flex-col justify-start shrink-0 snap-start rounded-2xl border bg-white p-3 text-left transition md:w-full ${
              selected
                ? "border-sky-600 ring-1 ring-sky-600"
                : "border-slate-200 hover:border-slate-400"
            }`}
          >
            <span className="flex w-full items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">{route.name}</span>
              {route.badge && (
                <span className="shrink-0 text-xs font-medium text-sky-800">{route.badge}</span>
              )}
            </span>
            <span className="mt-0.5 block text-sm text-slate-700">
              {(route.distance_m / 1000).toFixed(2)} km, about{" "}
              {runTime(route.distance_m, pace)}
            </span>
            <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span className={`rounded-full border px-2 py-0.5 ${rating.style}`}>
                {rating.label}
              </span>
              {route.climb_m !== null && (
                <span className="text-slate-600">{route.climb_m} m climb</span>
              )}
              <span className="text-slate-600">{route.quality.turn_count} turns</span>
              {path >= 0.2 && <span className="text-slate-600">Paths and parks</span>}
            </span>
            {route.quality.notes.length > 0 && (
              <span className="mt-1.5 block text-xs text-slate-600">
                {route.quality.notes[0]}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
