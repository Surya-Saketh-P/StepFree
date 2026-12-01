import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { MtaRawEquipment, MtaRawOutage } from '@/types';

describe('recorded MTA fixtures', () => {
  const fixturesDir = path.resolve(process.cwd(), 'src/data/fixtures');

  it('contains recorded outages, equipments, stations CSV, and GTFS zip', () => {
    expect(fs.existsSync(path.join(fixturesDir, 'nyct_ene.json'))).toBe(true);
    expect(fs.existsSync(path.join(fixturesDir, 'nyct_ene_equipments.json'))).toBe(true);
    expect(fs.existsSync(path.join(fixturesDir, 'MTA_Subway_Stations.csv'))).toBe(true);
    expect(fs.existsSync(path.join(fixturesDir, 'gtfs_subway.zip'))).toBe(true);
  });

  it('matches reconciled MTA equipment and outage payload schemas', () => {
    const equipments = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, 'nyct_ene_equipments.json'), 'utf8'),
    ) as MtaRawEquipment[];
    const outages = JSON.parse(
      fs.readFileSync(path.join(fixturesDir, 'nyct_ene.json'), 'utf8'),
    ) as MtaRawOutage[];

    expect(equipments.length).toBeGreaterThan(100);
    expect(outages.length).toBeGreaterThan(0);

    const firstEq = equipments[0];
    expect(firstEq).toBeDefined();
    expect(typeof firstEq?.equipmentno).toBe('string');
    expect(['EL', 'ES']).toContain(firstEq?.equipmenttype);
    expect(['Y', 'N']).toContain(firstEq?.ADA);
    expect(typeof firstEq?.elevatorsgtfsstopid).toBe('string');
    expect(typeof firstEq?.stationcomplexid).toBe('string');

    const firstOutage = outages[0];
    expect(firstOutage).toBeDefined();
    expect(typeof firstOutage?.equipment).toBe('string');
    expect(typeof firstOutage?.outagedate).toBe('string');
    expect(['Y', 'N']).toContain(firstOutage?.isupcomingoutage);
  });
});
