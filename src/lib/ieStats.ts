// Same maths as supabase/functions/_shared/ie/stats.ts (used there for the hourly guardrail check is SQL; this is for the admin screen). Keep in sync.
// Experiment statistics: explainable, no libraries.
// Normal CDF via the Abramowitz and Stegun 7.1.26 approximation (error < 1.5e-7).
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export interface Arm { n: number; x: number }           // visitors, and how many of them converted
export interface Result {
  rateControl: number; rateVariant: number; lift: number | null;   // lift = relative change vs control
  z: number; pValue: number; ci95: [number, number];               // CI of the difference in rates
  reliable: boolean; reason: string;
}
export function compare(control: Arm, variant: Arm, minSample: number): Result {
  const p1 = control.n ? control.x / control.n : 0, p2 = variant.n ? variant.x / variant.n : 0;
  const diff = p2 - p1;
  const pooled = (control.x + variant.x) / Math.max(control.n + variant.n, 1);
  const se0 = Math.sqrt(pooled * (1 - pooled) * (1 / Math.max(control.n, 1) + 1 / Math.max(variant.n, 1)));
  const z = se0 > 0 ? diff / se0 : 0;
  const pValue = 2 * (1 - normCdf(Math.abs(z)));
  const se1 = Math.sqrt(p1 * (1 - p1) / Math.max(control.n, 1) + p2 * (1 - p2) / Math.max(variant.n, 1));
  let reliable = true, reason = 'enough data';
  if (control.n < minSample || variant.n < minSample) { reliable = false; reason = `needs at least ${minSample} visitors in each group`; }
  else if (control.x < 5 || variant.x < 5) { reliable = false; reason = 'fewer than 5 conversions in a group'; }
  return { rateControl: p1, rateVariant: p2, lift: p1 > 0 ? diff / p1 : null, z, pValue, ci95: [diff - 1.96 * se1, diff + 1.96 * se1], reliable, reason };
}
export const isSignificant = (r: Result, alpha = 0.05) => r.reliable && r.pValue < alpha;

/** Stop the experiment if the variant is clearly worse than control on a guardrail metric. */
export function guardrailBreached(control: Arm, variant: Arm, maxDropPct: number, minSample: number): boolean {
  const r = compare(control, variant, minSample);
  if (!r.reliable || r.lift === null) return false;
  return r.lift * 100 <= -Math.abs(maxDropPct) && r.pValue < 0.05;
}
