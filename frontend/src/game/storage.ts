import { useEffect, useState } from 'react';

const PREFIX = 'chord-trainer:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
    // Merge onto the fallback so settings added in later versions get their defaults.
    return isObject(fallback) && isObject(parsed) ? { ...fallback, ...parsed } : (parsed as T);
  } catch {
    return fallback;
  }
}

export function save<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage unavailable (private mode etc.): progress just isn't kept.
  }
}

export function usePersistent<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => load(key, fallback));
  useEffect(() => save(key, value), [key, value]);
  return [value, setValue] as const;
}

export interface ChordStat {
  attempts: number;
  hits: number;
  totalHitMs: number;
}

export type Stats = Record<string, ChordStat>;
