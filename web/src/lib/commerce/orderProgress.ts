// Where the order is on the status line of the "where is my order" page: the first step is 0%, the last is 100%.
export function progressPct(at: number, steps = 4): number {
  if (at <= 0 || steps < 2) return 0;
  return Math.min(100, Math.round((at / (steps - 1)) * 100));
}
