import type { GenerationStatus, ModelStats } from '../types';

type Design = Partial<GenerationStatus>;

/** FLUX on Cloudflare takes no seed, so a cloud design's seed cannot reproduce it. */
export function isCloudDesign(d: Design | null | undefined): boolean {
  return d?.device === 'cloudflare-gpu';
}

/** True only when prompt + settings + seed really recreate the design: an original, AI-made, local design.
 *  Cloud designs ignore the seed, fallbacks were not made by the model the seed is for, and
 *  HD versions / colourways are made from their parent's image. */
export function seedRecreates(d: Design | null | undefined): boolean {
  return Boolean(d) && !isCloudDesign(d) && !d?.fallback && !d?.parent_id;
}

/** What the Seed cell shows, and why. */
export function seedInfo(d: Design | null | undefined): { value: string; title: string } {
  if (seedRecreates(d)) return { value: String(d?.seed ?? '—'), title: 'The same prompt, settings and seed recreate this design exactly.' };
  if (d?.fallback) return { value: 'n/a (fallback)', title: 'Drawn by the fallback renderer because the AI could not run, so the seed cannot recreate it.' };
  if (isCloudDesign(d)) return { value: 'n/a (cloud)', title: 'FLUX on Cloudflare takes no seed, so this design cannot be recreated from a number.' };
  return { value: 'n/a (derived)', title: 'Made from another design (HD or colourway), so no seed can recreate it.' };
}

/** History label: the style for an original, otherwise what was made from it. */
export function kindLabel(d: Design): string {
  if (d.kind === 'hd') return 'HD ×2';
  if (d.kind === 'colourway') return 'colourway';
  return d.style ?? '';
}

/** What to tell the customer when a design finishes: a fallback pattern must never pass as AI work. */
export function completionNotice(d: Design): { kind: 'success' | 'warning'; text: string } {
  if (d.fallback) {
    return {
      kind: 'warning',
      text: "The AI service couldn't be reached, so this is a simple fallback pattern, not an AI design. Try again in a moment.",
    };
  }
  return { kind: 'success', text: 'Pattern ready' };
}

/** Stats of the model this server runs (not of colourways, HD enlargements or fallbacks). */
export function runningModelStats(stats: ModelStats[], modelId: string | null): ModelStats | undefined {
  const name = modelId ? modelId.split('/').pop()! : 'procedural';
  return stats
    .filter((s) => s.model.includes(name) && !/HD x2/i.test(s.model))
    .sort((a, b) => b.count - a.count)[0];
}
