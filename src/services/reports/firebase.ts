import { useStepFreeStore } from '@/state/store';
import type { CommunityReport, CommunityReportType } from '@/types';
import { LocalReportsStore } from './local';
import {
  assertWithinRateLimit,
  filterActiveReports,
  isFirebaseConfigured,
  type ReportsStore,
  type SubmitReportInput,
} from './store';

interface FirestoreDocument {
  name?: string;
  fields?: {
    stationId?: { stringValue?: string };
    type?: { stringValue?: string };
    note?: { stringValue?: string };
    deviceId?: { stringValue?: string };
    createdAt?: { integerValue?: string };
  };
}

interface FirestoreListResponse {
  documents?: FirestoreDocument[];
}

function parseReportDoc(doc: FirestoreDocument): CommunityReport | null {
  const f = doc.fields;
  const stationId = f?.stationId?.stringValue;
  const type = f?.type?.stringValue as CommunityReportType | undefined;
  const deviceId = f?.deviceId?.stringValue;
  const createdAt = Number(f?.createdAt?.integerValue ?? 0);
  if (!stationId || !type || !deviceId || !createdAt) return null;
  const id = doc.name?.split('/').pop() ?? `fb-${createdAt}`;
  return {
    id,
    stationId,
    type,
    note: f?.note?.stringValue || undefined,
    deviceId,
    createdAt,
  };
}

/**
 * Firestore REST implementation that works in Expo Go without native Firebase SDKs.
 * Activates only when EXPO_PUBLIC_FIREBASE_API_KEY and EXPO_PUBLIC_FIREBASE_PROJECT_ID exist.
 */
export class FirebaseReportsStore implements ReportsStore {
  readonly mode = 'firebase' as const;
  private listeners = new Set<(reports: CommunityReport[]) => void>();
  private apiKey: string;
  private projectId: string;

  constructor() {
    this.apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim() ?? '';
    this.projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? '';
  }

  private collectionUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/reports?key=${encodeURIComponent(this.apiKey)}`;
  }

  async list(stationId?: string): Promise<CommunityReport[]> {
    try {
      const resp = await fetch(`${this.collectionUrl()}&pageSize=200`);
      if (!resp.ok) throw new Error(`Firestore read failed (${resp.status})`);
      const data = (await resp.json()) as FirestoreListResponse;
      const parsed = (data.documents ?? [])
        .map(parseReportDoc)
        .filter((r): r is CommunityReport => r !== null);
      const active = filterActiveReports(parsed);
      useStepFreeStore.getState().setCommunityReports(active);
      return filterActiveReports(active, stationId);
    } catch {
      return filterActiveReports(useStepFreeStore.getState().localReports, stationId);
    }
  }

  async submit(input: SubmitReportInput): Promise<CommunityReport> {
    const nowMs = Date.now();
    const existing = useStepFreeStore.getState().localReports;
    assertWithinRateLimit(existing, input.deviceId, nowMs);

    const fields: Record<string, unknown> = {
      stationId: { stringValue: input.stationId },
      type: { stringValue: input.type },
      deviceId: { stringValue: input.deviceId },
      createdAt: { integerValue: String(nowMs) },
    };
    if (input.note?.trim()) {
      fields.note = { stringValue: input.note.trim() };
    }

    const resp = await fetch(this.collectionUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!resp.ok) {
      throw new Error(`Unable to submit shared report (${resp.status}).`);
    }
    const createdDoc = (await resp.json()) as FirestoreDocument;
    const report: CommunityReport = parseReportDoc(createdDoc) ?? {
      id: `fb-${nowMs}`,
      stationId: input.stationId,
      type: input.type,
      note: input.note?.trim() || undefined,
      deviceId: input.deviceId,
      createdAt: nowMs,
    };

    const next = filterActiveReports([report, ...existing], undefined, nowMs);
    useStepFreeStore.getState().setCommunityReports(next);
    for (const cb of this.listeners) cb(next);
    return report;
  }

  subscribe(cb: (reports: CommunityReport[]) => void): () => void {
    this.listeners.add(cb);
    void this.list().then((items) => cb(items));
    const interval = setInterval(() => {
      void this.list().then((items) => cb(items));
    }, 30_000);
    return () => {
      this.listeners.delete(cb);
      clearInterval(interval);
    };
  }
}

let singletonStore: ReportsStore | null = null;

export function getReportsStore(): ReportsStore {
  if (singletonStore) return singletonStore;
  singletonStore = isFirebaseConfigured() ? new FirebaseReportsStore() : new LocalReportsStore();
  return singletonStore;
}
