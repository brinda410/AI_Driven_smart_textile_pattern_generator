import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getGenerationStatus, getStyles, startGeneration } from '../services/api';
import type { GenerationRequest, GenerationStatus, StyleOption } from '../types';
import { completionNotice } from '../utils/designInfo';

export function useGenerator() {
  const [styles, setStyles] = useState<StyleOption[]>([]);
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);

  useEffect(() => {
    getStyles().then(setStyles).catch(() => toast.error('Unable to load styles'));
  }, []);

  // Poll the job until the server reports it finished.
  useEffect(() => {
    if (pendingId === null) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const s = await getGenerationStatus(pendingId);
        if (!active) return;
        setStatus(s);
        if (s.status === 'completed') {
          const notice = completionNotice(s);
          if (notice.kind === 'warning') toast(notice.text, { icon: '⚠️', duration: 8000 });
          else toast.success(notice.text);
        }
        if (s.status === 'failed') toast.error(s.error_message || 'Generation failed');
        if (s.status !== 'processing') {
          setPendingId(null);
          return;
        }
      } catch {
        /* transient network error: keep polling */
      }
      if (active) timer = setTimeout(poll, 1500); // next poll only after this one answered
    };
    timer = setTimeout(poll, 1500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pendingId]);

  const generate = useCallback(async (payload: GenerationRequest) => {
    try {
      const s = await startGeneration(payload);
      setStatus(s);
      setPendingId(s.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Generation failed');
    }
  }, []);

  return {
    styles,
    status,
    loading: pendingId !== null,
    previewUrl: status?.status === 'completed' ? status.image_url ?? null : null,
    generate,
    show: setStatus, // load an existing generation (history item, colourway) into the preview
    track: (g: GenerationStatus) => {
      setStatus(g);
      setPendingId(g.id);
    },
  };
}
