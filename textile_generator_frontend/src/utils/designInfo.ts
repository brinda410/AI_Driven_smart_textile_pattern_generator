import type { GenerationStatus } from '../types';

type Design = Pick<GenerationStatus, 'model_used' | 'device'> & Partial<GenerationStatus>;

/** FLUX on Cloudflare takes no seed, so a cloud design's seed cannot reproduce it. */
export function isCloudDesign(d: Design | null | undefined): boolean {
  return Boolean(d && (d.device === 'cloudflare-gpu' || d.model_used?.includes('Cloudflare')));
}

/** True only when prompt + settings + seed really recreate the design: an original, locally generated design.
 *  Cloud designs ignore the seed, and HD versions / colourways are made from their parent's image. */
export function seedRecreates(d: Design | null | undefined): boolean {
  return Boolean(d) && !isCloudDesign(d) && !d?.parent_id;
}

/** What to tell the customer when a design finishes: a fallback pattern must never pass as AI work. */
export function completionNotice(d: Design): { kind: 'success' | 'warning'; text: string } {
  if (d.model_used?.includes('fallback')) {
    return {
      kind: 'warning',
      text: "The AI service couldn't be reached, so this is a simple fallback pattern, not an AI design. Try again in a moment.",
    };
  }
  return { kind: 'success', text: 'Pattern ready' };
}
