import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { FeedHealth, Journey } from '@/types';
import { BigButton } from './BigButton';
import { formatRouteCardSentence } from './format';
import { LegRow } from './LegRow';
import { LineBullet } from './LineBullet';
import { StatusChip } from './StatusChip';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from './theme';

interface RouteCardProps {
  journey: Journey;
  selected: boolean;
  expanded: boolean;
  feedHealth: FeedHealth;
  nowMs?: number;
  onSelect: () => void;
  onStartTrip?: () => void;
}

export function RouteCard({
  journey,
  selected,
  expanded,
  feedHealth,
  nowMs,
  onSelect,
  onStartTrip,
}: RouteCardProps) {
  const effectiveNow = nowMs ?? feedHealth.lastSuccess ?? 0;
  const rideRoutes = journey.legs
    .filter((l) => l.kind === 'ride' && l.route)
    .map((l) => l.route!);
  const cardStatus = journey.requiresAssistance
    ? 'out'
    : journey.unverified
      ? 'unverified'
      : 'in-service';
  const hasSimulatedNote = journey.notes.some((n) => n.source === 'simulated');

  const transferText =
    journey.transfers === 1 ? '1 transfer' : `${journey.transfers} transfers`;
  const statusSummary = journey.requiresAssistance
    ? 'not step-free — requires assistance'
    : journey.unverified
      ? 'some elevator status unverified'
      : 'all elevators in service';
  const tagPrefix = journey.tags.length > 0 ? `${journey.tags.join(' · ')} · ` : '';

  const ageSec =
    feedHealth.lastSuccess !== null
      ? Math.max(0, Math.round((effectiveNow - feedHealth.lastSuccess) / 1000))
      : null;
  const confidenceFooter = journey.unverified
    ? 'Unverified · live elevator status incomplete or outdated'
    : ageSec !== null
      ? `${feedHealth.mode === 'fixture' ? 'Fixture' : 'Live'} · updated ${ageSec} s ago`
      : 'Checking live elevator feed';

  const singleSentenceLabel = formatRouteCardSentence(journey);

  return (
    <View style={[styles.card, selected && styles.selectedCard]}>
      <Pressable
        onPress={onSelect}
        accessibilityRole="button"
        accessibilityLabel={singleSentenceLabel}
        accessibilityState={{ selected, expanded }}
        style={styles.headerPressable}
      >
        <View style={styles.topRow}>
          <Text style={styles.duration}>{journey.totalMinutes} min</Text>
          <View style={styles.bullets}>
            {rideRoutes.map((routeId, idx) => (
              <LineBullet key={`${routeId}-${idx}`} routeId={routeId} size="sm" />
            ))}
          </View>
          <StatusChip status={cardStatus} simulated={hasSimulatedNote} />
        </View>

        <Text style={styles.summaryLine}>
          {tagPrefix}
          {transferText} · {statusSummary}
        </Text>

        {journey.notes.length > 0 && !journey.requiresAssistance && (
          <View style={styles.noteBox}>
            <Text style={styles.framingLine}>This avoids a locked station</Text>
            {journey.notes.map((note, idx) => (
              <Text key={`${note.stationId ?? 'note'}-${idx}`} style={styles.noteText}>
                {note.source === 'simulated' ? '[SIMULATED] ' : ''}
                {note.text}
              </Text>
            ))}
          </View>
        )}

        <Text style={styles.confidenceFooter}>{confidenceFooter}</Text>
      </Pressable>

      {expanded && (
        <View style={styles.legsContainer}>
          {journey.legs.map((leg, idx) => (
            <LegRow key={`${leg.kind}-${leg.from}-${leg.to}-${idx}`} leg={leg} />
          ))}
          {selected && !journey.requiresAssistance && onStartTrip && (
            <BigButton
              label="Start trip"
              onPress={onStartTrip}
              variant="primary"
              style={styles.startButton}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.background,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  selectedCard: {
    borderWidth: 2,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surface,
  },
  headerPressable: {
    minHeight: TOUCH_TARGET.min,
    gap: SPACING.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  duration: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    color: COLORS.primary,
  },
  bullets: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  summaryLine: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  noteBox: {
    backgroundColor: COLORS.accentBg,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.accent,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: 6,
    gap: 2,
    marginTop: 2,
  },
  framingLine: {
    fontSize: TYPOGRAPHY.caption,
    fontWeight: '700',
    color: COLORS.primary,
  },
  noteText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.text,
  },
  confidenceFooter: {
    fontSize: 15,
    color: COLORS.muted,
    marginTop: 2,
  },
  legsContainer: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
  startButton: {
    marginTop: SPACING.sm,
  },
});
