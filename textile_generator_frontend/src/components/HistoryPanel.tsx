import { useEffect, useState, useCallback } from 'react';
import { getHistory } from '../services/api';
import type { GenerationStatus } from '../types';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';

interface HistoryPanelProps {
  generationStatus?: GenerationStatus | null;
}

export function HistoryPanel({ generationStatus }: HistoryPanelProps) {
  const [items, setItems] = useState<GenerationStatus[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchHistory = useCallback(() => {
    setLoading(true);
    getHistory(10, 0)
      .then(setItems)
      .catch(() => toast.error('Unable to load history'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    if (generationStatus?.status === 'completed') {
      const timer = setTimeout(() => {
        fetchHistory();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [generationStatus, fetchHistory]);

  return (
    <div className="card-surface rounded-2xl p-5 text-sm text-slate-700 dark:text-slate-300 space-y-4" id="history">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-primary-600">History</p>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100">Recent generations</p>
        </div>
        <span className="text-xs text-slate-500">Last 10</span>
      </div>
      {loading && <p className="text-slate-500">Loading...</p>}
      {!loading && items.length === 0 && <p className="text-slate-500">No items yet.</p>}
      <div className="space-y-3">
        {items.map((item) => (
          <motion.div key={item.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2">
            <div className="flex items-center gap-3 min-w-0">
              {item.image_url && <img src={item.image_url} alt="" className="h-10 w-10 rounded-lg object-cover shrink-0" loading="lazy" />}
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{item.prompt}</p>
                <p className="text-xs text-slate-500">
                  {item.style} · {item.status}
                  {item.seam_score != null && ` · seam ${item.seam_score.toFixed(2)}`}
                  {item.gen_time_ms != null && ` · ${(item.gen_time_ms / 1000).toFixed(1)}s`}
                </p>
              </div>
            </div>
            {item.image_url && (
              <a
                href={item.image_url}
                target="_blank"
                rel="noreferrer"
                className="text-primary-600 text-xs font-semibold"
              >
                View
              </a>
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
}
