import { StyleSheet, Text, View } from 'react-native';
import { BUNDLED_GRAPH } from '@/routing/bundledGraph';

interface LineBulletProps {
  routeId: string;
  size?: 'sm' | 'md';
}

export function LineBullet({ routeId, size = 'md' }: LineBulletProps) {
  const meta = BUNDLED_GRAPH.routes[routeId];
  const label = meta?.shortName ?? routeId;
  const bg = meta?.color ?? '#12263F';
  const fg = meta?.textColor ?? '#FFFFFF';
  const dim = size === 'sm' ? 24 : 30;

  return (
    <View
      accessible
      accessibilityLabel={`${label} train`}
      style={[
        styles.bullet,
        {
          backgroundColor: bg,
          minWidth: dim,
          minHeight: dim,
          borderRadius: dim / 2,
          paddingHorizontal: 6,
          paddingVertical: 2,
        },
      ]}
    >
      <Text style={[styles.text, { color: fg, fontSize: size === 'sm' ? 12 : 15 }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bullet: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontWeight: '800',
    textAlign: 'center',
  },
});
