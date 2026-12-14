import type { Stats } from './storage.ts';

/**
 * Weighted random pick: chords you miss more often come up more often
 * (a light form of spaced repetition). Never repeats an excluded chord if avoidable.
 */
export function pickChord(pool: string[], stats: Stats, exclude: (string | null)[]): string {
  const candidates = pool.filter((c) => !exclude.includes(c));
  const list = candidates.length ? candidates : pool;
  const weights = list.map((c) => {
    const s = stats[c];
    const hitRate = ((s?.hits ?? 0) + 1) / ((s?.attempts ?? 0) + 2);
    return 0.5 + (1 - hitRate) * 2;
  });
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}
