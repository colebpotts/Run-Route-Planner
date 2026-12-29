"use client";

import { useSyncExternalStore } from "react";
import { clampPace, DEFAULT_PACE, parsePace } from "@/lib/pace";

const KEY = "run-routr-pace";
const listeners = new Set<() => void>();
let current: number | null = null; // read from storage once, on first use

function read() {
  if (current === null) {
    try {
      current = parsePace(window.localStorage.getItem(KEY));
    } catch {
      current = DEFAULT_PACE; // storage can be blocked in private windows
    }
  }
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setPace(seconds: number) {
  current = clampPace(seconds);
  try {
    window.localStorage.setItem(KEY, String(current));
  } catch {
    // It still works for this visit.
  }
  listeners.forEach((listener) => listener());
}

/** The runner's pace in seconds per km, remembered on this device. */
export function usePace() {
  return [useSyncExternalStore(subscribe, read, () => DEFAULT_PACE), setPace] as const;
}
