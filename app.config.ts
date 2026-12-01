import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || undefined;

  return {
    ...config,
    name: config.name ?? 'StepFree NYC',
    slug: config.slug ?? 'stepfree-nyc',
    ios: {
      ...config.ios,
      config: {
        ...(config.ios?.config ?? {}),
        ...(googleMapsApiKey ? { googleMapsApiKey } : {}),
      },
    },
    android: {
      ...config.android,
      config: {
        ...(config.android?.config ?? {}),
        ...(googleMapsApiKey
          ? {
              googleMaps: {
                ...(config.android?.config?.googleMaps ?? {}),
                apiKey: googleMapsApiKey,
              },
            }
          : {}),
      },
    },
  };
};
