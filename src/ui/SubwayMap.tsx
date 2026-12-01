import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { hasGoogleMapsApiKey } from '@/services/places';
import type { StationStatus } from '@/types';
import { StatusChip } from './StatusChip';
import { COLORS } from './theme';

export interface MapLatLng {
  latitude: number;
  longitude: number;
}

export interface MapMarkerItem {
  id: string;
  latitude: number;
  longitude: number;
  status: StationStatus;
  accessibilityLabel: string;
  simulated?: boolean;
}

export interface MapPolylineItem {
  id: string;
  coordinates: MapLatLng[];
  color: string;
  width: number;
  dashed?: boolean;
}

export interface SubwayMapHandle {
  animateToRegion: (region: Region, durationMs?: number) => void;
  fitToCoordinates: (
    coordinates: MapLatLng[],
    options?: {
      edgePadding?: { top: number; right: number; bottom: number; left: number };
      animated?: boolean;
    },
  ) => void;
}

interface SubwayMapProps {
  initialRegion: Region;
  markers?: MapMarkerItem[];
  polylines?: MapPolylineItem[];
  userLocation?: MapLatLng | null;
  reduceMotion?: boolean;
  accessibilityLabel?: string;
  onRegionChangeComplete?: (region: Region) => void;
  onMarkerPress?: (id: string) => void;
  onMapPress?: () => void;
}

function buildLeafletHtml(initialRegion: Region): string {
  const initialJson = JSON.stringify({
    lat: initialRegion.latitude,
    lng: initialRegion.longitude,
  });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; background: #F6F8FA; }
    .sf-marker {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1.5px solid currentColor;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 11px;
      font-weight: 800;
      box-shadow: 0 1px 3px rgba(0,0,0,0.22);
      white-space: nowrap;
      transform: translate(-50%, -50%);
    }
    .sf-sim {
      background: #B91C1C;
      color: #FFFFFF;
      font-size: 9px;
      padding: 1px 4px;
      border-radius: 4px;
      margin-left: 2px;
    }
    .sf-user {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #2563EB;
      border: 2.5px solid #FFFFFF;
      box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.25);
      transform: translate(-50%, -50%);
    }
    .leaflet-control-attribution { font-size: 9px; opacity: 0.75; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    (function () {
      var init = ${initialJson};
      var map = L.map('map', { zoomControl: false, preferCanvas: true }).setView([init.lat, init.lng], 14);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        subdomains: 'abcd',
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap &copy; CARTO'
      }).addTo(map);

      var polyLayer = L.layerGroup().addTo(map);
      var markerLayer = L.layerGroup().addTo(map);
      var userLayer = L.layerGroup().addTo(map);

      var STATUS_STYLE = {
        'in-service': { color: '#15803D', bg: '#F0FDF4', glyph: '✓ OK' },
        'out': { color: '#B91C1C', bg: '#FEF2F2', glyph: '✕ X' },
        'unverified': { color: '#B45309', bg: '#FFFBEB', glyph: '! ?' }
      };

      function post(payload) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }

      function emitRegion() {
        var b = map.getBounds();
        var c = map.getCenter();
        post({
          type: 'regionChange',
          region: {
            latitude: c.lat,
            longitude: c.lng,
            latitudeDelta: Math.abs(b.getNorth() - b.getSouth()),
            longitudeDelta: Math.abs(b.getEast() - b.getWest())
          }
        });
      }

      map.on('moveend zoomend', emitRegion);
      map.on('click', function () { post({ type: 'mapPress' }); });

      window.__sfUpdate = function (data) {
        polyLayer.clearLayers();
        (data.polylines || []).forEach(function (p) {
          if (!p.coordinates || p.coordinates.length < 2) return;
          var latlngs = p.coordinates.map(function (pt) { return [pt.latitude, pt.longitude]; });
          L.polyline(latlngs, {
            color: p.color,
            weight: p.width || 4,
            opacity: 0.95,
            dashArray: p.dashed ? '8, 6' : null
          }).addTo(polyLayer);
        });

        markerLayer.clearLayers();
        (data.markers || []).forEach(function (m) {
          var st = STATUS_STYLE[m.status] || STATUS_STYLE.unverified;
          var simHtml = m.simulated ? '<span class="sf-sim">SIM</span>' : '';
          var html = '<div class="sf-marker" style="color:' + st.color + ';background:' + st.bg + ';">' + st.glyph + simHtml + '</div>';
          var icon = L.divIcon({ className: '', html: html, iconSize: [0, 0] });
          var marker = L.marker([m.latitude, m.longitude], { icon: icon });
          marker.on('click', function (ev) {
            L.DomEvent.stopPropagation(ev);
            post({ type: 'markerPress', id: m.id });
          });
          marker.addTo(markerLayer);
        });

        userLayer.clearLayers();
        if (data.userLocation) {
          var userIcon = L.divIcon({ className: '', html: '<div class="sf-user"></div>', iconSize: [0, 0] });
          L.marker([data.userLocation.latitude, data.userLocation.longitude], { icon: userIcon, interactive: false }).addTo(userLayer);
        }
      };

      window.__sfSetRegion = function (reg, animate) {
        var zoom = reg.latitudeDelta && reg.latitudeDelta > 0
          ? Math.max(11, Math.min(17, Math.round(Math.log2(360 / reg.latitudeDelta) - 1)))
          : 14;
        map.setView([reg.latitude, reg.longitude], zoom, { animate: !!animate });
      };

      window.__sfFitCoords = function (coords, animate) {
        if (!coords || coords.length < 2) return;
        var bounds = L.latLngBounds(coords.map(function (c) { return [c.latitude, c.longitude]; }));
        map.fitBounds(bounds, { padding: [36, 36], animate: !!animate });
      };

      emitRegion();
    })();
  </script>
