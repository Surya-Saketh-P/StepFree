import fixtureEquipmentsRaw from '@/data/fixtures/nyct_ene_equipments.json';
import fixtureOutagesRaw from '@/data/fixtures/nyct_ene.json';
import { normalizeEquipments, normalizeOutages } from './normalize';
import type { Equipment, MtaRawEquipment, MtaRawOutage, Outage } from '@/types';

export const MTA_FEED_URLS = {
  outages: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json',
  equipments:
    'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json',
} as const;

export interface FetchFeedsResult {
  equipments: Equipment[];
  outages: Outage[];
  mode: 'live' | 'fixture';
  fetchedAt: number;
  replayedFixtureEquipmentId?: string;
}

let fixtureLoopCounter = 0;

export function isFixtureModeEnabled(): boolean {
  return process.env.EXPO_PUBLIC_FIXTURE_MODE === 'true';
}

export function resetFixtureLoopForTest(): void {
  fixtureLoopCounter = 0;
}

async function fetchJsonWithOptionalKey<T>(url: string): Promise<T> {
  const apiKey = process.env.EXPO_PUBLIC_MTA_API_KEY?.trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }
  const resp = await fetch(url, { headers });
  if (!resp.ok) {
    throw new Error(`MTA feed request failed (${resp.status}) for ${url}`);
  }
  return (await resp.json()) as T;
}

export function loadFixtureFeeds(tick?: number): FetchFeedsResult {
  const rawEq = fixtureEquipmentsRaw as MtaRawEquipment[];
  const rawOut = fixtureOutagesRaw as MtaRawOutage[];
  const equipments = normalizeEquipments(rawEq);

  const currentTick = tick ?? fixtureLoopCounter++;
  // Replay one recorded upcoming outage (EL307 at Atlantic Av-Barclays Ctr) on odd ticks
  // so Fixture Mode demonstrates live status transitions offline.
  const loopEquipmentId = 'EL307';
  const modifiedRawOut = rawOut.map((item) => {
    if (currentTick % 2 === 1 && item.equipment === loopEquipmentId) {
      return {
        ...item,
        isupcomingoutage: 'N',
        reason: `${item.reason || 'Maintenance'} (Fixture replay)`,
      };
    }
    return item;
  });

  const outages = normalizeOutages(modifiedRawOut, equipments, 'fixture');
  return {
    equipments,
    outages,
    mode: 'fixture',
    fetchedAt: Date.now(),
    replayedFixtureEquipmentId: currentTick % 2 === 1 ? loopEquipmentId : undefined,
  };
}

export async function fetchMtaFeeds(options?: { forceFixture?: boolean; tick?: number }): Promise<FetchFeedsResult> {
  if (options?.forceFixture || isFixtureModeEnabled()) {
    return loadFixtureFeeds(options?.tick);
  }

  const [rawEq, rawOut] = await Promise.all([
    fetchJsonWithOptionalKey<MtaRawEquipment[]>(MTA_FEED_URLS.equipments),
    fetchJsonWithOptionalKey<MtaRawOutage[]>(MTA_FEED_URLS.outages),
  ]);

  const equipments = normalizeEquipments(rawEq);
  const outages = normalizeOutages(rawOut, equipments, 'mta');

  return {
    equipments,
    outages,
    mode: 'live',
    fetchedAt: Date.now(),
  };
}
