import Constants from 'expo-constants';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH } from '@/routing/bundledGraph';
import { getReportsStore } from '@/services/reports/firebase';
import { useStepFreeStore } from '@/state/store';
import { BigButton } from '@/ui/BigButton';
import { DemoPanel } from '@/ui/DemoPanel';
import { COLORS, SPACING, TYPOGRAPHY } from '@/ui/theme';

const WHO_THIS_HELPS = ['Wheelchair', 'Stroller', 'Cane / Crutches', 'Luggage'] as const;

export default function SettingsScreen() {
  const demoModeEnabled = useStepFreeStore((s) => s.demoModeEnabled);
  const feedHealth = useStepFreeStore((s) => s.feedHealth);
  const unmatchedEquipments = useStepFreeStore((s) => s.unmatchedEquipments);
  const externalEquipmentCount = useStepFreeStore((s) => s.externalEquipmentCount);
  const activeTrip = useStepFreeStore((s) => s.activeTrip);
  const refreshFeeds = useStepFreeStore((s) => s.refreshFeeds);

  const reportsStore = useMemo(() => getReportsStore(), []);
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {demoModeEnabled && (
          <DemoPanel
            journey={activeTrip?.journey ?? null}
            currentLegIndex={activeTrip?.currentLegIndex ?? 0}
          />
        )}

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>
            Live Feed Health
          </Text>
          <Text style={styles.rowText}>
            Mode: {feedHealth.mode === 'fixture' ? 'Fixture Mode (offline replay)' : 'Live MTA feed'}
          </Text>
          <Text style={styles.rowText}>
            Last successful fetch:{' '}
            {feedHealth.lastSuccess
              ? new Date(feedHealth.lastSuccess).toLocaleTimeString()
              : 'Not yet fetched'}
          </Text>
          <Text style={styles.rowText}>
            Status: {feedHealth.stale ? 'Stale / Unverified' : 'Fresh'}
            {feedHealth.error ? ` (${feedHealth.error})` : ''}
          </Text>
          <Text style={styles.rowText}>
            Unmatched core equipment: {unmatchedEquipments.length} (external/non-ADA stations:{' '}
            {externalEquipmentCount})
          </Text>
          <Text style={styles.rowText}>
            Community reports backend:{' '}
            {reportsStore.mode === 'firebase' ? 'Firebase shared' : 'Local AsyncStorage'}
          </Text>
          <BigButton
            label="Refresh elevator feed"
            onPress={() => void refreshFeeds()}
            variant="secondary"
          />
        </View>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>
            Who StepFree NYC Helps
          </Text>
          <View style={styles.chipsRow}>
            {WHO_THIS_HELPS.map((label) => (
              <View key={label} style={styles.helpChip}>
                <Text style={styles.helpChipText}>{label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>
            Data Attributions & Limitations
          </Text>
          <Text style={styles.bodyText}>
            Powered by MTA static GTFS, MTA NYCT Elevator & Escalator Equipment/Outage feeds, NY
            State Open Data MTA Subway Stations, and OpenStreetMap / CARTO map & routing services.
            StepFree NYC is an independent project and is not affiliated with, licensed, or
            endorsed by the MTA.
          </Text>
          <Text style={styles.bodyText}>
            Known simplifications: transfers between two accessible stations in the same station
            complex are assumed step-free; walking legs end at station centre coordinates rather than
            individual street elevator entrances.
          </Text>
        </View>

        <View style={styles.disclaimerCard} accessibilityRole="alert">
          <Text style={styles.disclaimerTitle}>Safety Disclaimer</Text>
          <Text style={styles.disclaimerText}>
            Decision support only. Information may be incomplete. Check with station staff or the
            MTA for critical journeys.
          </Text>
        </View>

        <Text style={styles.versionText}>
          StepFree NYC v{appVersion} · Graph built {BUNDLED_GRAPH.generatedAt}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: SPACING.md,
    gap: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  heading: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    color: COLORS.primary,
  },
  rowText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.text,
  },
  bodyText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  helpChip: {
    backgroundColor: COLORS.accentBg,
    borderColor: COLORS.accent,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  helpChipText: {
    color: COLORS.primary,
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
  },
  disclaimerCard: {
    backgroundColor: COLORS.unverifiedBg,
    borderColor: COLORS.unverified,
    borderWidth: 1,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  disclaimerTitle: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '800',
    color: COLORS.unverified,
  },
  disclaimerText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.text,
    fontWeight: '600',
  },
  versionText: {
    fontSize: 15,
    color: COLORS.muted,
    textAlign: 'center',
    paddingVertical: SPACING.sm,
  },
});
