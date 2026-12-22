import { describe, expect, it } from 'vitest';
import { errorMessage } from '../services/errors';
import { completionNotice, formFromDesign, isCloudDesign, runningModelStats, seedInfo, seedRecreates } from '../utils/designInfo';

describe('errorMessage', () => {
  it('explains a rate limit in plain words instead of the raw "10 per 1 minute"', () => {
    const msg = errorMessage(429, '10 per 1 minute', true);
    expect(msg).toMatch(/too many requests/i);
    expect(msg).toMatch(/10 per 1 minute/);
    expect(msg).toMatch(/wait a minute/i);
  });

  it('says the server cannot be reached when there is no response at all', () => {
    expect(errorMessage(undefined, undefined, false)).toMatch(/can't reach the server/i);
  });

  it('says the server is not responding when a proxy answers for it (Vite 500, hosting 502-504)', () => {
    expect(errorMessage(500, undefined, true)).toMatch(/server isn't responding/i);
    expect(errorMessage(502, undefined, true)).toMatch(/server isn't responding/i);
    expect(errorMessage(503, 'Service Unavailable', true)).toMatch(/server isn't responding/i);
  });

  it('keeps the server message for ordinary errors', () => {
    expect(errorMessage(400, 'Prompt must be 3-300 characters', true)).toBe('Prompt must be 3-300 characters');
  });
});

describe('completionNotice', () => {
  it('warns when the AI was unreachable and a fallback pattern was drawn', () => {
    const n = completionNotice({ id: 1, status: 'completed', model_used: 'procedural (non-ML fallback)', fallback: true });
    expect(n.kind).toBe('warning');
    expect(n.text).toMatch(/not an AI design/i);
  });

  it('is a normal success for a real AI design', () => {
    expect(completionNotice({ id: 1, status: 'completed', model_used: 'flux-1-schnell (Cloudflare) + seam repair' })).toEqual({
      kind: 'success',
      text: 'Pattern ready',
    });
  });
});

describe('isCloudDesign', () => {
  it('is true for FLUX designs (their seed cannot reproduce them)', () => {
    expect(isCloudDesign({ id: 1, status: 'completed', device: 'cloudflare-gpu', model_used: 'flux-1-schnell (Cloudflare)' })).toBe(true);
  });

  it('is false for SD-Turbo designs, whose seed does reproduce them', () => {
    expect(isCloudDesign({ id: 1, status: 'completed', device: 'cpu', model_used: 'stabilityai/sd-turbo' })).toBe(false);
  });
});

describe('seedRecreates', () => {
  it('is true only for an original local design', () => {
    expect(seedRecreates({ id: 1, status: 'completed', device: 'cpu', model_used: 'stabilityai/sd-turbo' })).toBe(true);
  });

  it('is false for an HD version of a FLUX design, even though it inherited a seed', () => {
    expect(seedRecreates({ id: 57, status: 'completed', device: 'cpu', model_used: 'lanczos x2 (no model)', parent_id: 56, seed: 975694258 })).toBe(false);
  });

  it('is false for a colourway, which is made from its parent image', () => {
    expect(seedRecreates({ id: 9, status: 'completed', device: 'cpu', model_used: 'colourway', parent_id: 3, seed: 1 })).toBe(false);
  });

  it('is false for a cloud design', () => {
    expect(seedRecreates({ id: 1, status: 'completed', device: 'cloudflare-gpu', model_used: 'flux-1-schnell (Cloudflare)' })).toBe(false);
  });
});

describe('fallback designs (server flag, not model-name guessing)', () => {
  it('the lite server renderer is not announced as a failure', () => {
    const lite = { id: 2, status: 'completed' as const, model_used: 'procedural (non-ML fallback)', device: 'cpu', fallback: false };
    expect(completionNotice(lite).kind).toBe('success');
  });

  it('a fallback design does not claim its seed recreates it', () => {
    const fb = { id: 3, status: 'completed' as const, model_used: 'procedural (non-ML fallback)', device: 'cpu', seed: 42, fallback: true };
    expect(seedRecreates(fb)).toBe(false);
    expect(seedInfo(fb).value).toBe('n/a (fallback)');
  });

  it('shows the seed of a design it really recreates', () => {
    expect(seedInfo({ id: 4, status: 'completed', device: 'cpu', seed: 7, fallback: false }).value).toBe('7');
  });
});

describe('runningModelStats', () => {
  const stats = [
    { model: 'colourway', count: 1, avg_time_ms: 240, avg_seam_score: 0.3 },
    { model: 'flux-1-schnell (Cloudflare) + seam repair + colour lock', count: 18, avg_time_ms: 2994, avg_seam_score: 0.43 },
    { model: 'lanczos x2 (no model)', count: 4, avg_time_ms: 40, avg_seam_score: 0.33 },
    { model: 'stabilityai/sd-turbo HD x2', count: 1, avg_time_ms: 182213, avg_seam_score: 1.29 },
    { model: 'stabilityai/sd-turbo + colour lock', count: 13, avg_time_ms: 72998, avg_seam_score: 1.02 },
  ];
  it('shows the running model, not the first row (a colourway)', () => {
    expect(runningModelStats(stats, '@cf/black-forest-labs/flux-1-schnell')?.avg_time_ms).toBe(2994);
  });
  it('ignores HD enlargements of the same model', () => {
    expect(runningModelStats(stats, 'stabilityai/sd-turbo')?.avg_time_ms).toBe(72998);
  });
});

describe('formFromDesign (History > Open)', () => {
  const local = { id: 5, status: 'completed' as const, prompt: 'lotus jaal', style: 'paisley' as const, pattern: null,
    color_1: '#1e1b4b', color_2: '#f5e6c8', exact_colours: false, seed: 42, steps: 3, device: 'cpu' };

  it('brings back prompt, style, pattern, colours, colour lock, seed and steps of a local design', () => {
    expect(formFromDesign(local)).toEqual({
      prompt: 'lotus jaal', style: 'paisley', pattern: null, color_1: '#1e1b4b', color_2: '#f5e6c8',
      exact_colours: false, seed: 42, steps: 3,
    });
  });

  it('leaves the seed empty when it would not recreate the design (FLUX, colourway, HD)', () => {
    expect(formFromDesign({ ...local, device: 'cloudflare-gpu' }).seed).toBeNull();
    expect(formFromDesign({ ...local, parent_id: 2 }).seed).toBeNull();
  });

  it('keeps the current colours when the design has none recorded', () => {
    const f = formFromDesign({ ...local, color_1: null, color_2: null, exact_colours: null });
    expect(f).not.toHaveProperty('color_1');
    expect(f).not.toHaveProperty('exact_colours');
  });
});
