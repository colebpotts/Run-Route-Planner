"use client";

import { useEffect, useRef } from "react";
import { formatPace, runTime } from "@/lib/pace";
import type { RouteOption } from "@/lib/routing/types";

type Props = { route: RouteOption; pace: number; onClose: () => void };

export default function DirectionsModal({ route, pace, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // showModal() gives us Escape, focus handling and the dark backdrop for free.
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="directions-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="ph-no-capture m-auto max-h-[80vh] w-[calc(100%-2rem)] max-w-lg rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/45"
    >
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
          <div>
            <h2 id="directions-title" className="text-sm font-semibold">
              {route.name}: {route.steps.length} steps
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {(route.distance_m / 1000).toFixed(2)} km, about{" "}
              {runTime(route.distance_m, pace)} at {formatPace(pace)} per km
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Close
          </button>
        </div>
        <ol className="space-y-2 overflow-y-auto px-5 py-4 text-sm">
          {route.steps.map((step, i) => (
            <li key={i} className="rounded-xl border border-slate-200/80 bg-white px-3 py-2">
              <p className="font-medium">
                {i + 1}. {step.instruction || "Continue."}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">{Math.round(step.distance_m)} m</p>
            </li>
          ))}
        </ol>
      </div>
    </dialog>
  );
}
