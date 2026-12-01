import { COMMUNITY_REPORT_EXPIRY_MS } from '@/feeds/status';
import type { CommunityReport, CommunityReportType } from '@/types';

export const MAX_REPORTS_PER_HOUR = 5;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export interface SubmitReportInput {
  stationId: string;
  type: CommunityReportType;
  note?: string;
  deviceId: string;
}

export interface ReportsStore {
  readonly mode: 'local' | 'firebase';
  list(stationId?: string): Promise<CommunityReport[]>;
  submit(report: SubmitReportInput): Promise<CommunityReport>;
  subscribe(cb: (reports: CommunityReport[]) => void): () => void;
}

export function filterActiveReports(
  reports: CommunityReport[],
  stationId?: string,
  nowMs: number = Date.now(),
): CommunityReport[] {
  return reports
    .filter((r) => nowMs - r.createdAt <= COMMUNITY_REPORT_EXPIRY_MS)
    .filter((r) => !stationId || r.stationId === stationId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function assertWithinRateLimit(
  existingReports: CommunityReport[],
  deviceId: string,
  nowMs: number = Date.now(),
): void {
  const recentCount = existingReports.filter(
    (r) => r.deviceId === deviceId && nowMs - r.createdAt <= RATE_LIMIT_WINDOW_MS,
  ).length;
  if (recentCount >= MAX_REPORTS_PER_HOUR) {
    throw new Error('Limit reached: maximum 5 reports per hour.');
  }
}

export function isFirebaseConfigured(): boolean {
  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  return Boolean(apiKey && projectId);
}
