import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { BigButton } from './BigButton';
import { COLORS, SPACING, TYPOGRAPHY } from './theme';

interface AlertBannerProps {
  title: string;
  subtitle?: string;
  simulated?: boolean;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  onDismiss?: () => void;
}

export function AlertBanner({
  title,
  subtitle,
  simulated = false,
  primaryActionLabel,
  onPrimaryAction,
  onDismiss,
}: AlertBannerProps) {
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={styles.banner}
    >
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <Ionicons name="alert-circle" size={22} color={COLORS.out} />
          <Text style={styles.title}>{title}</Text>
        </View>
        {simulated && (
          <View style={styles.simPill}>
            <Text style={styles.simText}>SIMULATED</Text>
          </View>
        )}
      </View>

      {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}

      <View style={styles.actions}>
        <BigButton
          label={primaryActionLabel}
          onPress={onPrimaryAction}
          variant="primary"
          oversized
          style={styles.primaryBtn}
        />
        {onDismiss && (
          <BigButton
            label="Dismiss"
            onPress={onDismiss}
            variant="secondary"
            style={styles.dismissBtn}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: COLORS.outBg,
    borderColor: COLORS.out,
    borderWidth: 2,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.xs,
    flex: 1,
  },
  title: {
    flex: 1,
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '800',
    color: COLORS.out,
  },
  simPill: {
    backgroundColor: COLORS.out,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  simText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.text,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  primaryBtn: {
    flex: 1,
    minWidth: 180,
  },
  dismissBtn: {
    minWidth: 100,
  },
});
