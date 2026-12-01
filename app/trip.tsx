import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH_INDEX } from '@/routing/bundledGraph';
import { MIDTOWN_MANHATTAN_REGION } from '@/routing/constants';
import { getAffectedRemainingLegIndices, getWatchedStationIds } from '@/routing/replan';
import { useStepFreeStore } from '@/state/store';
import { AlertBanner } from '@/ui/AlertBanner';
import { BigButton } from '@/ui/BigButton';
import { DemoPanel } from '@/ui/DemoPanel';
import { LegRow } from '@/ui/LegRow';
import { LineBullet } from '@/ui/LineBullet';
import { StatusChip } from '@/ui/StatusChip';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '@/ui/theme';
import { useReduceMotion } from '@/ui/useReduceMotion';
import type { Leg } from '@/types';

function describeStep(leg: Leg, index: number, total: number): string {
  const fromName = leg.fromName ?? leg.from;
  const toName = leg.toName ?? leg.to;
  if (leg.kind === 'walk') {
    return `Step ${index + 1} of ${total}: Walk ${Math.max(1, Math.round(leg.minutes))} min to ${toName}`;
  }
  if (leg.kind === 'transfer') {
    return `Step ${index + 1} of ${total}: Transfer at ${fromName}`;
  }
  return `Step ${index + 1} of ${total}: Ride ${leg.route ?? ''} from ${fromName} to ${toName}`;
}

