import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from './theme';

type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'danger';

interface BigButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  oversized?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const VARIANT_STYLES: Record<ButtonVariant, { bg: string; text: string; border: string }> = {
  primary: { bg: COLORS.primary, text: COLORS.white, border: COLORS.primary },
  secondary: { bg: COLORS.surface, text: COLORS.primary, border: COLORS.border },
  accent: { bg: COLORS.accent, text: COLORS.white, border: COLORS.accent },
  danger: { bg: COLORS.out, text: COLORS.white, border: COLORS.out },
};

export function BigButton({
  label,
  onPress,
  variant = 'primary',
  oversized = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  style,
}: BigButtonProps) {
  const palette = VARIANT_STYLES[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: oversized ? TOUCH_TARGET.oversized : TOUCH_TARGET.min,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.label,
          { color: palette.text, fontSize: oversized ? 18 : TYPOGRAPHY.bodyMin },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: '700',
    textAlign: 'center',
  },
});
