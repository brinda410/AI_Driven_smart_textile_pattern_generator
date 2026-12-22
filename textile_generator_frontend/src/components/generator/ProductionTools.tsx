import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AcademicCapIcon,
  ArrowDownTrayIcon,
  HandThumbDownIcon,
  HandThumbUpIcon,
  PrinterIcon,
  SwatchIcon,
} from '@heroicons/react/24/outline';
import { exportUrl, getLearning, getPalette, makeColourway, makeHd, rateGeneration } from '../../services/api';
import { errorMessage } from '../../services/errors';
import { useEngine } from '../../hooks/useEngine';
import { saveFile } from '../../utils/download';
import { PALETTES } from '../../data/presets';
import type { GenerationStatus, LearningStyle, PaletteColour, RepeatLayout } from '../../types';

interface Props {
  generation: GenerationStatus;
  onShow: (g: GenerationStatus) => void;
  onTrack: (g: GenerationStatus) => void;
}

const LAYOUTS: { id: RepeatLayout; name: string; hint: string }[] = [
  { id: 'block', name: 'Block', hint: 'Straight grid' },
  { id: 'half_drop', name: 'Half-drop', hint: 'Columns drop ½ — hides grid lines' },
  { id: 'half_brick', name: 'Half-brick', hint: 'Rows shift ½' },
  { id: 'mirror', name: 'Mirror', hint: 'Flipped, kaleidoscopic' },
];
const MAX_PX = 6000;

/** "Colourway failed: <the server's reason>", so the customer knows what to do next. */
const failure = (what: string, err: unknown) => (err instanceof Error && err.message ? `${what}: ${err.message}` : what);

const section = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-4 space-y-3';
const heading = 'flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100';

