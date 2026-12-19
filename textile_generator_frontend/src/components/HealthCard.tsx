import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { getHealth, getStats } from '../services/api';
import type { ApiHealth, ModelStats } from '../types';

export function HealthCard() {
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [stats, setStats] = useState<ModelStats[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    getHealth().then(setHealth).catch(() => setError(true));
    getStats().then(setStats).catch(() => undefined);
  }, []);

  const diffusion = health?.backend === 'diffusion';
  const cloud = health?.backend === 'cloudflare';
  const model = stats.find((s) => s.model !== 'procedural (non-ML fallback)') ?? stats[0];
  const chip = 'px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.1 }}
      className="card-surface rounded-2xl p-4 text-sm text-slate-700 dark:text-slate-200 flex flex-wrap gap-3 items-center justify-between"
    >
      <div className="flex items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full ${error ? 'bg-amber-500' : 'bg-emerald-500'}`} />
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">Model status</p>
          <p className="text-slate-500 dark:text-slate-300">
            {error
              ? 'API unreachable'
              : !health
                ? 'Checking...'
                : cloud
                  ? `${health.model_id?.split('/').pop()} on Cloudflare GPUs · seam repair${health.model_loaded ? '' : ' · not configured'}`
                  : diffusion
                  ? `${health.model_id} · ${health.model_loaded ? `loaded on ${health.device.toUpperCase()}` : 'loads on first generation'}`
                  : 'Lite demo: this free server has no room for the AI model, so a fast non-AI renderer draws the style in your colours (the prompt is not used). The AI model runs on the full deployment or locally.'}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-300">
        <span className={chip}>Generated: {stats.reduce((n, s) => n + s.count, 0)}</span>
        {model?.avg_seam_score != null && <span className={chip}>Avg seam score: {model.avg_seam_score.toFixed(2)}</span>}
        {model && <span className={chip}>Avg time: {(model.avg_time_ms / 1000).toFixed(1)}s</span>}
      </div>
    </motion.div>
  );
}
