import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';

export const MTA_ENDPOINTS = {
  outages: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json',
  equipments:
    'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json',
  gtfsSubwayZip: 'https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip',
  stationsCsv: 'https://data.ny.gov/api/views/39hk-dx4f/rows.csv?accessType=DOWNLOAD',
} as const;

const FIXTURES_DIR = path.resolve(process.cwd(), 'src/data/fixtures');

interface FetchAttemptResult {
  url: string;
  ok: boolean;
  status: number;
  usedApiKey: boolean;
  contentType: string | null;
  buffer: Buffer;
}

async function fetchWithOptionalKey(url: string): Promise<FetchAttemptResult> {
  const firstResp = await fetch(url);
  const firstBuf = Buffer.from(await firstResp.arrayBuffer());
  const apiKey = process.env.EXPO_PUBLIC_MTA_API_KEY?.trim();

  if (firstResp.ok || !apiKey) {
    return {
      url,
      ok: firstResp.ok,
      status: firstResp.status,
      usedApiKey: false,
      contentType: firstResp.headers.get('content-type'),
      buffer: firstBuf,
    };
  }

  const secondResp = await fetch(url, {
    headers: { 'x-api-key': apiKey },
  });
  const secondBuf = Buffer.from(await secondResp.arrayBuffer());
  return {
    url,
    ok: secondResp.ok,
    status: secondResp.status,
    usedApiKey: true,
    contentType: secondResp.headers.get('content-type'),
    buffer: secondBuf,
  };
}

async function main() {
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
  const recordedAt = new Date().toISOString();
  const report: Record<string, unknown> = { recordedAt, endpoints: {} };

  // 1. Current elevator/escalator outages JSON
  console.log(`Fetching outages: ${MTA_ENDPOINTS.outages}`);
  const outagesRes = await fetchWithOptionalKey(MTA_ENDPOINTS.outages);
  if (!outagesRes.ok) {
    throw new Error(`Failed outages fetch (${outagesRes.status})`);
  }
  const outagesJson = JSON.parse(outagesRes.buffer.toString('utf8')) as unknown[];
  await fs.writeFile(
    path.join(FIXTURES_DIR, 'nyct_ene.json'),
    JSON.stringify(outagesJson, null, 2),
    'utf8',
  );
  console.log(
    `Saved nyct_ene.json (${outagesJson.length} records, auth=${outagesRes.usedApiKey ? 'x-api-key' : 'none'})`,
  );

  // 2. Elevator/escalator equipment list JSON
  console.log(`Fetching equipments: ${MTA_ENDPOINTS.equipments}`);
  const equipRes = await fetchWithOptionalKey(MTA_ENDPOINTS.equipments);
  if (!equipRes.ok) {
    throw new Error(`Failed equipments fetch (${equipRes.status})`);
  }
  const equipJson = JSON.parse(equipRes.buffer.toString('utf8')) as unknown[];
  await fs.writeFile(
    path.join(FIXTURES_DIR, 'nyct_ene_equipments.json'),
    JSON.stringify(equipJson, null, 2),
    'utf8',
  );
  console.log(
    `Saved nyct_ene_equipments.json (${equipJson.length} records, auth=${equipRes.usedApiKey ? 'x-api-key' : 'none'})`,
  );

  // 3. MTA Subway Stations CSV (with ADA & Complex ID)
  console.log(`Fetching stations CSV: ${MTA_ENDPOINTS.stationsCsv}`);
  const stationsRes = await fetchWithOptionalKey(MTA_ENDPOINTS.stationsCsv);
  if (!stationsRes.ok) {
    throw new Error(`Failed stations CSV fetch (${stationsRes.status})`);
  }
  const stationsCsvText = stationsRes.buffer.toString('utf8');
  await fs.writeFile(path.join(FIXTURES_DIR, 'MTA_Subway_Stations.csv'), stationsCsvText, 'utf8');
  const csvLines = stationsCsvText.trim().split('\n');
  console.log(`Saved MTA_Subway_Stations.csv (${csvLines.length - 1} rows)`);

  // 4. Static GTFS Subway Zip + sample extracts
  console.log(`Fetching static GTFS zip: ${MTA_ENDPOINTS.gtfsSubwayZip}`);
  const gtfsRes = await fetchWithOptionalKey(MTA_ENDPOINTS.gtfsSubwayZip);
  if (!gtfsRes.ok) {
    throw new Error(`Failed GTFS zip fetch (${gtfsRes.status})`);
  }
  const gtfsZipPath = path.join(FIXTURES_DIR, 'gtfs_subway.zip');
  await fs.writeFile(gtfsZipPath, gtfsRes.buffer);
  const zip = new AdmZip(gtfsRes.buffer);
  const entries = zip.getEntries().map((e) => ({ name: e.entryName, size: e.header.size }));
  console.log(`Saved gtfs_subway.zip (${gtfsRes.buffer.length} bytes, ${entries.length} files)`);

  // Save small GTFS sample extracts for quick inspection and tests
  const gtfsSampleDir = path.join(FIXTURES_DIR, 'gtfs_samples');
  await fs.mkdir(gtfsSampleDir, { recursive: true });
  for (const filename of [
    'routes.txt',
    'stops.txt',
    'transfers.txt',
    'calendar.txt',
    'trips.txt',
    'stop_times.txt',
  ]) {
    const entry = zip.getEntry(filename);
    if (!entry) continue;
    const text = entry.getData().toString('utf8');
    const previewLines = text.split('\n').slice(0, 50).join('\n');
    await fs.writeFile(path.join(gtfsSampleDir, filename), previewLines, 'utf8');
  }

  report.endpoints = {
    outages: {
      url: MTA_ENDPOINTS.outages,
      status: outagesRes.status,
      usedApiKey: outagesRes.usedApiKey,
      count: outagesJson.length,
      sampleKeys: outagesJson[0] && typeof outagesJson[0] === 'object' ? Object.keys(outagesJson[0]) : [],
    },
    equipments: {
      url: MTA_ENDPOINTS.equipments,
      status: equipRes.status,
      usedApiKey: equipRes.usedApiKey,
      count: equipJson.length,
      sampleKeys: equipJson[0] && typeof equipJson[0] === 'object' ? Object.keys(equipJson[0]) : [],
    },
    stationsCsv: {
      url: MTA_ENDPOINTS.stationsCsv,
      status: stationsRes.status,
      rows: csvLines.length - 1,
      header: csvLines[0],
    },
    gtfsSubwayZip: {
      url: MTA_ENDPOINTS.gtfsSubwayZip,
      status: gtfsRes.status,
      bytes: gtfsRes.buffer.length,
      files: entries,
    },
  };

  await fs.writeFile(
    path.join(FIXTURES_DIR, 'recon-report.json'),
    JSON.stringify(report, null, 2),
    'utf8',
  );
  console.log('Recon complete. Saved src/data/fixtures/recon-report.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