export default function ActiveTripScreen() {
  const router = useRouter();
  const mapRef = useRef<MapView | null>(null);
  const activeTrip = useStepFreeStore((s) => s.activeTrip);
  const stationStatuses = useStepFreeStore((s) => s.stationStatuses);
  const outageDetails = useStepFreeStore((s) => s.outageDetails);
  const feedHealth = useStepFreeStore((s) => s.feedHealth);
  const demoModeEnabled = useStepFreeStore((s) => s.demoModeEnabled);
  const setDemoModeEnabled = useStepFreeStore((s) => s.setDemoModeEnabled);
  const advanceTripStep = useStepFreeStore((s) => s.advanceTripStep);
  const endTrip = useStepFreeStore((s) => s.endTrip);
  const dismissTripAlert = useStepFreeStore((s) => s.dismissTripAlert);
  const rerouteActiveTrip = useStepFreeStore((s) => s.rerouteActiveTrip);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const reduceMotion = useReduceMotion();
  const [rerouteStatus, setRerouteStatus] = useState<string | null>(null);
  const lastFiredAlertRef = useRef<string | null>(null);
  const titleTapRef = useRef<{ count: number; lastTapMs: number }>({ count: 0, lastTapMs: 0 });

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const journey = activeTrip?.journey ?? null;
  const currentLegIndex = activeTrip?.currentLegIndex ?? 0;

  const watchedStationIds = useMemo(
    () => (journey ? getWatchedStationIds(journey, currentLegIndex, BUNDLED_GRAPH_INDEX) : []),
    [journey, currentLegIndex],
  );

  const affectedLegIndices = useMemo(
    () =>
      journey
        ? getAffectedRemainingLegIndices(
            journey,
            currentLegIndex,
            stationStatuses,
            BUNDLED_GRAPH_INDEX,
          )
        : [],
    [journey, currentLegIndex, stationStatuses],
  );

  const outWatchedStationIds = useMemo(
    () => watchedStationIds.filter((id) => stationStatuses[id] === 'out'),
    [watchedStationIds, stationStatuses],
  );

  const firstOutStationId = outWatchedStationIds[0] ?? null;
  const firstOutStation = firstOutStationId
    ? BUNDLED_GRAPH_INDEX.stationById.get(firstOutStationId)
    : null;
  const alertSimulated = firstOutStationId
    ? (outageDetails[firstOutStationId] ?? []).some((d) => d.source === 'simulated')
    : false;
  const alertKey = firstOutStationId
    ? `${journey?.id ?? ''}:${outWatchedStationIds.join(',')}:${alertSimulated ? 'sim' : 'live'}`
    : null;

  // Fire haptic, local notification, and screen-reader announcement when a watched stop goes out
  useEffect(() => {
    if (!firstOutStationId || !firstOutStation || !alertKey) {
      lastFiredAlertRef.current = null;
      return;
    }
    if (lastFiredAlertRef.current === alertKey) return;
    lastFiredAlertRef.current = alertKey;

    const bannerText = `Elevator out at ${firstOutStation.name}. This route is no longer step-free.`;
    AccessibilityInfo.announceForAccessibility(bannerText);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {
      // Ignore haptics errors on unsupported simulators
    });
    Notifications.scheduleNotificationAsync({
      content: {
        title: alertSimulated ? 'StepFree Alert (SIMULATED)' : 'StepFree Elevator Alert',
        body: bannerText,
      },
      trigger: null,
    }).catch(() => {
      // Ignore notification permission errors
    });
  }, [firstOutStationId, firstOutStation, alertKey, alertSimulated]);

  const routeCoords = useMemo(() => {
    if (!journey) return [];
    const pts: { latitude: number; longitude: number }[] = [];
    for (const leg of journey.legs) {
      const f = BUNDLED_GRAPH_INDEX.stationById.get(leg.from);
      const t = BUNDLED_GRAPH_INDEX.stationById.get(leg.to);
      if (f) pts.push({ latitude: f.lat, longitude: f.lng });
      if (t) pts.push({ latitude: t.lat, longitude: t.lng });
    }
    return pts;
  }, [journey]);

  useEffect(() => {
    if (routeCoords.length >= 2) {
      mapRef.current?.fitToCoordinates(routeCoords, {
        edgePadding: { top: 32, right: 32, bottom: 32, left: 32 },
        animated: !reduceMotion,
      });
    }
  }, [routeCoords, reduceMotion]);

  if (!activeTrip || !journey) {
    return (
      <SafeAreaView style={styles.emptyWrap}>
        <Text style={styles.emptyText}>No active trip running.</Text>
        <BigButton label="Plan a trip" onPress={() => router.replace('/plan')} />
      </SafeAreaView>
    );
  }

  const currentLeg = journey.legs[currentLegIndex];
  const isFinalStep = currentLegIndex >= journey.legs.length - 1;
  const ageSec =
    feedHealth.lastSuccess !== null
      ? Math.max(0, Math.round((nowMs - feedHealth.lastSuccess) / 1000))
      : null;
  const ageMin = ageSec !== null ? Math.max(1, Math.floor(ageSec / 60)) : null;
  const feedText =
    feedHealth.error !== null
      ? 'Live data unavailable. Showing last known status.'
      : feedHealth.stale && ageMin !== null
        ? `Live data is ${ageMin} min old. Status may have changed.`
        : ageSec !== null
          ? `Checked ${ageSec} s ago · ${feedHealth.mode === 'fixture' ? 'Fixture feed' : 'MTA live feed'}`
          : 'Checking elevators…';

  const handleReroute = () => {
    const res = rerouteActiveTrip();
    if (res && !res.noRoute && res.journeys[0]) {
      const next = res.journeys[0];
      const msg = `New step-free route ready: ${next.totalMinutes} min.`;
      setRerouteStatus(msg);
      AccessibilityInfo.announceForAccessibility(msg);
    } else if (res?.message) {
      setRerouteStatus(res.message);
      AccessibilityInfo.announceForAccessibility(res.message);
    }
  };

  const handleHeaderTap = () => {
    const now = Date.now();
    const prev = titleTapRef.current;
    const count = now - prev.lastTapMs < 2500 ? prev.count + 1 : 1;
    titleTapRef.current = { count, lastTapMs: now };
    if (count >= 5) {
      titleTapRef.current = { count: 0, lastTapMs: 0 };
      const next = !demoModeEnabled;
      setDemoModeEnabled(next);
      AccessibilityInfo.announceForAccessibility(
        next ? 'Demo Mode enabled' : 'Demo Mode disabled',
      );
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.mapStrip}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          initialRegion={MIDTOWN_MANHATTAN_REGION}
          accessibilityLabel="Active trip route map"
        >
          {journey.legs.map((leg, idx) => {
            const fromSt = BUNDLED_GRAPH_INDEX.stationById.get(leg.from);
            const toSt = BUNDLED_GRAPH_INDEX.stationById.get(leg.to);
            if (!fromSt || !toSt) return null;
            const affected = affectedLegIndices.includes(idx);
            const coords = [
              { latitude: fromSt.lat, longitude: fromSt.lng },
              { latitude: toSt.lat, longitude: toSt.lng },
            ];
            return (
              <Polyline
                key={`leg-poly-${idx}`}
                coordinates={coords}
                strokeColor={affected ? COLORS.out : COLORS.selectedRouteNavy}
                strokeWidth={5}
                lineDashPattern={affected ? [8, 4] : undefined}
              />
            );
          })}

          {outWatchedStationIds.map((id) => {
            const st = BUNDLED_GRAPH_INDEX.stationById.get(id);
            if (!st) return null;
            return (
              <Marker
                key={`out-${id}`}
                coordinate={{ latitude: st.lat, longitude: st.lng }}
                accessibilityLabel={`${st.name}, elevator out of service`}
                tracksViewChanges={false}
              >
                <StatusChip status="out" compact simulated={alertSimulated} />
              </Marker>
            );
          })}
        </MapView>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          onPress={handleHeaderTap}
          accessibilityRole="text"
          accessibilityLabel={feedText}
          style={styles.statusBar}
        >
          <Text style={styles.statusBarText}>{feedText}</Text>
          {alertSimulated && <Text style={styles.simPill}>SIMULATED</Text>}
        </Pressable>

        {firstOutStation && !activeTrip.alertDismissed && (
          <AlertBanner
            title={`Elevator out at ${firstOutStation.name}. This route is no longer step-free.`}
            subtitle={
              outageDetails[firstOutStation.id]?.[0]?.equipmentDescription
                ? `${outageDetails[firstOutStation.id]![0]!.equipmentDescription}`
                : undefined
            }
            simulated={alertSimulated}
            primaryActionLabel="Find new step-free route"
            onPrimaryAction={handleReroute}
            onDismiss={dismissTripAlert}
          />
        )}

        {rerouteStatus && (
          <View style={styles.rerouteBanner} accessibilityRole="text">
            <Text style={styles.rerouteText}>{rerouteStatus}</Text>
          </View>
        )}

        {currentLeg && (
          <View style={styles.currentCard}>
            <View style={styles.currentTop}>
              <Text style={styles.stepTitle}>
                {describeStep(currentLeg, currentLegIndex, journey.legs.length)}
              </Text>
              {currentLeg.kind === 'ride' && currentLeg.route && (
                <LineBullet routeId={currentLeg.route} />
              )}
            </View>
            {journey.notes.length > 0 && (
              <Text style={styles.noteLine}>{journey.notes[0]?.text}</Text>
            )}
            <BigButton
              label={isFinalStep ? 'Arrived · End trip' : 'Next step'}
              onPress={() => {
                if (isFinalStep) {
                  endTrip();
                  router.replace('/');
                } else {
                  advanceTripStep();
                }
              }}
              variant="accent"
              oversized
            />
          </View>
        )}

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Watched stops on remaining route
          </Text>
          <View style={styles.watchRow}>
            {watchedStationIds.map((id) => {
              const st = BUNDLED_GRAPH_INDEX.stationById.get(id);
              if (!st) return null;
              const status = stationStatuses[id] ?? 'unverified';
              const isSim = (outageDetails[id] ?? []).some((d) => d.source === 'simulated');
              return (
                <Pressable
                  key={id}
                  onPress={() => router.push({ pathname: '/station/[id]', params: { id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${st.name}, open station elevator details`}
                  style={styles.watchChipCard}
                >
                  <Text style={styles.watchName}>{st.name}</Text>
                  <StatusChip status={status} simulated={isSim} />
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Trip legs ({journey.totalMinutes} min total)
          </Text>
          <View style={styles.legsList}>
            {journey.legs.map((leg, idx) => (
              <View
                key={`${leg.kind}-${leg.from}-${leg.to}-${idx}`}
                style={idx === currentLegIndex ? styles.activeLegWrap : undefined}
              >
                <LegRow leg={leg} isAffected={affectedLegIndices.includes(idx)} />
              </View>
            ))}
          </View>
        </View>

        {demoModeEnabled && <DemoPanel journey={journey} currentLegIndex={currentLegIndex} />}

        <BigButton
          label="End trip"
          onPress={() => {
            endTrip();
            router.replace('/');
          }}
          variant="secondary"
        />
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
  mapStrip: {
    height: '28%',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  map: {
    flex: 1,
  },
  content: {
    padding: SPACING.md,
    gap: SPACING.md,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: SPACING.md,
    minHeight: TOUCH_TARGET.min,
  },
  statusBarText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    flex: 1,
  },
  simPill: {
    backgroundColor: COLORS.out,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  rerouteBanner: {
    backgroundColor: COLORS.accentBg,
    borderColor: COLORS.accent,
    borderWidth: 1,
    borderRadius: 10,
    padding: SPACING.md,
  },
  rerouteText: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  currentCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: 14,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  currentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  stepTitle: {
    flex: 1,
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    color: COLORS.primary,
  },
  noteLine: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '600',
  },
  section: {
    gap: SPACING.sm,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '800',
    color: COLORS.primary,
  },
  watchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  watchChipCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: SPACING.sm,
    gap: 4,
  },
  watchName: {
    fontSize: TYPOGRAPHY.caption,
    fontWeight: '700',
    color: COLORS.primary,
  },
  legsList: {
    gap: SPACING.xs,
  },
  activeLegWrap: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
});
