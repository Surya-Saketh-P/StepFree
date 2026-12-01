import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WALK_RADIUS_OPTIONS_METERS } from '@/routing/constants';
import {
  autocompletePlaces,
  hasGoogleMapsApiKey,
  resolvePlaceSuggestion,
  searchLocalStations,
  type PlaceSuggestion,
} from '@/services/places';
import { useStepFreeStore } from '@/state/store';
import { BigButton } from '@/ui/BigButton';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '@/ui/theme';

type ActiveField = 'from' | 'to';

export default function PlanScreen() {
  const router = useRouter();
  const origin = useStepFreeStore((s) => s.origin);
  const destination = useStepFreeStore((s) => s.destination);
  const maxWalkMeters = useStepFreeStore((s) => s.maxWalkMeters);
  const setOrigin = useStepFreeStore((s) => s.setOrigin);
  const setDestination = useStepFreeStore((s) => s.setDestination);
  const setMaxWalkMeters = useStepFreeStore((s) => s.setMaxWalkMeters);
  const planCurrentTrip = useStepFreeStore((s) => s.planCurrentTrip);

  const [fromText, setFromText] = useState(origin?.label ?? '');
  const [toText, setToText] = useState(destination?.label ?? '');
  const [activeField, setActiveField] = useState<ActiveField>(origin ? 'to' : 'from');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>(() =>
    searchLocalStations('', 8),
  );
  const [locationAvailable, setLocationAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((perm) => setLocationAvailable(perm.status === 'granted'))
      .catch(() => setLocationAvailable(false));
  }, []);

  useEffect(() => {
    let active = true;
    const query = activeField === 'from' ? fromText : toText;
    autocompletePlaces(query).then((res) => {
      if (active) setSuggestions(res);
    });
    return () => {
      active = false;
    };
  }, [activeField, fromText, toText]);

  const handleSelectSuggestion = async (item: PlaceSuggestion) => {
    setErrorMsg(null);
    const point = await resolvePlaceSuggestion(item);
    if (!point) {
      setErrorMsg('Could not resolve coordinates for that place. Try a station name.');
      return;
    }
    if (activeField === 'from') {
      setOrigin(point);
      setFromText(point.label);
      setActiveField('to');
    } else {
      setDestination(point);
      setToText(point.label);
    }
  };

  const handleUseMyLocation = async () => {
    setErrorMsg(null);
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const pt = {
        label: 'My location',
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
      setOrigin(pt);
      setFromText('My location');
      setActiveField('to');
    } catch {
      setErrorMsg('Unable to get current location.');
    }
  };

  const handleSwap = () => {
    const prevOrigin = origin;
    const prevDest = destination;
    const prevFromText = fromText;
    const prevToText = toText;
    setOrigin(prevDest);
    setDestination(prevOrigin);
    setFromText(prevToText);
    setToText(prevFromText);
  };

  const handleFindRoutes = () => {
    if (!origin || !destination) {
      setErrorMsg('Please select both From and To from the list.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    try {
      const result = planCurrentTrip();
      setLoading(false);
      if (!result) {
        setErrorMsg('Unable to plan routes. Check your origin and destination.');
        return;
      }
      router.push('/results');
    } catch {
      setLoading(false);
      setErrorMsg('Something went wrong checking elevator routes. Please retry.');
    }
  };

  const keyless = !hasGoogleMapsApiKey();

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.form}>
        <View style={styles.inputGroup}>
          <View style={styles.inputRow}>
            <Text style={styles.fieldLabel}>From</Text>
            <TextInput
              value={fromText}
              onFocus={() => setActiveField('from')}
              onChangeText={(txt) => {
                setFromText(txt);
                if (origin && txt !== origin.label) setOrigin(null);
              }}
              placeholder="Station or NYC address"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              accessibilityLabel="Starting point"
            />
            {fromText.length > 0 && (
              <Pressable
                onPress={() => {
                  setFromText('');
                  setOrigin(null);
                  setActiveField('from');
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear starting point"
                style={styles.clearBtn}
              >
                <Ionicons name="close-circle" size={20} color={COLORS.muted} />
              </Pressable>
            )}
          </View>

          <View style={styles.inputRow}>
            <Text style={styles.fieldLabel}>To</Text>
            <TextInput
              value={toText}
              onFocus={() => setActiveField('to')}
              onChangeText={(txt) => {
                setToText(txt);
                if (destination && txt !== destination.label) setDestination(null);
              }}
              placeholder="Destination station or address"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              accessibilityLabel="Destination"
            />
            {toText.length > 0 && (
              <Pressable
                onPress={() => {
                  setToText('');
                  setDestination(null);
                  setActiveField('to');
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear destination"
                style={styles.clearBtn}
              >
                <Ionicons name="close-circle" size={20} color={COLORS.muted} />
              </Pressable>
            )}
          </View>
        </View>

        <View style={styles.helperRow}>
          {locationAvailable && (
            <Pressable
              onPress={handleUseMyLocation}
              accessibilityRole="button"
              accessibilityLabel="Use my location as starting point"
              style={styles.helperChip}
            >
              <Ionicons name="locate" size={16} color={COLORS.accent} />
              <Text style={styles.helperChipText}>Use my location</Text>
            </Pressable>
          )}
          <Pressable
            onPress={handleSwap}
            accessibilityRole="button"
            accessibilityLabel="Swap starting point and destination"
            style={styles.helperChip}
          >
            <Ionicons name="swap-vertical" size={16} color={COLORS.primary} />
            <Text style={styles.helperChipText}>Swap</Text>
          </Pressable>
        </View>

        <View style={styles.walkRow}>
          <Text style={styles.walkLabel}>Max walk:</Text>
          {WALK_RADIUS_OPTIONS_METERS.map((meters) => {
            const active = maxWalkMeters === meters;
            return (
              <Pressable
                key={meters}
                onPress={() => setMaxWalkMeters(meters)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Maximum walk ${meters} meters`}
                style={[styles.walkPill, active && styles.walkPillActive]}
              >
                <Text style={[styles.walkPillText, active && styles.walkPillTextActive]}>
                  {meters} m
                </Text>
              </Pressable>
            );
          })}
        </View>

        {keyless && (
          <Text style={styles.keylessNote}>
            Station-name search active (add Google Maps key for street addresses).
          </Text>
        )}
      </View>

      {loading ? (
        <View style={styles.centerBox} accessible accessibilityRole="progressbar">
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Checking elevators…</Text>
        </View>
      ) : (
        <FlatList
          data={suggestions}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.suggestionsList}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No matching accessible stations found.</Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => void handleSelectSuggestion(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.subtitle}`}
              style={styles.suggestionRow}
            >
              <Ionicons
                name={item.kind === 'station' ? 'subway' : 'location'}
                size={20}
                color={item.kind === 'station' ? COLORS.accent : COLORS.primary}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.suggestionTitle}>{item.title}</Text>
                <Text style={styles.suggestionSub}>{item.subtitle}</Text>
              </View>
            </Pressable>
          )}
        />
      )}

      {errorMsg && (
        <View style={styles.errorBox} accessibilityRole="alert">
          <Text style={styles.errorText}>{errorMsg}</Text>
          <BigButton label="Retry" onPress={handleFindRoutes} variant="secondary" />
        </View>
      )}

      <View style={styles.footer}>
        <BigButton
          label="Find step-free routes"
          onPress={handleFindRoutes}
          variant="primary"
          oversized
          disabled={!origin || !destination || loading}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  form: {
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  inputGroup: {
    gap: SPACING.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: SPACING.md,
    minHeight: TOUCH_TARGET.min,
    gap: SPACING.sm,
  },
  fieldLabel: {
    width: 44,
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  input: {
    flex: 1,
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.text,
    paddingVertical: SPACING.sm,
  },
  clearBtn: {
    minWidth: TOUCH_TARGET.min,
    minHeight: TOUCH_TARGET.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helperRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  helperChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: SPACING.md,
    minHeight: TOUCH_TARGET.min,
  },
  helperChipText: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '600',
    color: COLORS.primary,
  },
  walkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  walkLabel: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  walkPill: {
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: SPACING.md,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walkPillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  walkPillText: {
    fontSize: TYPOGRAPHY.label,
    fontWeight: '700',
    color: COLORS.primary,
  },
  walkPillTextActive: {
    color: COLORS.white,
  },
  keylessNote: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
  },
  loadingText: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '600',
    color: COLORS.primary,
  },
  suggestionsList: {
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: TOUCH_TARGET.min,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  suggestionTitle: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  suggestionSub: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  emptyText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
    textAlign: 'center',
    padding: SPACING.xl,
  },
  errorBox: {
    padding: SPACING.md,
    backgroundColor: COLORS.outBg,
    borderTopWidth: 1,
    borderTopColor: COLORS.out,
    gap: SPACING.sm,
  },
  errorText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.out,
    fontWeight: '600',
  },
  footer: {
    padding: SPACING.md,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});
