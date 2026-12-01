import { useStepFreeStore } from '@/state/store';
import type { CommunityReport } from '@/types';
import {
  assertWithinRateLimit,
  filterActiveReports,
  type ReportsStore,
  type SubmitReportInput,
} from './store';

export class LocalReportsStore implements ReportsStore {
  readonly mode = 'local' as const;
  private listeners = new Set<(reports: CommunityReport[]) => void>();

  async list(stationId?: string): Promise<CommunityReport[]> {
    const reports = useStepFreeStore.getState().localReports;
    return filterActiveReports(reports, stationId);
  }

  async submit(input: SubmitReportInput): Promise<CommunityReport> {
    const nowMs = Date.now();
    const existing = useStepFreeStore.getState().localReports;
    assertWithinRateLimit(existing, input.deviceId, nowMs);

    const report: CommunityReport = {
      id: `rep-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
      stationId: input.stationId,
      type: input.type,
      note: input.note?.trim() || undefined,
      deviceId: input.deviceId,
      createdAt: nowMs,
    };

    const next = filterActiveReports([report, ...existing], undefined, nowMs);
    useStepFreeStore.getState().setCommunityReports(next);
    for (const cb of this.listeners) {
      cb(next);
    }
    return report;
  }

  subscribe(cb: (reports: CommunityReport[]) => void): () => void {
    this.listeners.add(cb);
    const unsubStore = useStepFreeStore.subscribe((state, prev) => {
      if (state.localReports !== prev.localReports) {
        cb(filterActiveReports(state.localReports));
      }
    });
    return () => {
      this.listeners.delete(cb);
      unsubStore();
    };
  }
}
