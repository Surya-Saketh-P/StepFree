import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { getReportsStore } from '@/services/reports/firebase';
import { useStepFreeStore } from '@/state/store';
import { BigButton } from '@/ui/BigButton';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '@/ui/theme';
import type { CommunityReportType } from '@/types';

const REPORT_OPTIONS: { type: CommunityReportType; label: string; desc: string }[] = [
  { type: 'broken', label: 'Broken', desc: 'Elevator is out of service or stuck' },
  { type: 'blocked', label: 'Blocked', desc: 'Path or door to elevator is blocked' },
  { type: 'working_again', label: 'Working again', desc: 'Elevator is running normally' },
];

export default function ReportSheetScreen() {
  const { stationId, defaultType } = useLocalSearchParams<{
    stationId: string;
    defaultType?: string;
  }>();
  const router = useRouter();
  const deviceId = useStepFreeStore((s) => s.deviceId);
  const station = stationId ? BUNDLED_GRAPH_INDEX.stationById.get(stationId) : undefined;
  const reportsStore = useMemo(() => getReportsStore(), []);

  const initialType: CommunityReportType =
    defaultType === 'working_again' || defaultType === 'blocked' ? defaultType : 'broken';
  const [selectedType, setSelectedType] = useState<CommunityReportType>(initialType);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async () => {
    if (!stationId) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await reportsStore.submit({
        stationId,
        type: selectedType,
        note,
        deviceId,
      });
      setSubmitting(false);
      setSubmitted(true);
      AccessibilityInfo.announceForAccessibility('Report submitted. Thank you.');
    } catch (err) {
      setSubmitting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit report.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          Report elevator status{station ? ` at ${station.name}` : ''}
        </Text>
        <Text style={styles.subtitle}>
          Community reports help other riders. Two broken reports mark a station unverified until MTA updates; reports never disable routing alone.
        </Text>

        <View style={styles.options}>
          {REPORT_OPTIONS.map((opt) => {
            const active = selectedType === opt.type;
            return (
              <Pressable
                key={opt.type}
                onPress={() => setSelectedType(opt.type)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${opt.label}: ${opt.desc}`}
                style={[styles.optionBtn, active && styles.optionBtnActive]}
              >
                <Text style={[styles.optionLabel, active && styles.optionLabelActive]}>
                  {opt.label}
                </Text>
                <Text style={[styles.optionDesc, active && styles.optionDescActive]}>
                  {opt.desc}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.noteWrap}>
          <Text style={styles.fieldLabel}>Optional note (e.g. which elevator or corner)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Optional details for fellow riders"
            placeholderTextColor={COLORS.muted}
            multiline
            style={styles.input}
            accessibilityLabel="Optional report note"
          />
        </View>

        {errorMsg && (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        {submitted ? (
          <View style={styles.successBox} accessibilityRole="alert">
            <Text style={styles.successText}>
              Report submitted ({reportsStore.mode === 'firebase' ? 'shared' : 'saved locally'}). Thank you!
            </Text>
            <BigButton label="Done" onPress={() => router.back()} variant="primary" oversized />
          </View>
        ) : (
          <BigButton
            label={submitting ? 'Submitting…' : 'Submit report'}
            onPress={() => void handleSubmit()}
            disabled={submitting}
            variant="primary"
            oversized
          />
        )}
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
  title: {
    fontSize: TYPOGRAPHY.title,
    fontWeight: '800',
    color: COLORS.primary,
  },
  subtitle: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
  },
  options: {
    gap: SPACING.sm,
  },
  optionBtn: {
    minHeight: TOUCH_TARGET.oversized + 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    justifyContent: 'center',
    gap: 2,
  },
  optionBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
  },
  optionLabel: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.primary,
  },
  optionLabelActive: {
    color: COLORS.white,
  },
  optionDesc: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  optionDescActive: {
    color: COLORS.surface,
  },
  noteWrap: {
    gap: SPACING.xs,
  },
  fieldLabel: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
    color: COLORS.primary,
  },
  input: {
    minHeight: 88,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.text,
    textAlignVertical: 'top',
  },
  errorBox: {
    backgroundColor: COLORS.outBg,
    borderColor: COLORS.out,
    borderWidth: 1,
    borderRadius: 10,
    padding: SPACING.md,
  },
  errorText: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.out,
  },
  successBox: {
    backgroundColor: COLORS.inServiceBg,
    borderColor: COLORS.inService,
    borderWidth: 1,
    borderRadius: 12,
    padding: SPACING.md,
    gap: SPACING.md,
  },
  successText: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.inService,
  },
});
