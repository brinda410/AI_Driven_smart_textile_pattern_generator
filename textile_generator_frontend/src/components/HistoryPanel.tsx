import { useEffect, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TrashIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { deleteGeneration, getHistory } from '../services/api';
import type { GenerationStatus } from '../types';
import { kindLabel } from '../utils/designInfo';

interface HistoryPanelProps {
  generationStatus?: GenerationStatus | null;
  onSelect?: (g: GenerationStatus) => void;
  onDeleted?: (id: number) => void;
}

const PAGE = 20;

/** `first` in the server's order (newest first), then the items of `rest` it does not already hold. */
function merge(first: GenerationStatus[], rest: GenerationStatus[]): GenerationStatus[] {
  const ids = new Set(first.map((g) => g.id));
  return [...first, ...rest.filter((g) => !ids.has(g.id))];
}

export function HistoryPanel({ generationStatus, onSelect, onDeleted }: HistoryPanelProps) {
  const [items, setItems] = useState<GenerationStatus[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Refresh the newest page, keeping any older pages already loaded
  const fetchHistory = useCallback(() => {
    getHistory(PAGE, 0)
      .then((page) => {
        setItems((prev) => merge(page.items, prev));
        setTotal(page.total);
      })
      .catch(() => toast.error('Unable to load history'))
      .finally(() => setLoading(false));
  }, []);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await getHistory(PAGE, items.length);
      setItems((prev) => merge(prev, page.items));
      setTotal(page.total);
    } catch {
      toast.error('Unable to load more history');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const finishedId = generationStatus?.status === 'completed' ? generationStatus.id : null;
  useEffect(() => {
    if (finishedId !== null) fetchHistory();
  }, [finishedId, fetchHistory]);

  const onDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await deleteGeneration(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      setTotal((t) => Math.max(0, t - 1));
      onDeleted?.(id);
      toast.success('Pattern deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  return (
    <div className="card-surface rounded-2xl p-5 text-sm text-slate-700 dark:text-slate-300 space-y-4" id="history">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-primary-600">History</p>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100">Your generations</p>
        </div>
        {total > 0 && (
          <span className="text-xs text-slate-500">{items.length >= total ? `All ${total}` : `${items.length} of ${total}`}</span>
        )}
      </div>
      {loading && <p className="text-slate-500">Loading...</p>}
      {!loading && items.length === 0 && <p className="text-slate-500">No items yet.</p>}
      <div className="space-y-3 max-h-[36rem] overflow-y-auto pr-1">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -24, height: 0, marginTop: 0, paddingTop: 0, paddingBottom: 0 }}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 overflow-hidden"
            >
              <div className="flex flex-1 items-center gap-3 min-w-0">
                {item.image_url && <img src={item.image_url} alt="" className="h-10 w-10 rounded-lg object-cover shrink-0" loading="lazy" />}
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{item.prompt}</p>
                  <p className="text-xs text-slate-500">
                    {kindLabel(item)} · {item.status}
                    {item.rating === 1 && ' · 👍'}
                    {item.rating === -1 && ' · 👎'}
                    {item.seam_score != null && ` · seam ${item.seam_score.toFixed(2)}`}
                    {item.gen_time_ms != null && ` · ${(item.gen_time_ms / 1000).toFixed(1)}s`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {confirmId === item.id ? (
                  <>
                    <span className="text-xs text-slate-500">Delete?</span>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      disabled={deletingId === item.id}
                      className="text-xs font-bold px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white disabled:opacity-60 transition-colors"
                    >
                      {deletingId === item.id ? 'Deleting...' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    {item.image_url && item.status === 'completed' && (
                      <button type="button" onClick={() => onSelect?.(item)} className="text-primary-600 text-xs font-semibold">
                        Open
                      </button>
                    )}
                    {item.status !== 'processing' && (
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        aria-label={`Delete "${item.prompt}"`}
                        title="Delete"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {items.length < total && (
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-2 text-xs font-semibold text-primary-600 hover:bg-primary-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {loadingMore ? 'Loading…' : `Load more (${total - items.length} older)`}
          </button>
        )}
      </div>
    </div>
  );
}
