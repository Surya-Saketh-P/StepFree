import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { Leg } from '@/types';
import { LineBullet } from './LineBullet';
import { COLORS, SPACING, TYPOGRAPHY } from './theme';

interface LegRowProps {
  leg: Leg;
  isAffected?: boolean;
}

export function LegRow({ leg, isAffected = false }: LegRowProps) {
  const fromLabel = leg.fromName ?? leg.from;
  const toLabel = leg.toName ?? leg.to;
  const roundedMin = Math.max(1, Math.round(leg.minutes));

  return (
    <View
      accessible
      style={[
        styles.row,
        isAffected && styles.affectedRow,
        leg.requiresAssistance && styles.assistanceRow,
      ]}
    >
      <View style={styles.iconCol}>
        {leg.kind === 'ride' && leg.route ? (
          <LineBullet routeId={leg.route} size="sm" />
        ) : leg.kind === 'transfer' ? (
          <Ionicons name="swap-horizontal" size={20} color={COLORS.primary} />
        ) : (
          <Ionicons name="walk" size={20} color={COLORS.primary} />
        )}
      </View>

      <View style={styles.content}>
        {leg.kind === 'walk' && (
          <Text style={styles.mainText}>
            Walk {roundedMin} min{leg.estimated ? ' (estimated)' : ''} from {fromLabel} to{' '}
            {toLabel}
          </Text>
        )}
        {leg.kind === 'ride' && (
          <>
            <Text style={styles.mainText}>
              Ride {leg.route} from {fromLabel} to {toLabel} ({roundedMin} min)
            </Text>
            {leg.stopsPassed && leg.stopsPassed.length > 0 && (
              <Text style={styles.subText}>
                Passes {leg.stopsPassed.length} stop{leg.stopsPassed.length === 1 ? '' : 's'}:{' '}
                {leg.stopsPassed.join(', ')}
              </Text>
            )}
          </>
        )}
        {leg.kind === 'transfer' && (
          <Text style={styles.mainText}>
            Transfer at {fromLabel} ({roundedMin} min)
          </Text>
        )}

        {isAffected && (
          <Text style={styles.affectedText}>Elevator out at watched stop on this leg</Text>
        )}
        {leg.requiresAssistance && (
          <Text style={styles.affectedText}>Requires staff assistance (not step-free)</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: 8,
  },
  affectedRow: {
    backgroundColor: COLORS.outBg,
    borderWidth: 1,
    borderColor: COLORS.out,
  },
  assistanceRow: {
    backgroundColor: COLORS.unverifiedBg,
    borderWidth: 1,
    borderColor: COLORS.unverified,
  },
  iconCol: {
    width: 30,
    alignItems: 'center',
    paddingTop: 2,
  },
  content: {
    flex: 1,
    gap: 2,
  },
  mainText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.text,
    fontWeight: '600',
  },
  subText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  affectedText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.out,
    fontWeight: '700',
  },
});