</body>
</html>`;
}

export const SubwayMap = forwardRef<SubwayMapHandle, SubwayMapProps>(function SubwayMap(
  {
    initialRegion,
    markers = [],
    polylines = [],
    userLocation = null,
    reduceMotion = false,
    accessibilityLabel,
    onRegionChangeComplete,
    onMarkerPress,
    onMapPress,
  },
  ref,
) {
  const useGoogle = hasGoogleMapsApiKey();
  const nativeMapRef = useRef<MapView | null>(null);
  const webViewRef = useRef<WebView<Record<string, unknown>> | null>(null);
  const [webLoaded, setWebLoaded] = useState(false);

  const html = useMemo(() => buildLeafletHtml(initialRegion), [initialRegion]);

  useImperativeHandle(ref, () => ({
    animateToRegion: (region, durationMs = 300) => {
      if (useGoogle) {
        nativeMapRef.current?.animateToRegion(region, reduceMotion ? 0 : durationMs);
      } else {
        webViewRef.current?.injectJavaScript(
          `window.__sfSetRegion && window.__sfSetRegion(${JSON.stringify(region)}, ${!reduceMotion && durationMs > 0}); true;`,
        );
      }
    },
    fitToCoordinates: (coordinates, options) => {
      if (useGoogle) {
        nativeMapRef.current?.fitToCoordinates(coordinates, {
          ...options,
          animated: reduceMotion ? false : (options?.animated ?? true),
        });
      } else {
        webViewRef.current?.injectJavaScript(
          `window.__sfFitCoords && window.__sfFitCoords(${JSON.stringify(coordinates)}, ${!reduceMotion && (options?.animated ?? true)}); true;`,
        );
      }
    },
  }));

  useEffect(() => {
    if (useGoogle || !webLoaded) return;
    const payload = JSON.stringify({ markers, polylines, userLocation });
    webViewRef.current?.injectJavaScript(`window.__sfUpdate && window.__sfUpdate(${payload}); true;`);
  }, [useGoogle, webLoaded, markers, polylines, userLocation]);

  const handleWebMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        region?: Region;
        id?: string;
      };
      if (msg.type === 'regionChange' && msg.region && onRegionChangeComplete) {
        onRegionChangeComplete(msg.region);
      } else if (msg.type === 'markerPress' && msg.id && onMarkerPress) {
        onMarkerPress(msg.id);
      } else if (msg.type === 'mapPress' && onMapPress) {
        onMapPress();
      }
    } catch {
      // Ignore malformed webview bridge messages
    }
  };

  if (useGoogle) {
    return (
      <MapView
        ref={nativeMapRef}
        style={styles.fill}
        provider={PROVIDER_GOOGLE}
        initialRegion={initialRegion}
        showsUserLocation={userLocation !== null}
        showsMyLocationButton={false}
        onRegionChangeComplete={onRegionChangeComplete}
        onPress={onMapPress}
        accessibilityLabel={accessibilityLabel}
      >
        {polylines.map((poly) => (
          <Polyline
            key={poly.id}
            coordinates={poly.coordinates}
            strokeColor={poly.color}
            strokeWidth={poly.width}
            lineDashPattern={poly.dashed ? [6, 4] : undefined}
          />
        ))}
        {markers.map((marker) => (
          <Marker
            key={marker.id}
            coordinate={{ latitude: marker.latitude, longitude: marker.longitude }}
            accessibilityLabel={marker.accessibilityLabel}
            tracksViewChanges={false}
            onPress={() => onMarkerPress?.(marker.id)}
          >
            <StatusChip status={marker.status} compact simulated={marker.simulated} />
          </Marker>
        ))}
      </MapView>
    );
  }

  return (
    <View style={styles.fill} accessible accessibilityLabel={accessibilityLabel}>
      <WebView<Record<string, unknown>>
        ref={webViewRef}
        style={styles.fill}
        originWhitelist={['*']}
        source={{ html }}
        javaScriptEnabled
        domStorageEnabled
        onLoadEnd={() => setWebLoaded(true)}
        onMessage={handleWebMessage}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
});
