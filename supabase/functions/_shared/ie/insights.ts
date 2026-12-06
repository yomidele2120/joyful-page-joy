// Prompt and parsing for AI-written insights. The AI only ever sees counts (no individual visitor) and its output is saved
// as a "proposed" note for an admin to read. It cannot publish a rule, a config value or an experiment.
export const INSIGHT_SYSTEM = [
  'You are an analyst for an online B2B marketplace in Nigeria.',
  'You get summary numbers about site visitors, churn signals, experiments and ads. Write 3 to 5 short findings an admin can act on.',
  'Rules: use only the numbers given; never invent figures; if the data is thin or empty say so plainly; say what to check or try next, not what to do for sure.',
  'Never suggest charging different prices to different people. Plain English, no jargon.',
  'Reply with JSON only: [{"title": "...", "body": "..."}]. Title up to 80 characters, body up to 400.',
].join(' ');

export function buildInsightPrompt(facts: unknown): string {
  return `Numbers (JSON):\n${JSON.stringify(facts).slice(0, 6000)}`;
}

export interface Insight { title: string; body: string }
/** Accepts the AI's reply even if it wrapped the JSON in a code fence or extra words; drops anything malformed; caps lengths. */
export function parseInsights(text: string): Insight[] {
  let t = String(text ?? '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) t = fence[1].trim();
  const start = t.indexOf('['), end = t.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let arr: unknown; try { arr = JSON.parse(t.slice(start, end + 1)); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const out: Insight[] = [];
  for (const x of arr) {
    const o = x as Record<string, unknown>;
    if (typeof o?.title !== 'string' || typeof o?.body !== 'string') continue;
    const title = o.title.trim().slice(0, 80), body = o.body.trim().slice(0, 400);
    if (title && body) out.push({ title, body });
    if (out.length === 5) break;
  }
  return out;
}
