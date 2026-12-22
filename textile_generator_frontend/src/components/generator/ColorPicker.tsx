import { useEffect, useState } from 'react';
import { PALETTES } from '../../data/presets';

const HEX = /^#?([0-9a-f]{6})$/i;

/** A hex box customers can type or paste into (#3B0764, 3b0764 ...). Only a complete, valid code is applied. */
function HexInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = HEX.test(text.trim());
  return (
    <input
      type="text"
      value={text}
      spellCheck={false}
      maxLength={7}
      aria-label={`${label} hex code`}
      aria-invalid={!valid}
      onChange={(e) => {
        setText(e.target.value);
        const m = e.target.value.trim().match(HEX);
        if (m) onChange(`#${m[1].toLowerCase()}`);
      }}
      onBlur={() => setText(value)}
      className={`w-[5.5rem] bg-transparent text-xs font-mono font-semibold uppercase text-slate-800 dark:text-slate-200 rounded-md px-1 py-0.5 border ${
        valid ? 'border-transparent hover:border-slate-300 focus:border-primary-400' : 'border-rose-400'
      } focus:outline-none`}
    />
  );
}

interface Props {
  primary: string;
  secondary: string;
  onPrimaryChange: (val: string) => void;
  onSecondaryChange: (val: string) => void;
}

export function ColorPicker({ primary, secondary, onPrimaryChange, onSecondaryChange }: Props) {
  const swatch = (label: string, value: string, onChange: (v: string) => void) => (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800/70 p-2.5 flex items-center gap-3">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${label} colour`}
        className="h-9 w-9 rounded-xl border-0 cursor-pointer bg-transparent p-0"
      />
      <div className="min-w-0">
        <span className="text-[10px] uppercase font-bold text-slate-400 block leading-tight">{label}</span>
        <HexInput label={label} value={value} onChange={onChange} />
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Color Palette <span className="text-xs font-normal text-slate-400">(Figure 5.6)</span>
        </label>
        <span className="text-xs text-slate-500 dark:text-slate-400">Ground & motif</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {swatch('Ground', primary, onPrimaryChange)}
        {swatch('Motif', secondary, onSecondaryChange)}
      </div>

      {(['Heritage', 'Market'] as const).map((group) => (
        <div key={group} className="space-y-1.5">
          <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
            {group === 'Heritage' ? 'Heritage dye families' : 'Market colour stories'}
          </span>
          <div className="flex flex-wrap gap-2">
            {PALETTES.filter((p) => p.group === group).map((pal) => {
              const active = pal.colours[0].toLowerCase() === primary.toLowerCase() && pal.colours[2].toLowerCase() === secondary.toLowerCase();
              return (
                <button
                  key={pal.name}
                  type="button"
                  onClick={() => {
                    onPrimaryChange(pal.colours[0]);
                    onSecondaryChange(pal.colours[2]);
                  }}
                  className={`flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-xl transition-all text-xs border ${
                    active
                      ? 'bg-primary-50 dark:bg-primary-950/50 border-primary-400'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:scale-105'
                  }`}
                  title={pal.colours.join(' · ')}
                >
                  <span className="flex -space-x-1">
                    {pal.colours.map((c) => (
                      <span key={c} className="h-3.5 w-3.5 rounded-full border border-white/70 dark:border-slate-900 shadow-sm" style={{ backgroundColor: c }} />
                    ))}
                  </span>
                  <span className="text-[10px] font-medium text-slate-700 dark:text-slate-300">{pal.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
