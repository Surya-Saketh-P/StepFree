import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { StationStatus } from '@/types';
import { COLORS, SPACING, TYPOGRAPHY } from './theme';

interface StatusChipProps {
  status: StationStatus;
  compact?: boolean;
  simulated?: boolean;
}

const STATUS_META: Record<
  StationStatus,
  {
    color: string;
    bg: string;
    icon: 'checkmark-circle' | 'close-circle' | 'alert-circle';
    glyph: string;
    label: string;
  }
> = {
  'in-service': {
    color: COLORS.inService,
    bg: COLORS.inServiceBg,
    icon: 'checkmark-circle',
    glyph: 'OK',
    label: 'In service',
  },
  out: {
    color: COLORS.out,
    bg: COLORS.outBg,
    icon: 'close-circle',
    glyph: 'X',
    label: 'Out of service',
  },
  unverified: {
    color: COLORS.unverified,
    bg: COLORS.unverifiedBg,
    icon: 'alert-circle',
    glyph: '!',
    label: 'Unverified',
  },
};

export function StatusChip({ status, compact = false, simulated = false }: StatusChipProps) {
  const meta = STATUS_META[status];
  const a11yLabel = simulated ? `${meta.label}, simulated` : meta.label;

  return (
    <View
      accessible
      accessibilityLabel={a11yLabel}
      style={[
        styles.chip,
        { backgroundColor: meta.bg, borderColor: meta.color },
        compact && styles.compactChip,
      ]}
    >
      <Ionicons name={meta.icon} size={compact ? 14 : 16} color={meta.color} />
      <Text style={[styles.text, { color: meta.color }, compact && styles.compactText]}>
        {compact ? meta.glyph : meta.label}
      </Text>
      {simulated && (
        <View style={styles.simBadge}>
          <Text style={styles.simText}>SIMULATED</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  compactChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  text: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
  },
  compactText: {
    fontSize: 12,
  },
  simBadge: {
    backgroundColor: COLORS.out,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 2,
  },
  simText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
  },
});
