import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import type { TaskStats } from '../../components/sidebar/Sidebar';
import type { BackendImageBatchProgress } from '../../utils/tauri-bridge';

export interface ActiveImageJobState {
  abortController: AbortController;
  textRequestIds: Set<string>;
  stopRequested: boolean;
}

interface UseImageGenerationJobsOptions {
  setIsGenerating: Dispatch<SetStateAction<boolean>>;
  setTaskStats: Dispatch<SetStateAction<TaskStats>>;
  cancelTextGeneration: (requestId: string) => Promise<unknown>;
}

export const useImageGenerationJobs = ({
  setIsGenerating,
  setTaskStats,
  cancelTextGeneration,
}: UseImageGenerationJobsOptions) => {
  const activeImageJobsRef = useRef<Map<string, ActiveImageJobState>>(new Map());
  const activeImageBatchProgressRef = useRef<Map<string, BackendImageBatchProgress>>(new Map());
  const activeImageGenerationCountRef = useRef(0);

  const refreshAggregatedImageTaskStats = useCallback(() => {
    const progressList = Array.from(activeImageBatchProgressRef.current.values());
    if (progressList.length === 0) return;
    const total = progressList.reduce((sum, item) => sum + item.total, 0);
    const completed = progressList.reduce((sum, item) => sum + item.completed, 0);
    const waiting = progressList.reduce((sum, item) => sum + (item.waiting ?? item.running), 0);
    const failed = progressList.reduce((sum, item) => sum + item.failed, 0);
    setTaskStats({
      total,
      completed,
      pending: Math.max(total - completed, 0),
      queued: waiting,
      waiting,
      failed,
    });
  }, [setTaskStats]);

  const removeActiveImageBatchProgress = useCallback((batchId: string) => {
    activeImageBatchProgressRef.current.delete(batchId);
    if (activeImageBatchProgressRef.current.size > 0) {
      refreshAggregatedImageTaskStats();
    }
  }, [refreshAggregatedImageTaskStats]);

  const beginImageGenerationJob = useCallback((batchId: string, abortController: AbortController) => {
    activeImageJobsRef.current.set(batchId, {
      abortController,
      textRequestIds: new Set(),
      stopRequested: false,
    });
    activeImageGenerationCountRef.current += 1;
    setIsGenerating(true);
  }, [setIsGenerating]);

  const finishImageGenerationJob = useCallback((batchId: string) => {
    activeImageJobsRef.current.delete(batchId);
    removeActiveImageBatchProgress(batchId);
    activeImageGenerationCountRef.current = Math.max(0, activeImageGenerationCountRef.current - 1);
    setIsGenerating(activeImageGenerationCountRef.current > 0);
  }, [removeActiveImageBatchProgress, setIsGenerating]);

  const cancelActiveTextRequestsForBatch = useCallback((batchId: string) => {
    const job = activeImageJobsRef.current.get(batchId);
    if (!job || job.textRequestIds.size === 0) return;
    job.textRequestIds.forEach(requestId => {
      void cancelTextGeneration(requestId).catch(error => {
        console.warn('⚠️ 取消批量文字任务失败:', requestId, error);
      });
    });
  }, [cancelTextGeneration]);

  return {
    activeImageBatchProgressRef,
    activeImageGenerationCountRef,
    activeImageJobsRef,
    beginImageGenerationJob,
    cancelActiveTextRequestsForBatch,
    finishImageGenerationJob,
    refreshAggregatedImageTaskStats,
    removeActiveImageBatchProgress,
  };
};
