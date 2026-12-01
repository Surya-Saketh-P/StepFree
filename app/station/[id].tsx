import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { getReportsStore } from '@/services/reports/firebase';
import { useStepFreeStore } from '@/state/store';
import { BigButton } from '@/ui/BigButton';
import { LineBullet } from '@/ui/LineBullet';
import { StatusChip } from '@/ui/StatusChip';
import { COLORS, SPACING, TYPOGRAPHY } from '@/ui/theme';
import type { CommunityReport, Equipment, StationStatus } from '@/types';

function reportTypeLabel(type: CommunityReport['type']): string {
  if (type === 'broken') return 'Broken';
  if (type === 'blocked') return 'Blocked';
  return 'Working again';
}

function sortEquipmentAdaFirst(items: Equipment[]): Equipment[] {
  return [...items].sort((a, b) => {
    const score = (e: Equipment) => (e.ada && e.type === 'EL' ? 0 : e.type === 'EL' ? 1 : 2);
    return score(a) - score(b) || a.shortDescription.localeCompare(b.shortDescription);
  });
}

export default function StationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const station = id ? BUNDLED_GRAPH_INDEX.stationById.get(id) : undefined;

  const stationStatuses = useStepFreeStore((s) => s.stationStatuses);
  const equipmentByStation = useStepFreeStore((s) => s.equipmentByStation);
  const activeOutagesByEquipment = useStepFreeStore((s) => s.activeOutagesByEquipment);
  const communityNotesByStation = useStepFreeStore((s) => s.communityNotesByStation);
  const feedHealth = useStepFreeStore((s) => s.feedHealth);
  const localReports = useStepFreeStore((s) => s.localReports);

  const [remoteReports, setRemoteReports] = useState<CommunityReport[]>([]);
  const reportsStore = useMemo(() => getReportsStore(), []);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void reportsStore.list(id).then((items) => {
      if (active) setRemoteReports(items);
    });
    const unsub = reportsStore.subscribe((all) => {
      if (active) setRemoteReports(all.filter((r) => r.stationId === id));
    });
    return () => {
      active = false;
      unsub();
    };
  }, [id, reportsStore]);

  const stationReports = useMemo(() => {
    const merged = reportsStore.mode === 'firebase' ? remoteReports : localReports.filter((r) => r.stationId === id);
    return [...merged].sort((a, b) => b.createdAt - a.createdAt);
  }, [id, localReports, remoteReports, reportsStore.mode]);

  if (!station) {
    return (
      <SafeAreaView style={styles.emptyWrap}>
        <Text style={styles.emptyText}>Station not found.</Text>
        <BigButton label="Back to map" onPress={() => router.replace('/')} />
      </SafeAreaView>
    );
  }

  const status = stationStatuses[station.id] ?? 'unverified';
  const equipments = sortEquipmentAdaFirst(equipmentByStation[station.id] ?? []);
  const communityNotes = communityNotesByStation[station.id] ?? [];
  const alternatives = Array.from(
    new Set(equipments.map((e) => e.alternative).filter((a): a is string => Boolean(a))),
  );

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerCard}>
          <Text accessibilityRole="header" style={styles.stationName}>
            {station.name}
          </Text>
          <View style={styles.badgesRow}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>Accessible station</Text>
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {feedHealth.mode === 'fixture' ? 'Fixture feed' : 'Live feed'}
              </Text>
            </View>
            <StatusChip status={status} />
          </View>
          <View style={styles.linesRow}>
            {station.routes.map((routeId) => (
              <LineBullet key={routeId} routeId={routeId} />
            ))}
          </View>
        </View>

        {communityNotes.length > 0 && (
          <View style={styles.communityNoteBox} accessibilityRole="alert">
            {communityNotes.map((note, idx) => (
              <Text key={idx} style={styles.communityNoteText}>
                {note}
              </Text>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Elevators & escalators ({equipments.length})
          </Text>
          {equipments.length === 0 ? (
            <Text style={styles.mutedText}>
              No equipment records matched for this station yet.
            </Text>
          ) : (
            equipments.map((eq) => {
              const outages = activeOutagesByEquipment[eq.id] ?? [];
              const activeOutage = outages[0];
              const eqStatus: StationStatus = activeOutage
                ? 'out'
                : status === 'unverified'
                  ? 'unverified'
                  : 'in-service';
              const isSim = activeOutage?.source === 'simulated';

              return (
                <View key={eq.id} style={styles.equipCard}>
                  <View style={styles.equipTop}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.equipDesc}>{eq.shortDescription}</Text>
                      <Text style={styles.equipMeta}>
                        {eq.id} · {eq.type === 'EL' ? 'Elevator' : 'Escalator'} ·{' '}
                        {eq.ada ? 'ADA accessible' : 'Non-ADA (does not block routing)'}
                      </Text>
                    </View>
                    <StatusChip status={eqStatus} simulated={isSim} />
                  </View>

                  {eq.serving && <Text style={styles.equipServing}>{eq.serving}</Text>}

                  {activeOutage && (
                    <View style={styles.outageBox}>
                      <Text style={styles.outageLine}>
                        Reason: {activeOutage.reason || 'Out of service'}
                        {activeOutage.since ? ` · Since ${activeOutage.since}` : ''}
                      </Text>
                      {activeOutage.estimatedReturn ? (
                        <Text style={styles.outageLine}>
                          {eq.isThirdParty
                            ? `Third-party default estimate back: ${activeOutage.estimatedReturn}`
                            : `Estimated return: ${activeOutage.estimatedReturn}`}
                        </Text>
                      ) : eq.isThirdParty ? (
                        <Text style={styles.outageLine}>
                          Maintained by third party; return times are estimates.
                        </Text>
                      ) : null}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>

        {alternatives.length > 0 && (
          <View style={styles.altCard}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              MTA travel alternative
            </Text>
            {alternatives.map((alt, i) => (
              <Text key={i} style={styles.altText}>
                {alt}
              </Text>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Community reports (last 6 hours · {stationReports.length})
          </Text>
          {stationReports.length === 0 ? (
            <Text style={styles.mutedText}>
              No recent community reports. Reports never disable routing on their own.
            </Text>
          ) : (
            stationReports.map((rep) => (
              <View key={rep.id} style={styles.reportRow}>
                <Text style={styles.reportType}>{reportTypeLabel(rep.type)}</Text>
                {rep.note && <Text style={styles.reportNote}>{rep.note}</Text>}
                <Text style={styles.reportTime}>
                  {new Date(rep.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.actions}>
          <BigButton
            label="Report an issue"
            onPress={() =>
              router.push({
                pathname: '/report',
                params: { stationId: station.id, defaultType: 'broken' },
              })
            }
            variant="danger"
            oversized
          />
          <BigButton
            label="Confirm working again"
            onPress={() =>
              router.push({
                pathname: '/report',
                params: { stationId: station.id, defaultType: 'working_again' },
              })
            }
            variant="secondary"
            oversized
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
  },
  content: {
    padding: SPACING.md,
    gap: SPACING.md,
  },
  headerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  stationName: {
    fontSize: TYPOGRAPHY.title,
    fontWeight: '800',
    color: COLORS.primary,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: COLORS.accentBg,
    borderRadius: 999,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  badgeText: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  linesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  communityNoteBox: {
    backgroundColor: COLORS.unverifiedBg,
    borderColor: COLORS.unverified,
    borderWidth: 1,
    borderRadius: 12,
    padding: SPACING.md,
    gap: 4,
  },
  communityNoteText: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.unverified,
  },
  section: {
    gap: SPACING.sm,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    color: COLORS.primary,
  },
  mutedText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
  },
  equipCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  equipTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  equipDesc: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  equipMeta: {
    fontSize: 15,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  equipServing: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  outageBox: {
    backgroundColor: COLORS.outBg,
    borderRadius: 8,
    padding: SPACING.sm,
    gap: 2,
    marginTop: 4,
  },
  outageLine: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.out,
    fontWeight: '700',
  },
  altCard: {
    backgroundColor: COLORS.surface,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
    borderRadius: 10,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  altText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.text,
  },
  reportRow: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: SPACING.md,
    gap: 4,
  },
  reportType: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  reportNote: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.text,
  },
  reportTime: {
    fontSize: 15,
    color: COLORS.muted,
  },
  actions: {
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
});
