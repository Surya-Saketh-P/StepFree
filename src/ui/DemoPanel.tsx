import { StyleSheet, Text, View } from 'react-native';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { useStepFreeStore } from '@/state/store';
import type { Journey } from '@/types';
import { BigButton } from './BigButton';
import { COLORS, SPACING, TYPOGRAPHY } from './theme';

interface DemoPanelProps {
  journey?: Journey | null;
  currentLegIndex?: number;
}

export function pickDemoTargetStationId(
  journey?: Journey | null,
  currentLegIndex: number = 0,
): string | null {
  if (!journey) return null;
  const remaining = journey.legs.slice(Math.max(0, currentLegIndex));
  // Prefer a transfer station on remaining legs, else an alighting/boarding station
  const transferLeg = remaining.find(
    (l) => l.kind === 'transfer' && BUNDLED_GRAPH_INDEX.stationById.has(l.from),
  );
  if (transferLeg) return transferLeg.from;

  for (const leg of remaining) {
    if (leg.kind === 'ride') {
      if (BUNDLED_GRAPH_INDEX.stationById.has(leg.to)) return leg.to;
      if (BUNDLED_GRAPH_INDEX.stationById.has(leg.from)) return leg.from;
    }
  }
  return null;
}

export function DemoPanel({ journey, currentLegIndex = 0 }: DemoPanelProps) {
  const simulatedOutages = useStepFreeStore((s) => s.simulatedOutages);
  const simulateStationOutage = useStepFreeStore((s) => s.simulateStationOutage);
  const clearSimulatedOutages = useStepFreeStore((s) => s.clearSimulatedOutages);

  const targetStationId = pickDemoTargetStationId(journey, currentLegIndex) ?? 'R20';
  const targetStation = BUNDLED_GRAPH_INDEX.stationById.get(targetStationId);
  const targetName = targetStation?.name ?? '14 St-Union Sq';

  return (
    <View style={styles.panel} accessible accessibilityLabel="Demo Mode simulated outage controls">
      <View style={styles.header}>
        <Text style={styles.heading}>Demo Mode</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>SIMULATED</Text>
        </View>
      </View>
      <Text style={styles.caption}>
        Inject a labelled simulated outage to test live Trip Guard rerouting on demand.
      </Text>

      <BigButton
        label={`Simulate elevator outage at ${targetName}`}
        onPress={() => simulateStationOutage(targetStationId)}
        variant="danger"
      />

      {simulatedOutages.length > 0 && (
        <BigButton
          label="Clear simulated outages"
          onPress={clearSimulatedOutages}
          variant="secondary"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '800',
    color: COLORS.primary,
  },
  badge: {
    backgroundColor: COLORS.out,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
  },
  caption: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
});
