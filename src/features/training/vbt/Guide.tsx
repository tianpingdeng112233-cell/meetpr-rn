import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { font } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { Pill } from './Controls';

export function Guide({ dismiss, proceed }: { dismiss: () => void; proceed: (skip: boolean) => void }) {
  const [skip, setSkip] = useState(false);
  const { bottom } = useSafeAreaInsets();
  return <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0B0C0E8C' }}>
    <Pressable accessible={false} feedback="none" style={StyleSheet.absoluteFill} onPress={dismiss} />
    <ScrollView style={{ flexGrow: 0, backgroundColor: 'white', borderTopLeftRadius: 26, borderTopRightRadius: 26 }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: bottom + 20, gap: 16 }}>
      <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: '#D5D7DD', alignSelf: 'center' }} />
      <Text accessibilityRole="header" style={{ ...font.body(21, 'bold'), color: '#111318', textAlign: 'center' }}>{t('vbt.guide')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Svg width="40%" height={144} viewBox="0 0 144 144">
          <Rect width={144} height={144} rx={16} fill="#23272D" />
          <Path d="M18 126H126 M26 125V14H40 M119 125V14H104" stroke="#56606A" strokeWidth={4} />
          <Circle cx={86} cy={25} r={11} fill="#CBD5E1" />
          <Path d="M81 42L60 83L92 95L79 120H98" stroke="#CBD5E1" strokeWidth={10} strokeLinejoin="round" fill="none" />
          <Circle cx={66} cy={48} r={26} fill="#14161C" stroke="#66717E" strokeWidth={4} />
          <Circle cx={66} cy={48} r={8} fill="#CBD5E1" />
          <Circle cx={66} cy={48} r={33} fill="none" stroke="#FFB800" strokeWidth={3} />
        </Svg>
        <View style={{ flex: 1, gap: 14 }}>
          {(['vbt.side', 'vbt.steady', 'vbt.frame'] as const).map(key => <View key={key} style={styles.row}>
            <MaterialCommunityIcons name="check-circle" size={20} color="#B45309" />
            <Text style={styles.label}>{t(key)}</Text>
          </View>)}
        </View>
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: skip }} onPress={() => setSkip(!skip)}
        style={[styles.row, { minHeight: 44, alignSelf: 'center' }]}>
        <MaterialCommunityIcons name={skip ? 'checkbox-marked' : 'checkbox-blank-outline'} color="#9A4A06" size={22} />
        <Text style={styles.label}>{t('vbt.skip')}</Text>
      </Pressable>
      <Pill label={t('vbt.ok')} kind="light" onPress={() => proceed(skip)} />
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { ...font.body(15, 'semibold'), color: '#111318', flexShrink: 1 },
});
