import type {
  Equipment,
  MtaRawEquipment,
  MtaRawOutage,
  Outage,
  Source,
} from '@/types';

function parseLineTokens(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\/,\s]+/)
    .map((token) => token.trim().toUpperCase())
    .filter((token) => token.length > 0 && token !== 'LIRR' && token !== 'SIR');
}

function parseGtfsStopIds(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\/,\s]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

export function normalizeEquipments(raw: MtaRawEquipment[]): Equipment[] {
  return raw.map((item) => {
    const id = String(item.equipmentno ?? '').trim();
    const gtfsStopIds = parseGtfsStopIds(item.elevatorsgtfsstopid);
    const servesFromElev = parseLineTokens(item.linesservedbyelevator);
    const servesFromTrain = parseLineTokens(item.trainno);
    const serves = servesFromElev.length > 0 ? servesFromElev : servesFromTrain;
    const type: 'EL' | 'ES' = item.equipmenttype === 'ES' ? 'ES' : 'EL';

    return {
      id,
      stationId: gtfsStopIds.length === 1 ? gtfsStopIds[0] : undefined,
      complexId: item.stationcomplexid?.trim() || undefined,
      gtfsStopIds,
      stationName: String(item.station ?? '').trim(),
      type,
      ada: String(item.ADA ?? '').toUpperCase() === 'Y',
      shortDescription: String(item.shortdescription || item.serving || 'Elevator').trim(),
      serving: item.serving?.trim() || undefined,
      serves,
      alternative: item.alternativeroute?.trim() || undefined,
      isActive: String(item.isactive ?? 'Y').toUpperCase() !== 'N',
      isThirdParty: id.toUpperCase().includes('X') || String(item.nonNYCT ?? '').toUpperCase() === 'Y',
    };
  });
}

export function normalizeOutages(
  raw: MtaRawOutage[],
  equipments: Equipment[],
  source: Source = 'mta',
): Outage[] {
  const equipmentById = new Map<string, Equipment>();
  for (const eq of equipments) {
    equipmentById.set(eq.id, eq);
  }

  const outages: Outage[] = [];
  for (const item of raw) {
    const isUpcoming = String(item.isupcomingoutage ?? 'N').toUpperCase() === 'Y';
    if (isUpcoming) continue;

    const equipmentId = String(item.equipment ?? '').trim();
    if (!equipmentId) continue;

    // Join against equipment feed; if an outage references an unknown equipment ID we still preserve it
    // so downstream matching/reporting remains transparent.
    const joined = equipmentById.get(equipmentId);
    if (joined && !joined.isActive) continue;

    outages.push({
      equipmentId,
      reason: item.reason?.trim() || undefined,
      since: item.outagedate?.trim() || undefined,
      estimatedReturn: item.estimatedreturntoservice?.trim() || undefined,
      source,
      isUpcoming: false,
      isMaintenance: String(item.ismaintenanceoutage ?? 'N').toUpperCase() === 'Y',
    });
  }

  return outages;
}