export function ProductionTools({ generation, onShow, onTrack }: Props) {
  const [colours, setColours] = useState<PaletteColour[] | null>(null);
  const [screens, setScreens] = useState(0);
  const [learning, setLearning] = useState<LearningStyle | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const engine = useEngine();
  const [layout, setLayout] = useState<RepeatLayout>('half_drop');
  const [widthCm, setWidthCm] = useState(50);
  const [dpi, setDpi] = useState(150);

  const id = generation.id;
  const style = generation.style;
  const loadLearning = useCallback(async () => (await getLearning()).find((s) => s.style === style) ?? null, [style]);
  useEffect(() => {
    let active = true;
    setColours(null);
    getPalette(id)
      .then((p) => active && (setColours(p.colours), setScreens(p.screens)))
      .catch(() => active && setColours([]));
    loadLearning()
      .then((l) => active && setLearning(l))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [id, loadLearning]);

  const rate = async (value: 1 | -1) => {
    const next = generation.rating === value ? 0 : value;
    try {
      onShow(await rateGeneration(id, next));
      setLearning(await loadLearning());
      if (next) toast.success('Thanks — the studio learns from this');
    } catch (err) {
      toast.error(failure('Could not save rating', err));
    }
  };

  const colourway = async (name: string, palette: string[]) => {
    setBusy(name);
    try {
      onShow(await makeColourway(id, palette));
      toast.success(`${name} colourway ready`);
    } catch (err) {
      toast.error(failure('Colourway failed', err));
    } finally {
      setBusy(null);
    }
  };

  const hd = async () => {
    setBusy('hd');
    try {
      onTrack(await makeHd(id));
      toast(engine.hdNote);
    } catch (err) {
      toast.error(failure('HD upscale failed', err));
    } finally {
      setBusy(null);
    }
  };

  // Fetch the print file instead of following the link, so a refusal (rate limit, size) shows as a
  // message here rather than sending the customer to a raw JSON page.
  const downloadExport = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (px > MAX_PX || busy === 'export') return;
    setBusy('export');
    try {
      const res = await fetch(exportUrl(id, layout, widthCm, dpi), { credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast.error(errorMessage(res.status, body.error, true));
        return;
      }
      saveFile(await res.blob(), `textile-${id}-${layout}-${widthCm}cm-${dpi}dpi.png`);
      toast.success('Print file downloaded');
    } catch {
      toast.error(errorMessage(undefined, undefined, false));
    } finally {
      setBusy(null);
    }
  };

  const px = Math.round((widthCm / 2.54) * dpi);
  const repeatPx = Math.round((16 / 2.54) * dpi);
  const source = generation.size ?? 512;
  const stretch = repeatPx / source;
  const best = learning?.variants[0];

  return (
    <div className="card-surface rounded-3xl p-5 space-y-4 shadow-xl border border-slate-200/80 dark:border-slate-800" id="production">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400">Production</span>
        <h3 className="text-lg font-black text-slate-900 dark:text-slate-100">From design to mill</h3>
      </div>

      {/* Feedback -> learning */}
      <div className={section}>
        <div className="flex items-center justify-between gap-3">
          <p className={heading}>
            <AcademicCapIcon className="h-4 w-4 text-primary-500" /> Rate this design
          </p>
          <div className="flex gap-2">
            {([1, -1] as const).map((v) => {
              const Icon = v === 1 ? HandThumbUpIcon : HandThumbDownIcon;
              const on = generation.rating === v;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => rate(v)}
                  aria-pressed={on}
                  aria-label={v === 1 ? 'Like' : 'Dislike'}
                  className={`p-2 rounded-xl border transition-all ${
                    on
                      ? v === 1
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'bg-rose-500 border-rose-500 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </div>
        {generation.model_used?.startsWith('procedural') && (
          <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200 px-2.5 py-1.5">
            Lite demo renderer: the design direction only changes AI-generated designs.
          </p>
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Made with the <b className="text-slate-700 dark:text-slate-200">{generation.variant ?? 'default'}</b> design direction.
          Ratings feed a Thompson-sampling learner that picks the direction for the next {generation.style.replace('_', ' ')} design.
        </p>
        {learning && (
          <div className="space-y-1.5">
            {learning.variants.map((v) => (
              <div key={v.variant} className="flex items-center gap-2 text-[11px]">
                <span className="w-24 text-slate-600 dark:text-slate-300 capitalize">{v.variant}</span>
                <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${v === best && v.ratings ? 'bg-primary-500' : 'bg-slate-400 dark:bg-slate-600'}`}
                    style={{ width: `${v.preference * 100}%` }}
                  />
                </div>
                <span className="w-24 text-right tabular-nums text-slate-500">
                  {Math.round(v.preference * 100)}% · {v.ratings} rated
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Colour separation */}
      <div className={section}>
        <div className="flex items-center justify-between">
          <p className={heading}>
            <SwatchIcon className="h-4 w-4 text-primary-500" /> Colour separation
          </p>
          {colours && colours.length > 0 && (
            <span className="text-[11px] font-semibold text-slate-500">
              {screens} screen{screens === 1 ? '' : 's'} for screen / rotary print
            </span>
          )}
        </div>
        {!colours ? (
          <div className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : (
          <>
            <div className="flex h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
              {colours.map((c) => (
                <div key={c.hex} style={{ backgroundColor: c.hex, width: `${c.coverage * 100}%` }} title={`${c.hex} · ${(c.coverage * 100).toFixed(1)}%`} />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {colours.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(c.hex).then(() => toast.success(`Copied ${c.hex}`))}
                  className="flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  title="Copy hex"
                >
                  <span className="h-3 w-3 rounded-full border border-black/10" style={{ backgroundColor: c.hex }} />
                  {c.hex} {(c.coverage * 100).toFixed(0)}%
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Colourways */}
      <div className={section}>
        <p className={heading}>
          <SwatchIcon className="h-4 w-4 text-primary-500" /> Colourways
          <span className="font-normal text-xs text-slate-500">same design, new palette, motifs and shading kept</span>
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {PALETTES.map((p) => (
            <button
              key={p.name}
              type="button"
              disabled={busy !== null}
              onClick={() => colourway(p.name, p.colours)}
              className="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-primary-400 text-left disabled:opacity-50 transition-all"
            >
              <span className="flex -space-x-1 shrink-0">
                {p.colours.map((c) => (
                  <span key={c} className="h-4 w-4 rounded-full border border-white dark:border-slate-900" style={{ backgroundColor: c }} />
                ))}
              </span>
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
                {busy === p.name ? 'Recolouring…' : p.name}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Print-ready export */}
      <div className={section}>
        <div className="flex items-center justify-between gap-2">
          <p className={heading}>
            <PrinterIcon className="h-4 w-4 text-primary-500" /> Print-ready repeat
          </p>
          {source < 1024 ? (
            <button
              type="button"
              onClick={hd}
              disabled={busy !== null}
              className="text-[11px] font-bold px-3 py-1.5 rounded-xl bg-gradient-to-r from-primary-500 to-accent-500 text-white disabled:opacity-60"
              title="Redraws the tile at 1024 px with the model, keeping it seamless"
            >
              {busy === 'hd' ? 'Starting…' : 'Make HD ×2'}
            </button>
          ) : (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600">HD {source}px</span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLayout(l.id)}
              className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                layout === l.id ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/40' : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{l.name}</span>
              <span className="block text-[10px] text-slate-500 leading-tight">{l.hint}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[11px] font-semibold text-slate-500">
            Panel width
            <select value={widthCm} onChange={(e) => setWidthCm(Number(e.target.value))} className="block mt-1 rounded-lg border-slate-200 dark:border-slate-700 dark:bg-slate-800 text-xs py-1.5">
              {[25, 50, 100, 140].map((w) => <option key={w} value={w}>{w} cm</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-slate-500">
            Resolution
            <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} className="block mt-1 rounded-lg border-slate-200 dark:border-slate-700 dark:bg-slate-800 text-xs py-1.5">
              {[72, 150, 300].map((d) => <option key={d} value={d}>{d} DPI</option>)}
            </select>
          </label>
          <a
            href={px <= MAX_PX ? exportUrl(id, layout, widthCm, dpi) : undefined}
            onClick={downloadExport}
            aria-disabled={px > MAX_PX}
            aria-busy={busy === 'export'}
            className={`ml-auto flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white ${
              px <= MAX_PX ? 'bg-slate-900 dark:bg-primary-600 hover:opacity-90' : 'bg-slate-400 cursor-not-allowed'
            }`}
          >
            <ArrowDownTrayIcon className="h-4 w-4" /> {busy === 'export' ? 'Preparing…' : `Download ${px}×${px}px`}
          </a>
        </div>
        <p className="text-[11px] text-slate-500">
          {px > MAX_PX
            ? `Too large (limit ${MAX_PX}px). Lower the width or DPI.`
            : `16 cm design repeat (${repeatPx}px from a ${source}px tile${stretch > 1.05 ? `, ${stretch.toFixed(1)}× enlarged${stretch > 1.5 ? ': make HD first for sharp print' : ''}` : ', no enlargement'}), ${widthCm}×${widthCm} cm panel at ${dpi} DPI, DPI embedded for the printer's RIP.`}
        </p>
      </div>
    </div>
  );
}
