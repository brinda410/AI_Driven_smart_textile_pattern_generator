import { describe, expect, it } from 'vitest';
import { errorMessage } from '../services/errors';
import { completionNotice, isCloudDesign, seedRecreates } from '../utils/designInfo';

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

  it('keeps the server message for ordinary errors', () => {
    expect(errorMessage(400, 'Prompt must be 3-300 characters', true)).toBe('Prompt must be 3-300 characters');
  });
});

describe('completionNotice', () => {
  it('warns when the AI was unreachable and a fallback pattern was drawn', () => {
    const n = completionNotice({ id: 1, status: 'completed', model_used: 'procedural (non-ML fallback)' });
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
