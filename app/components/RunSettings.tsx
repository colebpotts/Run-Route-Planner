import { useState } from "react";
import { MAX_KM, MIN_KM } from "@/lib/limits";
import { formatPace, MAX_PACE, MIN_PACE, PACE_STEP } from "@/lib/pace";

const LABEL = "text-xs font-medium uppercase tracking-[0.14em] text-slate-600";
const QUICK_DISTANCES = [3, 5, 10, 21.1];

type DistanceProps = {
  value: string;
  valid: boolean;
  onChange: (value: string) => void;
  onEnter: () => void;
};

export function DistanceField({ value, valid, onChange, onEnter }: DistanceProps) {
  // Leave the box empty while a button is selected, so the number shows once.
  // Not while typing: "10.5" starts as "10", which would vanish mid-word.
  const [typing, setTyping] = useState(false);
  const isQuick = QUICK_DISTANCES.includes(Number(value));

  return (
    <fieldset>
      <legend className={LABEL}>Distance (km)</legend>
      <div className="mt-1 flex gap-1.5">
        {QUICK_DISTANCES.map((km) => {
          const selected = Number(value) === km;
          return (
            <button
              key={km}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(String(km))}
              className={`h-[42px] flex-1 rounded-xl border px-1 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 ${
                selected
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {km}
            </button>
          );
        })}
        <input
          type="number"
          inputMode="decimal"
          aria-label="Another distance in km"
          min={MIN_KM}
          max={MAX_KM}
          step={0.5}
          placeholder="Other"
          value={isQuick && !typing ? "" : value}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onEnter();
          }}
          aria-invalid={!valid}
          className={`h-[42px] w-20 [appearance:textfield] rounded-xl border bg-white px-3 text-base text-slate-900 outline-none transition focus:ring-2 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
            valid
              ? "border-slate-300 focus:border-sky-400 focus:ring-sky-200"
              : "border-rose-400 focus:ring-rose-200"
          }`}
        />
      </div>
    </fieldset>
  );
}

type PaceProps = { pace: number; onChange: (pace: number) => void };

export function PaceField({ pace, onChange }: PaceProps) {
  const button =
    "h-full w-10 text-lg text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-40";
  return (
    <fieldset>
      <legend className={LABEL}>Pace (per km)</legend>
      <div className="mt-1 flex h-[42px] items-center justify-between overflow-hidden rounded-xl border border-slate-300 bg-white">
        <button
          type="button"
          aria-label="Faster pace"
          disabled={pace <= MIN_PACE}
          onClick={() => onChange(pace - PACE_STEP)}
          className={button}
        >
          −
        </button>
        <output className="min-w-12 text-center text-base tabular-nums text-slate-900">
          {formatPace(pace)}
        </output>
        <button
          type="button"
          aria-label="Slower pace"
          disabled={pace >= MAX_PACE}
          onClick={() => onChange(pace + PACE_STEP)}
          className={button}
        >
          +
        </button>
      </div>
    </fieldset>
  );
}
