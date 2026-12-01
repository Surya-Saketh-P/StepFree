import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { MIDTOWN_MANHATTAN_REGION } from '@/routing/constants';
import { fetchWalkingDirections, type LatLng } from '@/services/directions';
import { useStepFreeStore } from '@/state/store';
import { AlertBanner } from '@/ui/AlertBanner';
import { BigButton } from '@/ui/BigButton';
import { RouteCard } from '@/ui/RouteCard';
import { StatusChip } from '@/ui/StatusChip';
import { COLORS, SPACING, TYPOGRAPHY } from '@/ui/theme';
import { useReduceMotion } from '@/ui/useReduceMotion';
import type { Journey } from '@/types';

function journeyStationCoordinates(journey: Journey): LatLng[] {
  const coords: LatLng[] = [];
  for (const leg of journey.legs) {
    const fromSt = BUNDLED_GRAPH_INDEX.stationById.get(leg.from);
    const toSt = BUNDLED_GRAPH_INDEX.stationById.get(leg.to);
    if (fromSt) coords.push({ latitude: fromSt.lat, longitude: fromSt.lng });
    if (toSt) coords.push({ latitude: toSt.lat, longitude: toSt.lng });
  }
  return coords;
}

export default function ResultsScreen() {
  const router = useRouter();
  const mapRef = useRef<MapView | null>(null);
  const origin = useStepFreeStore((s) => s.origin);
  const destination = useStepFreeStore((s) => s.destination);
  const planResult = useStepFreeStore((s) => s.planResult);
  const selectedJourneyId = useStepFreeStore((s) => s.selectedJourneyId);
  const selectJourney = useStepFreeStore((s) => s.selectJourney);
  const startTrip = useStepFreeStore((s) => s.startTrip);
  const feedHealth = useStepFreeStore((s) => s.feedHealth);

  const [expandedId, setExpandedId] = useState<string | null>(selectedJourneyId);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const reduceMotion = useReduceMotion();
  const [walkCoordsByJourney, setWalkCoordsByJourney] = useState<
    Record<string, { firstCoords?: LatLng[]; lastCoords?: LatLng[] }>
  >({});
  const [walkOverrides, setWalkOverrides] = useState<
    Record<
      string,
      { firstMin?: number; lastMin?: number; firstEst?: boolean; lastEst?: boolean }
    >
  >({});

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const journeys = useMemo(() => planResult?.journeys ?? [], [planResult]);
  const activeJourney = useMemo(
    () =>
      journeys.find((j) => j.id === selectedJourneyId) ??
      journeys[0] ??
      planResult?.assistanceJourney ??
      null,
    [journeys, selectedJourneyId, planResult],
  );

  // Fetch walking directions only for the chosen route's first and last walking legs
  useEffect(() => {
    if (!activeJourney || !origin || !destination) return;
    let cancelled = false;

    const firstLeg = activeJourney.legs[0];
    const lastLeg = activeJourney.legs[activeJourney.legs.length - 1];

    const tasks: Promise<void>[] = [];
    if (firstLeg?.kind === 'walk') {
      const toStation = BUNDLED_GRAPH_INDEX.stationById.get(firstLeg.to);
      if (toStation) {
        tasks.push(
          fetchWalkingDirections(origin, toStation).then((res) => {
            if (cancelled) return;
            setWalkCoordsByJourney((prev) => ({
              ...prev,
              [activeJourney.id]: { ...prev[activeJourney.id], firstCoords: res.coordinates },
            }));
            setWalkOverrides((prev) => ({
              ...prev,
              [activeJourney.id]: {
                ...prev[activeJourney.id],
                firstMin: res.minutes,
                firstEst: res.estimated,
              },
            }));
          }),
        );
      }
    }

    if (lastLeg?.kind === 'walk') {
      const fromStation = BUNDLED_GRAPH_INDEX.stationById.get(lastLeg.from);
      if (fromStation) {
        tasks.push(
          fetchWalkingDirections(fromStation, destination).then((res) => {
            if (cancelled) return;
            setWalkCoordsByJourney((prev) => ({
              ...prev,
              [activeJourney.id]: { ...prev[activeJourney.id], lastCoords: res.coordinates },
            }));
            setWalkOverrides((prev) => ({
              ...prev,
              [activeJourney.id]: {
                ...prev[activeJourney.id],
                lastMin: res.minutes,
                lastEst: res.estimated,
              },
            }));
          }),
        );
      }
    }

    void Promise.all(tasks);
    return () => {
      cancelled = true;
    };
  }, [activeJourney, origin, destination]);

  const walkFirstCoords =
    activeJourney && activeJourney.legs[0]?.kind === 'walk'
      ? (walkCoordsByJourney[activeJourney.id]?.firstCoords ?? [])
      : [];
  const walkLastCoords =
    activeJourney && activeJourney.legs[activeJourney.legs.length - 1]?.kind === 'walk'
      ? (walkCoordsByJourney[activeJourney.id]?.lastCoords ?? [])
      : [];

  const enrichedJourneys = useMemo(() => {
    return journeys.map((j) => {
      const ov = walkOverrides[j.id];
      if (!ov) return j;
      let delta = 0;
      const nextLegs = j.legs.map((leg, idx) => {
        if (idx === 0 && leg.kind === 'walk' && ov.firstMin !== undefined) {
          delta += ov.firstMin - leg.minutes;
          return { ...leg, minutes: ov.firstMin, estimated: ov.firstEst };
        }
        if (idx === j.legs.length - 1 && leg.kind === 'walk' && ov.lastMin !== undefined) {
          delta += ov.lastMin - leg.minutes;
          return { ...leg, minutes: ov.lastMin, estimated: ov.lastEst };
        }
        return leg;
      });
      return {
        ...j,
        legs: nextLegs,
        totalMinutes: Math.max(1, Math.round(j.totalMinutes + delta)),
      };
    });
  }, [journeys, walkOverrides]);

  const selectedCoords = useMemo(
    () => (activeJourney ? journeyStationCoordinates(activeJourney) : []),
    [activeJourney],
  );

  useEffect(() => {
    if (selectedCoords.length >= 2) {
      mapRef.current?.fitToCoordinates(selectedCoords, {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: !reduceMotion,
      });
    }
  }, [selectedCoords, reduceMotion]);

  const avoidedStationIds = useMemo(() => {
    const ids = new Set<string>();
    for (const j of journeys) {
      for (const n of j.notes) {
        if (n.stationId) ids.add(n.stationId);
      }
    }
    if (planResult?.assistanceJourney?.assistanceStationId) {
      ids.add(planResult.assistanceJourney.assistanceStationId);
    }
    return Array.from(ids);
  }, [journeys, planResult]);

  if (!planResult) {
    return (
      <SafeAreaView style={styles.emptyWrap}>
        <Text style={styles.emptyMsg}>No route planned yet.</Text>
        <BigButton label="Plan a trip" onPress={() => router.replace('/plan')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.mapContainer}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          initialRegion={MIDTOWN_MANHATTAN_REGION}
          accessibilityLabel="Map showing step-free route options"
        >
          {/* Alternative routes in grey */}
          {journeys
            .filter((j) => j.id !== activeJourney?.id)
            .map((alt) => {
              const coords = journeyStationCoordinates(alt);
              if (coords.length < 2) return null;
              return (
                <Polyline
                  key={alt.id}
                  coordinates={coords}
                  strokeColor={COLORS.alternativeRouteGrey}
                  strokeWidth={3}
                />
              );
            })}

          {/* Selected route: white casing + 5px navy line */}
          {selectedCoords.length >= 2 && (
            <>
              <Polyline
                coordinates={selectedCoords}
                strokeColor={COLORS.selectedRouteCasing}
                strokeWidth={9}
              />
              <Polyline
                coordinates={selectedCoords}
                strokeColor={COLORS.selectedRouteNavy}
                strokeWidth={5}
              />
            </>
          )}

          {walkFirstCoords.length >= 2 && (
            <Polyline
              coordinates={walkFirstCoords}
              strokeColor={COLORS.accent}
              strokeWidth={4}
              lineDashPattern={[6, 4]}
            />
          )}
          {walkLastCoords.length >= 2 && (
            <Polyline
              coordinates={walkLastCoords}
              strokeColor={COLORS.accent}
              strokeWidth={4}
              lineDashPattern={[6, 4]}
            />
          )}

          {avoidedStationIds.map((stationId) => {
            const st = BUNDLED_GRAPH_INDEX.stationById.get(stationId);
            if (!st) return null;
            return (
              <Marker
                key={`avoid-${stationId}`}
                coordinate={{ latitude: st.lat, longitude: st.lng }}
                accessibilityLabel={`${st.name}, elevator out of service`}
                tracksViewChanges={false}
              >
                <StatusChip status="out" compact />
              </Marker>
            );
          })}
        </MapView>
      </View>

      <ScrollView contentContainerStyle={styles.sheetContent}>
        {avoidedStationIds.length > 0 && (
          <Text style={styles.mapParityLine}>
            Out-of-service stations marked X on map:{' '}
            {avoidedStationIds
              .map((id) => BUNDLED_GRAPH_INDEX.stationById.get(id)?.name ?? id)
              .join(', ')}
          </Text>
        )}
        {planResult.noRoute && !planResult.assistanceJourney && (
          <View style={styles.noRouteBox}>
            <Text style={styles.noRouteText}>
              No step-free route found. Try a nearby station.
            </Text>
            <BigButton label="Change stations" onPress={() => router.back()} variant="secondary" />
          </View>
        )}

        {planResult.noRoute && planResult.assistanceJourney && (
          <View style={styles.noRouteWrap}>
            <AlertBanner
              title={
                planResult.message ??
                'No fully step-free route is available right now.'
              }
              subtitle="We never display an inaccessible route as step-free."
              primaryActionLabel="Try another station"
              onPrimaryAction={() => router.back()}
            />
            <RouteCard
              journey={planResult.assistanceJourney}
              selected
              expanded
              feedHealth={feedHealth}
              nowMs={nowMs}
              onSelect={() => {}}
            />
          </View>
        )}

        {enrichedJourneys.map((journey) => {
          const isSelected = journey.id === activeJourney?.id;
          return (
            <RouteCard
              key={journey.id}
              journey={journey}
              selected={isSelected}
              expanded={expandedId === journey.id}
              feedHealth={feedHealth}
              nowMs={nowMs}
              onSelect={() => {
                selectJourney(journey.id);
                setExpandedId((prev) => (prev === journey.id ? null : journey.id));
              }}
              onStartTrip={() => {
                startTrip(journey);
                router.push('/trip');
              }}
            />
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  mapContainer: {
    height: '38%',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  map: {
    flex: 1,
  },
  sheetContent: {
    padding: SPACING.md,
    gap: SPACING.md,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  emptyMsg: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
  },
  noRouteBox: {
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.md,
  },
  noRouteWrap: {
    gap: SPACING.md,
  },
  noRouteText: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.primary,
    fontWeight: '700',
  },
  mapParityLine: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.out,
    fontWeight: '700',
  },
});
