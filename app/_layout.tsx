import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedPoller } from '@/feeds/poller';
import { useStepFreeStore } from '@/state/store';
import { COLORS } from '@/ui/theme';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if splash screen was already hidden
});

export default function RootLayout() {
  const applyFeedSuccess = useStepFreeStore((s) => s.applyFeedSuccess);
  const applyFeedError = useStepFreeStore((s) => s.applyFeedError);
  const recomputeStatuses = useStepFreeStore((s) => s.recomputeStatuses);
  const pollerRef = useRef<FeedPoller | null>(null);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {
      // Ignore splash hide errors in non-native environments
    });
  }, []);

  useEffect(() => {
    const poller = new FeedPoller({
      onSuccess: (result) => applyFeedSuccess(result),
      onError: (err) => applyFeedError(err.message),
    });
    pollerRef.current = poller;
    poller.start(true);

    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        poller.start(true);
      } else {
        poller.stop();
      }
    };

    const sub = AppState.addEventListener('change', handleAppState);
    const staleTimer = setInterval(() => {
      recomputeStatuses();
    }, 15_000);

    return () => {
      sub.remove();
      clearInterval(staleTimer);
      poller.stop();
    };
  }, [applyFeedSuccess, applyFeedError, recomputeStatuses]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.background },
          headerTintColor: COLORS.primary,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: COLORS.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="plan" options={{ title: 'Plan step-free trip' }} />
        <Stack.Screen name="results" options={{ title: 'Step-free routes' }} />
        <Stack.Screen name="trip" options={{ title: 'Active trip' }} />
        <Stack.Screen name="station/[id]" options={{ title: 'Station elevators' }} />
        <Stack.Screen
          name="report"
          options={{ title: 'Report elevator status', presentation: 'modal' }}
        />
        <Stack.Screen name="settings" options={{ title: 'Settings & About' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
