import { useEffect, useState } from 'react';
import { getHealth } from '../services/api';
import type { ApiHealth } from '../types';

type Backend = ApiHealth['backend'];

/** Wording for whichever generator the server actually runs, so the UI never claims a model it isn't using. */
export const ENGINES: Record<Backend, { name: string; working: string; detail: string; tagline: string }> = {
  diffusion: {
    name: 'SD-Turbo',
    working: 'Running SD-Turbo locally...',
    detail: 'Denoising with circular padding for a seamless tile',
    tagline: 'Stable Diffusion Turbo running locally, with circular padding for truly seamless repeats',
  },
  cloudflare: {
    name: 'FLUX',
    working: 'Generating with FLUX on Cloudflare GPUs...',
    detail: 'Then seam repair makes the tile repeat without a line',
    tagline: 'FLUX on Cloudflare GPUs, with measured seam repair for seamless repeats',
  },
  procedural: {
    name: 'the lite renderer',
    working: 'Rendering pattern...',
    detail: 'Lite renderer: this server has no room for the AI model',
    tagline: 'a lite renderer on this free server (the AI model runs on the full deployment)',
  },
};

let cached: Promise<ApiHealth> | null = null;

export function useEngine() {
  const [backend, setBackend] = useState<Backend>('diffusion');
  useEffect(() => {
    let active = true;
    (cached ??= getHealth())
      .then((h) => active && setBackend(h.backend))
      .catch(() => {
        cached = null;
      });
    return () => {
      active = false;
    };
  }, []);
  return ENGINES[backend];
}
