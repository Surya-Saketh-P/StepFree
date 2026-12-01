import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BUNDLED_GRAPH } from '@/routing/bundledGraph';
import { MIDTOWN_MANHATTAN_REGION } from '@/routing/constants';
import { haversineMeters } from '@/routing/graph';
import { useStepFreeStore } from '@/state/store';
import { BigButton } from '@/ui/BigButton';
import { LineBullet } from '@/ui/LineBullet';
import { StatusChip } from '@/ui/StatusChip';
import { COLORS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '@/ui/theme';
import { useReduceMotion } from '@/ui/useReduceMotion';
import type { Station, StationStatus } from '@/types';

const STREET_ZOOM_LAT_DELTA = 0.06;

function statusMarkerLabel(name: string, status: StationStatus): string {
  if (status === 'out') return `${name}, elevator out of service`;
  if (status === 'unverified') return `${name}, elevator status unverified`;
  return `${name}, elevators in service`;
}

export default function HomeScreen() {
  const router = useRouter();
  const mapRef = useRef<MapView | null>(null);
  const stationStatuses = useStepFreeStore((s) => s.stationStatuses);
  const outageDetails = useStepFreeStore((s) => s.outageDetails);
  const feedHealth = useStepFreeStore((s) => s.feedHealth);
  const simulatedOutages = useStepFreeStore((s) => s.simulatedOutages);
  const demoModeEnabled = useStepFreeStore((s) => s.demoModeEnabled);
  const setDemoModeEnabled = useStepFreeStore((s) => s.setDemoModeEnabled);
  const activeTrip = useStepFreeStore((s) => s.activeTrip);

  const [region, setRegion] = useState<Region>(MIDTOWN_MANHATTAN_REGION);
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [locationDenied, setLocationDenied] = useState(false);
  const [showListView, setShowListView] = useState(false);
  const [selectedStation, setSelectedStation] = useState<Station | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const tapCountRef = useRef<{ count: number; lastTapMs: number }>({ count: 0, lastTapMs: 0 });
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (perm.status !== 'granted') {
          setLocationDenied(true);
          return;
        }
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!active) return;
        const coords = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        };
        setUserLocation(coords);
        // Only auto-center on user if inside NYC area; otherwise keep Midtown Manhattan default
        const distFromMidtown = haversineMeters(
          { lat: coords.latitude, lng: coords.longitude },
          { lat: MIDTOWN_MANHATTAN_REGION.latitude, lng: MIDTOWN_MANHATTAN_REGION.longitude },
        );
        if (distFromMidtown < 40_000) {
          const nextReg = { ...MIDTOWN_MANHATTAN_REGION, ...coords };
          setRegion(nextReg);
          mapRef.current?.animateToRegion(nextReg, reduceMotion ? 0 : 300);
        }
      } catch {
        if (active) setLocationDenied(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [reduceMotion]);

  const handleTitleTap = () => {
    const now = Date.now();
    const prev = tapCountRef.current;
    const count = now - prev.lastTapMs < 2500 ? prev.count + 1 : 1;
    tapCountRef.current = { count, lastTapMs: now };
    if (count >= 5) {
      tapCountRef.current = { count: 0, lastTapMs: 0 };
      const next = !demoModeEnabled;
      setDemoModeEnabled(next);
      AccessibilityInfo.announceForAccessibility(
        next ? 'Demo Mode enabled' : 'Demo Mode disabled',
      );
    }
  };

  const handleRecenter = () => {
    const target = userLocation
      ? { ...MIDTOWN_MANHATTAN_REGION, ...userLocation }
      : MIDTOWN_MANHATTAN_REGION;
    setRegion(target);
    mapRef.current?.animateToRegion(target, reduceMotion ? 0 : 300);
  };

  const showMarkers = region.latitudeDelta <= STREET_ZOOM_LAT_DELTA;
  const visibleStations = useMemo(() => {
    if (!showMarkers) return [];
    const latPad = region.latitudeDelta * 0.7;
    const lngPad = region.longitudeDelta * 0.7;
    return BUNDLED_GRAPH.stations.filter(
      (st) =>
        st.routes.length > 0 &&
        Math.abs(st.lat - region.latitude) <= latPad &&
        Math.abs(st.lng - region.longitude) <= lngPad,
    );
  }, [region, showMarkers]);

  const sortedStationsForList = useMemo(() => {
    const center = userLocation
      ? { lat: userLocation.latitude, lng: userLocation.longitude }
      : { lat: region.latitude, lng: region.longitude };
    return [...BUNDLED_GRAPH.stations]
      .filter((s) => s.routes.length > 0)
      .sort((a, b) => haversineMeters(center, a) - haversineMeters(center, b));
  }, [region.latitude, region.longitude, userLocation]);

  const updatedSecondsAgo =
    feedHealth.lastSuccess !== null
      ? Math.max(0, Math.round((nowMs - feedHealth.lastSuccess) / 1000))
      : null;
  const updatedMinutesAgo =
    updatedSecondsAgo !== null ? Math.max(1, Math.floor(updatedSecondsAgo / 60)) : null;

  const feedLabel =
    feedHealth.error && feedHealth.lastSuccess === null
      ? 'Checking elevators…'
      : feedHealth.error
        ? 'Live data unavailable. Showing last known status.'
        : feedHealth.stale && updatedMinutesAgo !== null
          ? `Live data is ${updatedMinutesAgo} min old. Status may have changed.`
          : updatedSecondsAgo !== null
            ? `${feedHealth.mode === 'fixture' ? 'Fixture · ' : ''}Updated ${updatedSecondsAgo} s ago`
            : 'Checking elevators…';

  const selectedStatus = selectedStation
    ? stationStatuses[selectedStation.id] ?? 'unverified'
    : null;
  const selectedIsSimulated = selectedStation
    ? (outageDetails[selectedStation.id] ?? []).some((d) => d.source === 'simulated')
    : false;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={handleTitleTap}
          accessibilityRole="header"
          accessibilityLabel="StepFree NYC"
          style={styles.titleWrap}
        >
          <Text style={styles.title}>StepFree NYC</Text>
        </Pressable>

        <View style={styles.headerRight}>
          <View style={styles.chip} accessible accessibilityLabel="Step-free only: ON">
            <Text style={styles.chipText}>Step-free only: ON</Text>
          </View>
          <Pressable
            onPress={() => setShowListView((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={showListView ? 'Switch to map view' : 'Switch to station list view'}
            style={styles.iconBtn}
          >
            <Ionicons
              name={showListView ? 'map-outline' : 'list-outline'}
              size={22}
              color={COLORS.primary}
            />
          </Pressable>
          <Pressable
            onPress={() => router.push('/settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings and Demo controls"
            style={styles.iconBtn}
          >
            <Ionicons name="settings-outline" size={22} color={COLORS.primary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.healthBar}>
        <Text style={styles.healthText}>{feedLabel}</Text>
        <View style={styles.badgeGroup}>
          {demoModeEnabled && <Text style={styles.demoTag}>DEMO</Text>}
          {simulatedOutages.length > 0 && <Text style={styles.simLabel}>SIMULATED</Text>}
        </View>
      </View>

      <View style={styles.body}>
        {showListView ? (
          <FlatList
            data={sortedStationsForList}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const status = stationStatuses[item.id] ?? 'unverified';
              const isSim = (outageDetails[item.id] ?? []).some((d) => d.source === 'simulated');
              return (
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/station/[id]', params: { id: item.id } })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${statusMarkerLabel(item.name, status)}. Open station details`}
                  style={styles.listRow}
                >
                  <View style={styles.listInfo}>
                    <Text style={styles.listName}>{item.name}</Text>
                    <View style={styles.listRoutes}>
                      {item.routes.slice(0, 6).map((r) => (
                        <LineBullet key={r} routeId={r} size="sm" />
                      ))}
                    </View>
                  </View>
                  <StatusChip status={status} simulated={isSim} />
                </Pressable>
              );
            }}
          />
        ) : (
          <View style={styles.mapWrap}>
            <MapView
              ref={mapRef}
              style={styles.map}
              provider={PROVIDER_GOOGLE}
              initialRegion={MIDTOWN_MANHATTAN_REGION}
              showsUserLocation={!locationDenied && userLocation !== null}
              showsMyLocationButton={false}
              onRegionChangeComplete={setRegion}
              onPress={() => setSelectedStation(null)}
              accessibilityLabel="New York City accessible subway map"
            >
              {visibleStations.map((station) => {
                const status = stationStatuses[station.id] ?? 'unverified';
                const isSim = (outageDetails[station.id] ?? []).some(
                  (d) => d.source === 'simulated',
                );
                return (
                  <Marker
                    key={station.id}
                    coordinate={{ latitude: station.lat, longitude: station.lng }}
                    accessibilityLabel={statusMarkerLabel(station.name, status)}
                    tracksViewChanges={false}
                    onPress={() => setSelectedStation(station)}
                  >
                    <StatusChip status={status} compact simulated={isSim} />
                  </Marker>
                );
              })}
            </MapView>

            {!showMarkers && (
              <View style={styles.zoomHint} pointerEvents="none">
                <Text style={styles.zoomHintText}>Zoom in to street level to see station status</Text>
              </View>
            )}

            {!locationDenied && (
              <Pressable
                onPress={handleRecenter}
                accessibilityRole="button"
                accessibilityLabel="Use my location to center map"
                style={styles.recenterBtn}
              >
                <Ionicons name="locate" size={22} color={COLORS.primary} />
              </Pressable>
            )}

            <View style={styles.legendCard} accessible accessibilityLabel="Map status legend">
              <StatusChip status="in-service" />
              <StatusChip status="out" />
              <StatusChip status="unverified" />
            </View>
          </View>
        )}

        {selectedStation && selectedStatus && (
          <View style={styles.stationPreview}>
            <View style={styles.stationPreviewTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.previewName}>{selectedStation.name}</Text>
                <Text style={styles.previewSub}>
                  Lines: {selectedStation.routes.join(', ')}
                </Text>
              </View>
              <StatusChip status={selectedStatus} simulated={selectedIsSimulated} />
            </View>
            {(outageDetails[selectedStation.id] ?? []).slice(0, 1).map((detail) => (
              <Text key={detail.equipmentId} style={styles.previewOutage}>
                {detail.equipmentDescription} out
                {detail.estimatedReturn ? ` · est. return ${detail.estimatedReturn}` : ''}
              </Text>
            ))}
            <BigButton
              label="Station details & reports"
              onPress={() =>
                router.push({ pathname: '/station/[id]', params: { id: selectedStation.id } })
              }
              variant="secondary"
            />
          </View>
        )}
      </View>

      <View style={styles.bottomCard}>
        <Pressable
          onPress={() => router.push('/plan')}
          accessibilityRole="button"
          accessibilityLabel="Where to? Open trip planner"
          style={styles.searchCard}
        >
          <Ionicons name="search" size={20} color={COLORS.primary} />
          <Text style={styles.searchPlaceholder}>Where to? (Accessible stations or addresses)</Text>
        </Pressable>

        <BigButton
          label="Plan step-free trip"
          onPress={() => router.push('/plan')}
          variant="primary"
          oversized
        />
        {activeTrip && (
          <BigButton
            label="Resume active trip"
            onPress={() => router.push('/trip')}
            variant="accent"
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  titleWrap: {
    minHeight: TOUCH_TARGET.min,
    justifyContent: 'center',
  },
  title: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    color: COLORS.primary,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  chip: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: 999,
  },
  chipText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
  },
  iconBtn: {
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  healthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  healthText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    flex: 1,
  },
  badgeGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  demoTag: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.white,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  simLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.white,
    backgroundColor: COLORS.out,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  body: {
    flex: 1,
  },
  mapWrap: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  zoomHint: {
    position: 'absolute',
    top: SPACING.md,
    alignSelf: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: 999,
  },
  zoomHintText: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.primary,
    fontWeight: '600',
  },
  recenterBtn: {
    position: 'absolute',
    right: SPACING.md,
    top: SPACING.md,
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: 24,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendCard: {
    position: 'absolute',
    left: SPACING.md,
    bottom: SPACING.md,
    backgroundColor: COLORS.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm,
    gap: 4,
  },
  listContent: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: SPACING.md,
    minHeight: TOUCH_TARGET.min,
    gap: SPACING.sm,
  },
  listInfo: {
    flex: 1,
    gap: 6,
  },
  listName: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  listRoutes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  stationPreview: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: 4,
  },
  stationPreviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  previewName: {
    fontSize: TYPOGRAPHY.bodyMin,
    fontWeight: '700',
    color: COLORS.primary,
  },
  previewSub: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  previewOutage: {
    fontSize: TYPOGRAPHY.caption,
    color: COLORS.out,
    fontWeight: '600',
  },
  bottomCard: {
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  searchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: TOUCH_TARGET.min,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: SPACING.md,
  },
  searchPlaceholder: {
    fontSize: TYPOGRAPHY.bodyMin,
    color: COLORS.textSecondary,
    flex: 1,
  },
});
