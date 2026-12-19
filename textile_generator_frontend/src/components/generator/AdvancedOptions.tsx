import { useEffect, useState } from 'react';
import { Disclosure } from '@headlessui/react';
import { getHealth } from '../../services/api';
import { ChevronDownIcon, ArrowPathIcon } from '@heroicons/react/24/outline';

interface Props {
  steps: number;
  seed: number | null;
  onStepsChange: (val: number) => void;
  onSeedChange: (val: number | null) => void;
}

export function AdvancedOptions({ steps, seed, onStepsChange, onSeedChange }: Props) {
  const randomizeSeed = () => onSeedChange(Math.floor(Math.random() * 2147483647));
  const [backend, setBackend] = useState<'diffusion' | 'cloudflare' | 'procedural'>('diffusion');
  useEffect(() => {
    getHealth().then((h) => setBackend(h.backend)).catch(() => undefined);
  }, []);
  const ai = backend !== 'procedural';

  return (
    <Disclosure>
      {({ open }) => (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/60 shadow-sm overflow-hidden">
          <Disclosure.Button className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
            <span>Advanced Model Settings</span>
            <ChevronDownIcon className={`h-4 w-4 text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </Disclosure.Button>
          <Disclosure.Panel className="border-t border-slate-200 dark:border-slate-700 px-4 py-3 space-y-3.5 text-xs text-slate-700 dark:text-slate-300">
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900/60 p-2.5 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Model:</span>
                <span className="font-mono font-bold text-primary-600 dark:text-primary-400">{backend === 'cloudflare' ? 'FLUX.1 schnell + seam repair' : ai ? 'SD-Turbo + circular padding' : 'Procedural (lite demo)'}</span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {backend === 'cloudflare'
                  ? 'FLUX.1 schnell on Cloudflare GPUs (free tier), about 3 s per design. The hosted model has no circular padding, so each tile is made seamless by image quilting and the seam score is measured. The hosted model takes no seed.'
                  : ai
                  ? 'Distilled diffusion, 1-4 steps, 512×512, runs locally. Every UNet and VAE convolution wraps around the tile edges so the pattern repeats without a seam.'
                  : 'This server is too small for the AI model, so a fast non-AI renderer draws the style in your colours. It ignores the prompt, steps and design direction.'}
              </p>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-semibold text-slate-500">Denoising Steps (1-4)</span>
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onStepsChange(n)}
                    className={`py-1.5 rounded-xl text-center text-xs font-semibold border transition-all ${
                      steps === n
                        ? 'bg-primary-500 text-white border-primary-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </label>

            <label className="space-y-1 block">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Seed (same seed + prompt = same pattern)</span>
                <button
                  type="button"
                  onClick={randomizeSeed}
                  className="text-[11px] text-primary-600 dark:text-primary-400 font-semibold flex items-center gap-1 hover:underline"
                >
                  <ArrowPathIcon className="h-3 w-3" /> Randomize
                </button>
              </div>
              <input
                type="number"
                value={seed ?? ''}
                min={0}
                max={2147483647}
                onChange={(e) => onSeedChange(e.target.value ? Number(e.target.value) : null)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono focus:ring-2 focus:ring-primary-500"
                placeholder="Random seed generated automatically"
              />
            </label>
          </Disclosure.Panel>
        </div>
      )}
    </Disclosure>
  );
}
