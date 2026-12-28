import Feather from '@expo/vector-icons/Feather';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/navigation/student-visibility';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { getLocale, t } from '@/i18n';
import { modes, type CalendarMode } from './viewport';

function ViewIcon({ mode, color }: { mode: CalendarMode; color: string }) {
  return <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
    {mode === 'names' ? <Rect x={3} y={9.5} width={18} height={5} rx={2.5} /> :
      mode === 'list' ? <><Rect x={4} y={4} width={16} height={8} rx={2} /><Path d="M4 16h16M4 20h16" /></>
        : <>{[4, 13].map(y => <Rect key={y} x={3} y={y} width={18} height={mode === 'detail' ? 7 : 5.5} rx={2} />)}
          {mode === 'detail' && <Path d="M6 7.5h9M6 16.5h6" />}</>}
  </Svg>;
}

export function monthName(month: string) {
  const value = Number(month.slice(5));
  return getLocale() === 'en' ? new Date(2026, value - 1, 1).toLocaleDateString('en', { month: 'short' })
    : t('student.calendar.monthLabel', [value]);
}

export function Controls({ month, months, mode, onBack, choose, switchMode, right }: {
  month: string; months: string[]; mode: CalendarMode; onBack?: () => void;
  choose: (month: string) => void; switchMode: (mode: CalendarMode) => void; right?: ReactNode;
}) {
  const c = useColors();
  const [menu, setMenu] = useState<'mode' | 'month'>();
  const [year, setYear] = useState(0);
  const [height, setHeight] = useState(67);
  const close = () => setMenu(undefined);
  const white = { backgroundColor: c.surfaceCard, borderColor: c.calendarLine };
  function arrow(next: boolean) {
    const target = year + (next ? 1 : -1);
    return <Pressable accessibilityRole="button" accessibilityLabel={t(next ? 'history.nextYear' : 'history.previousYear')}
      testID={next ? 'next-year' : 'previous-year'} style={[s.pill, white, { width: 52 }]}
      disabled={!months.some(key => key.startsWith(String(target)))} onPress={() => setYear(target)}>
      <Feather name={next ? 'chevron-right' : 'chevron-left'} size={18} color={c.textPrimary} />
    </Pressable>;
  }
  return <View style={[s.row, { paddingLeft: onBack ? 6 : 18, paddingRight: 14, paddingTop: 4, paddingBottom: 8, flexWrap: 'wrap' }]}
    onLayout={e => setHeight(e.nativeEvent.layout.height)}>
    {onBack && <Pressable accessibilityRole="button" hitSlop={2} onPress={onBack} accessibilityLabel={t('meet.back')}
      style={{ width: 40, height: 48, justifyContent: 'center', alignItems: 'center' }}>
      <Feather name="chevron-left" size={22} color={c.textPrimary} />
    </Pressable>}
    <Pressable accessibilityRole="button" testID="calendar-month" accessibilityHint={t('history.monthPicker')}
      onPress={() => { setYear(Number(month.slice(0, 4))); setMenu('month'); }}>
      <Text style={{ ...font.body(13.5, 'medium'), color: c.textMuted }}>{t('history.yearLabel', [month.slice(0, 4)])}</Text>
      <View style={[s.row, { gap: 5 }]}>
        <Text style={{ ...font.display(29), color: c.textPrimary }}>{monthName(month)}</Text>
        <Feather name="chevron-down" size={20} color={c.textSecondary} />
      </View>
    </Pressable>
    <View style={[s.row, { gap: 9, marginLeft: 'auto', flexWrap: 'wrap' }]}>
      <Pressable accessibilityRole="button" accessibilityHint={t('history.display')} testID="calendar-mode"
        style={[s.pill, white]} onPress={() => setMenu('mode')}>
        <ViewIcon mode={mode} color={c.textPrimary} />
        <Text style={{ ...font.body(15.5, 'semibold'), color: c.textPrimary }}>{t(`history.${mode}`)}</Text>
        <Feather name="chevron-down" size={16} color={c.textSecondary} />
      </Pressable>
      {right}
    </View>
    {menu && <Modal transparent onRequestClose={close} statusBarTranslucent>
      <SafeAreaView edges={menu === 'month' ? ['top'] : undefined} style={{ flex: 1, backgroundColor: menu === 'month' ? c.modalShadow : 'transparent', justifyContent: menu === 'month' ? 'flex-end' : 'flex-start' }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('history.close')} />
        {menu === 'mode' ? <ScrollView style={[s.menu, { marginTop: height - 4, backgroundColor: c.surfaceElevated }]}>
          {modes.map(key => {
            const active = key === mode, color = active ? c.goldText : c.textPrimary;
            return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} testID={'mode-' + key} key={key}
              onPress={() => { close(); switchMode(key); }} style={[s.row, { minHeight: 48, gap: 8, borderTopWidth: key === 'list' ? 1 : 0, borderColor: c.borderDefault }]}>
              <View style={{ width: 16 }}>{active && <Feather name="check" size={16} color={color} />}</View>
              <ViewIcon mode={key} color={color} />
              <Text style={{ ...font.body(16, 'semibold'), flexShrink: 1, color }}>{t(`history.${key}`)}</Text>
            </Pressable>;
          })}
        </ScrollView> : <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: c.bgBase }]}><ScrollView style={{ flexGrow: 0 }}>
          <View style={{ width: 38, height: 5, backgroundColor: c.borderStrong, borderRadius: 3, alignSelf: 'center', marginVertical: 8 }} />
          <View style={[s.row, { justifyContent: 'space-between', marginBottom: 15 }]}>
            {arrow(false)}
            <Text style={{ ...font.body(17, 'bold'), color: c.textPrimary }}>{t('history.yearLabel', [year])}</Text>
            {arrow(true)}
          </View>
          {[0, 4, 8].map(start => <View key={start} style={[s.row, { gap: 8, marginBottom: 8 }]}>
            {[1, 2, 3, 4].map(index => {
              const key = year + '-' + String(start + index).padStart(2, '0');
              const active = key === month;
              return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: active }} testID={'month-' + key}
                disabled={!months.includes(key)} onPress={() => { close(); choose(key); }}
                style={[s.month, white, active && { backgroundColor: c.softGoldButton, borderColor: c.gold500 }]}>
                <Text style={{ ...font.body(15, 'semibold'), color: active ? c.finishInk : c.textPrimary }}>{monthName(key)}</Text>
              </Pressable>;
            })}
          </View>)}
        </ScrollView></SafeAreaView>}
      </SafeAreaView>
    </Modal>}
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 42, gap: 6,
    paddingHorizontal: 11, borderRadius: 22, borderWidth: 1 },
  menu: { alignSelf: 'flex-end', flexGrow: 0, elevation: 12, width: 196, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 20, marginRight: 14 },
  sheet: { flexGrow: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 18, paddingBottom: 22 },
  month: { minHeight: 50, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 11 },
});
