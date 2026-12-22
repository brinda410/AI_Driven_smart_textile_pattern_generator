import { STARTERS, paletteByName, type Starter } from '../../data/presets';
import type { RefObject } from 'react';
import { StyleSelector } from './StyleSelector';
import { ImageUploader } from './ImageUploader';
import { ColorPicker } from './ColorPicker';
import { PromptInput } from './PromptInput';
import { AdvancedOptions } from './AdvancedOptions';
import { PatternSelector } from './PatternSelector';
import { settingsSummary, useEngine } from '../../hooks/useEngine';
import { motion } from 'framer-motion';
import { SparklesIcon, BoltIcon } from '@heroicons/react/24/solid';
import type { PatternId, PatternOption, StyleId } from '../../types';

interface Props {
  prompt: string;
  style: StyleId;
  pattern: PatternId | null;
  patterns: PatternOption[];
  primaryColor: string;
  secondaryColor: string;
  steps: number;
  seed: number | null;
  referenceImage: string | null;
  loading: boolean;
  promptRef: RefObject<HTMLTextAreaElement>;
  onPrompt: (v: string) => void;
  onStyle: (v: StyleId) => void;
  onPattern: (v: PatternId | null) => void;
  onPrimary: (v: string) => void;
  onSecondary: (v: string) => void;
  onSteps: (v: number) => void;
  onSeed: (v: number | null) => void;
  onReferenceImage: (v: string | null) => void;
  onGenerate: () => void;
  disableGenerate?: boolean;
  stylesLoaded: boolean;
  onStarter: (s: Starter) => void;
  exactColours: boolean;
  onExactColours: (v: boolean) => void;
}

export function ControlPanel(props: Props) {
  const {
    prompt,
    style,
    pattern,
    patterns,
    primaryColor,
    secondaryColor,
    steps,
    seed,
    referenceImage,
    loading,
    onPrompt,
    onStyle,
    onPattern,
    onPrimary,
    onSecondary,
    onSteps,
    onSeed,
    onReferenceImage,
    onGenerate,
    disableGenerate,
    stylesLoaded,
    promptRef,
    onStarter,
    exactColours,
    onExactColours,
  } = props;
  const engine = useEngine();

  return (
    <div className="card-surface rounded-3xl p-6 space-y-6 shadow-xl border border-slate-200/80 dark:border-slate-800" id="generator">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400 flex items-center gap-1.5">
            <SparklesIcon className="h-3.5 w-3.5" /> Generator Studio
          </span>
          <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-0.5">
            Craft your textile
          </h2>
        </div>
        <span className="px-3 py-1 rounded-full bg-primary-50 dark:bg-primary-950/60 border border-primary-200 dark:border-primary-800 text-primary-700 dark:text-primary-300 text-xs font-bold">
          512&times;512 seamless
        </span>
      </div>

      {/* 1. Style Selection */}
      <StyleSelector value={style} onChange={onStyle} />
      {patterns.length > 0 && <PatternSelector value={pattern} onChange={onPattern} patterns={patterns} />}

      {/* 2. Reference Image Upload */}
      <ImageUploader referenceImage={referenceImage} onChange={onReferenceImage} note={engine.referenceNote} />

      {/* 3. Prompt Input with Quick Chips */}
      <div className="space-y-2">
        <PromptInput ref={promptRef} value={prompt} onChange={onPrompt} />
        <div className="space-y-1.5 pt-1">
          <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
            Design starters · a full brief for a real product
          </span>
          <div className="flex flex-wrap gap-1.5">
            {STARTERS.map((s) => {
              const pal = paletteByName(s.palette);
              return (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onStarter(s)}
                  className="flex items-center gap-1.5 text-[11px] pl-1.5 pr-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-primary-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-all border border-slate-200 dark:border-slate-700"
                  title={`${s.prompt} · ${s.palette}`}
                >
                  <span className="flex -space-x-1">
                    {pal.colours.map((c) => (
                      <span key={c} className="h-2.5 w-2.5 rounded-full border border-white/70" style={{ backgroundColor: c }} />
                    ))}
                  </span>
                  <span className="font-semibold">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Color Picker */}
      <ColorPicker
        primary={primaryColor}
        secondary={secondaryColor}
        onPrimaryChange={onPrimary}
        onSecondaryChange={onSecondary}
      />
      <label className="flex items-start gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800/60 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={exactColours}
          onChange={(e) => onExactColours(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded text-primary-600 focus:ring-primary-500"
        />
        <span>
          <span className="block text-sm font-semibold text-slate-700 dark:text-slate-200">Exact colour lock</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
            Re-inks the AI design with exactly these colours (the model alone only approximates them).
          </span>
        </span>
      </label>

      {/* 5. Advanced Options */}
      <AdvancedOptions
        steps={steps}
        seed={seed}
        onStepsChange={onSteps}
        onSeedChange={onSeed}
      />

      {/* 6. Generate CTA Button */}
      <div className="flex flex-col gap-3 pt-2">
        <motion.button
          type="button"
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.98 }}
          disabled={loading || disableGenerate || !stylesLoaded}
          onClick={onGenerate}
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-primary-500 via-secondary-500 to-accent-500 hover:from-primary-600 hover:to-accent-600 text-white font-bold py-4 text-base shadow-xl shadow-primary-500/25 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
        >
          {loading ? (
            <>
              <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>Synthesizing Pattern...</span>
            </>
          ) : (
            <>
              <BoltIcon className="h-5 w-5" />
              <span>Generate Pattern</span>
            </>
          )}
        </motion.button>
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
          <span>{settingsSummary(engine, steps, seed)}</span>
          <span>Press G to generate</span>
        </div>
      </div>
    </div>
  );
}
