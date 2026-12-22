import { lazy, Suspense, useState } from 'react';
import { useEngine } from '../../hooks/useEngine';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDownTrayIcon,
  EyeIcon,
  CubeIcon,
  CheckBadgeIcon,
  ClipboardDocumentIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import type { GenerationStatus } from '../../types';
import type { MockupType } from './Fabric3D';
import { isCloudDesign, seedRecreates } from '../../utils/designInfo';

// three.js is only downloaded when the 3D view is opened
const Fabric3D = lazy(() => import('./Fabric3D'));

interface Props {
  previewUrl: string | null;
  status: GenerationStatus | null;
  loading: boolean;
}

type ViewMode = 'single' | 'grid2x2' | 'grid3x3' | 'seam' | 'fabric3d';

export function Preview({ previewUrl, status, loading }: Props) {
  const engine = useEngine();
  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [mockupType, setMockupType] = useState<MockupType>('drape');

  // An HD job is made from an existing design, not by the AI generator, so it gets its own wording.
  const derivedJob = loading && status?.status === 'processing' && Boolean(status.parent_id);
  const working = derivedJob ? 'Making the HD version...' : engine.working;
  const workingDetail = derivedJob ? 'Enlarging your design ×2' : engine.detail;

  const stateLabel = (() => {
    if (derivedJob) return 'Making HD...';
    if (loading) return `Generating with ${engine.name}...`;
    if (status?.status === 'completed') return 'Completed';
    if (status?.status === 'failed') return 'Failed';
    if (status?.status === 'processing') return 'Processing...';
    return 'Sample pattern · ready to generate';
  })();

  const currentImg = previewUrl || '/static/bandhani_blue.jpg';

  const isResult = Boolean(previewUrl);
  const seamOk = status?.seam_score != null && status.seam_score < 1.5;

  const downloadImage = async (format: 'png' | 'jpg') => {
    const img = new Image();
    img.src = currentImg;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const a = document.createElement('a');
    a.href = canvas.toDataURL(format === 'png' ? 'image/png' : 'image/jpeg', 0.92);
    // A cloud design's seed cannot reproduce it, so it does not go in the name.
    const tag = seedRecreates(status) ? `seed_${status?.seed ?? 'sample'}` : `design_${status?.id}`;
    a.download = `smart_textile_${status?.style || 'pattern'}_${tag}.${format}`;
    a.click();
    toast.success(`Downloaded as ${format.toUpperCase()}`);
  };

  const exportCADPackage = () => {
    if (!status || !isResult) return toast.error('Generate a pattern first');
    const cadSpecs = {
      project: 'Smart Textile Pattern Studio',
      prompt: status.prompt,
      style: status.style,
      pattern: status.pattern ?? null,
      seed: seedRecreates(status) ? status.seed : null,
      reproducible_from_seed: seedRecreates(status),
      steps: status.steps,
      model: status.model_used,
      device: status.device,
      generation_time_ms: status.gen_time_ms,
      seam_score: status.seam_score,
      clip_score: status.clip_score,
      repeat: 'full drop, 512 x 512 px tile',
      colours: { primary: status.color_1, secondary: status.color_2 },
      exported_at: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(cadSpecs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `textile_cad_spec_${status?.style || 'pattern'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('CAD technical package exported');
  };

  return (
    <div className="card-surface rounded-3xl p-6 space-y-5 shadow-xl border border-slate-200/80 dark:border-slate-800">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400 flex items-center gap-1.5">
            <EyeIcon className="h-3.5 w-3.5" /> Output Preview
          </span>
          <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-0.5">
            See the result
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1">
            <CheckBadgeIcon className="h-3.5 w-3.5" /> {isResult && status?.seam_score != null ? `Seam score ${status.seam_score.toFixed(2)}` : 'Seamless tile'}
          </span>
        </div>
      </div>

      {/* View Mode Switcher Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/80 dark:bg-slate-800/80 p-1.5 rounded-2xl">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => setViewMode('single')}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              viewMode === 'single'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            1&times;1 Tile
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid2x2')}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              viewMode === 'grid2x2'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            2&times;2 Repeat
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid3x3')}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              viewMode === 'grid3x3'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            3&times;3 Seamless
          </button>
          <button
            type="button"
            onClick={() => setViewMode('seam')}
            title="Offset the tile by half so its edges meet in the centre, like a designer's offset check"
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              viewMode === 'seam'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            Seam check
          </button>
          <button
            type="button"
            onClick={() => setViewMode('fabric3d')}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1 ${
              viewMode === 'fabric3d'
                ? 'bg-primary-500 text-white shadow-sm'
                : 'text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-slate-700'
            }`}
          >
            <CubeIcon className="h-3.5 w-3.5" /> 3D View
          </button>
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="aspect-square rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-900/90 overflow-hidden relative shadow-inner flex items-center justify-center">
        <AnimatePresence mode="wait">
          {/* MODE 1: 1x1 Single Tile */}
          {viewMode === 'single' && (
            <motion.div
              key="single"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full"
            >
              <img
                src={currentImg}
                alt="Generated Textile Single Tile"
                className="w-full h-full object-cover"
              />
            </motion.div>
          )}

          {/* MODE 2: 2x2 Seamless Repeat Grid */}
          {viewMode === 'grid2x2' && (
            <motion.div
              key="grid2x2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full grid grid-cols-2 grid-rows-2"
            >
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="w-full h-full overflow-hidden">
                  <img src={currentImg} alt="Repeat Tile" className="w-full h-full object-cover" />
                </div>
              ))}
            </motion.div>
          )}

          {/* MODE 3: 3x3 Seamless Repeat Grid */}
          {viewMode === 'grid3x3' && (
            <motion.div
              key="grid3x3"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full grid grid-cols-3 grid-rows-3"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div key={i} className="w-full h-full overflow-hidden">
                  <img src={currentImg} alt="Repeat Tile" className="w-full h-full object-cover" />
                </div>
              ))}
            </motion.div>
          )}

          {/* MODE 4: 3D Fabric Drape Simulator */}
          {viewMode === 'seam' && (
            <motion.div
              key="seam"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="relative w-full h-full overflow-hidden"
            >
              {/* 2x2 repeat shifted by half a tile: the four tile corners meet in the centre */}
              <div
                className="absolute"
                style={{ inset: '-50%', backgroundImage: `url(${currentImg})`, backgroundSize: '50% 50%', backgroundRepeat: 'repeat' }}
              />
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute left-1/2 top-0 bottom-0 border-l border-dashed border-white/70 mix-blend-difference" />
                <div className="absolute top-1/2 left-0 right-0 border-t border-dashed border-white/70 mix-blend-difference" />
              </div>
              <div className="absolute bottom-4 left-4 right-4 text-[11px] text-white/90 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
                Tile edges moved to the dashed lines. A seamless tile shows no break there
                {status?.seam_score != null && ` · measured seam score ${status.seam_score.toFixed(2)} (≈1.0 is seamless)`}
              </div>
            </motion.div>
          )}

          {viewMode === 'fabric3d' && (
            <motion.div
              key="fabric3d"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full relative flex flex-col justify-between p-4 bg-gradient-to-br from-slate-900 to-slate-950 overflow-hidden"
            >
              <Suspense fallback={<div className="absolute inset-0 grid place-items-center text-xs text-slate-400">Loading 3D view...</div>}>
                <Fabric3D imageUrl={currentImg} kind={mockupType} />
              </Suspense>

              {/* Mockup switcher badge */}
              <div className="relative z-10 flex items-center justify-between">
                <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-900/80 text-white backdrop-blur-md border border-white/10">
                  3D preview · drag to rotate
                </span>
                <div className="flex gap-1 bg-slate-900/80 backdrop-blur-md p-1 rounded-xl border border-white/10">
                  {(['drape', 'saree', 'kurta', 'cushion', 'table'] as MockupType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setMockupType(type)}
                      className={`text-[10px] px-2 py-0.5 rounded-lg capitalize font-semibold transition-all ${
                        mockupType === type ? 'bg-primary-500 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative z-10 text-[11px] text-white/80 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 w-fit">
                Tile repeated across the garment: any seam would show as a line
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Loading Overlay */}
        {loading && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm grid place-items-center text-white z-20">
            <div className="text-center space-y-3">
              <div className="h-10 w-10 border-3 border-primary-400/30 border-t-primary-400 rounded-full animate-spin mx-auto" />
              <p className="text-sm font-bold animate-pulse">{working}</p>
              <p className="text-xs text-slate-400">{workingDetail}</p>
            </div>
          </div>
        )}
      </div>

      {/* Model Output & Diagnostics Metadata Card */}
      <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${loading ? 'bg-amber-500 animate-ping' : 'bg-emerald-500'}`} />
            {stateLabel}
          </span>
          <span className={`text-[11px] font-mono ${seamOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary-600 dark:text-primary-400'}`} title="Wrap-around edge step / interior pixel step. 1.0 = invisible seam.">
            {isResult && status?.seam_score != null ? `Seam score: ${status.seam_score.toFixed(2)}` : 'Seam score: n/a'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] border-t border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-400">
          <div>
            <span className="text-slate-400 block text-[10px]">Model</span>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 break-all">{isResult ? status?.model_used : '—'}</span>
          </div>
          <div
            title={
              !isResult
                ? undefined
                : seedRecreates(status)
                  ? 'The same prompt, settings and seed recreate this design exactly.'
                  : isCloudDesign(status)
                    ? 'FLUX on Cloudflare takes no seed, so this design cannot be recreated from a number.'
                    : 'Made from another design (HD or colourway), so no seed can recreate it.'
            }
          >
            <span className="text-slate-400 block text-[10px]">Seed</span>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              {!isResult ? '—' : seedRecreates(status) ? status?.seed : isCloudDesign(status) ? 'n/a (cloud)' : 'n/a (derived)'}
            </span>
          </div>
          <div title="Prompt match judged by an independent CLIP ViT-B/32 model. ~30+ is a good match.">
            <span className="text-slate-400 block text-[10px]">CLIP prompt match</span>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              {isResult && status?.clip_score != null ? status.clip_score.toFixed(1) : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Generation time</span>
            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              {isResult && status?.gen_time_ms != null ? `${(status.gen_time_ms / 1000).toFixed(1)}s (${status.device?.toUpperCase()})` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Export & Actions Suite */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadImage('png')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold shadow-md hover:opacity-90 transition-all"
          >
            <ArrowDownTrayIcon className="h-4 w-4" /> Download PNG
          </button>
          <button
            type="button"
            onClick={() => downloadImage('jpg')}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
          >
            JPG
          </button>
        </div>

        <button
          type="button"
          onClick={exportCADPackage}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-50 dark:bg-primary-950/60 border border-primary-200 dark:border-primary-800 text-primary-700 dark:text-primary-300 text-xs font-bold hover:bg-primary-100 dark:hover:bg-primary-900/60 transition-all"
        >
          <ClipboardDocumentIcon className="h-4 w-4" /> Export Spec Sheet
        </button>
      </div>
    </div>
  );
}
