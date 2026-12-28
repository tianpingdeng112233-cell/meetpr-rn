import Feather from '@expo/vector-icons/Feather';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/navigation/student-visibility';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { t } from '@/i18n';
import { equipment, movement } from './labels';
import type { Filters } from './model';

export type ButtonColors = { background: string; border: string; text: string };

export function Action({ label, onPress, disabled, colors, testID, height = 56 }: {
  label: string; onPress: () => void; disabled?: boolean; colors?: ButtonColors; testID: string; height?: number;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="button" testID={testID} onPress={onPress} disabled={disabled}
    feedback={disabled ? 'none' : 'standard'} style={[s.button, { minHeight: height, paddingHorizontal: 20,
      backgroundColor: disabled ? c.bgDeep : colors?.background ?? c.softGoldButton,
      borderColor: disabled ? c.bgDeep : colors?.border ?? c.gold500 }]}>
    <Text style={{ ...font.body(17, 'semibold'), textAlign: 'center', color: disabled ? c.pickerMuted : colors?.text ?? c.finishInk }}>{label}</Text>
  </Pressable>;
}

function Chip({ label, selected, onPress, testID, sheet, filter }: {
  label: string; selected?: boolean; onPress: () => void; testID: string; sheet?: boolean; filter?: boolean;
}) {
  const c = useColors();
  const color = selected ? c.finishInk : c.textPrimary;
  return <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={[s.button, { minHeight: sheet ? 42 : 34, paddingHorizontal: sheet ? 15 : 13, borderRadius: sheet ? 11 : 20,
      backgroundColor: selected || filter ? c.softGoldButton : c.surfaceCard,
      borderColor: selected || filter ? c.gold500 : c.borderDefault }]}>
    {filter && <Feather name="filter" size={16} color={color} />}
    <Text style={{ ...font.body(sheet ? 15 : 14, 'semibold'), color }}>{label}</Text>
    {selected && !sheet && <Feather name="x" size={13} color={color} />}
  </Pressable>;
}

type FilterProps = { value: Filters; change: (value: Filters) => void };
export function FilterBar({ value, change, open }: FilterProps & { open: () => void }) {
  const quick = ['barbell', 'dumbbell', 'machine', 'cable'];
  if (value.equipment && !quick.includes(value.equipment)) quick.unshift(value.equipment);
  return <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
    style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }}>
    <Chip testID="picker-filter" label={t('picker.filter')} filter onPress={open} />
    {value.pattern && <Chip testID="clear-pattern" selected label={t(movement[value.pattern])} onPress={() => change({ equipment: value.equipment })} />}
    {quick.map(key => <Chip key={key} testID={'quick-' + key} label={t(equipment[key])} selected={key === value.equipment}
      onPress={() => change({ ...value, equipment: key === value.equipment ? undefined : key })} />)}
  </ScrollView>;
}

export function FilterSheet({ value, change, count, total, close, apply, colors }: FilterProps & {
  count: number; total: number; close: () => void; apply: () => void; colors?: ButtonColors;
}) {
  const c = useColors();
  function group(field: keyof Filters) {
    const options = field === 'equipment' ? equipment : movement;
    const all = t(field === 'equipment' ? 'picker.allEquipment' : 'picker.allPatterns');
    return <>
      <Text style={{ ...font.body(14, 'semibold'), color: c.textSecondary, marginTop: 18, marginBottom: 10 }}>{t(`picker.${field}`)}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['', ...Object.keys(options)].map(key => <Chip sheet key={key} testID={field + '-' + key}
          label={key ? t(options[key]) : all} selected={(value[field] ?? '') === key}
          onPress={() => change({ ...value, [field]: key || undefined })} />)}
      </View>
    </>;
  }
  return <Modal transparent onRequestClose={close} statusBarTranslucent>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.modalShadow }}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('history.close')} />
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: c.bgBase, maxHeight: '92%', borderTopLeftRadius: 26, borderTopRightRadius: 26 }}>
        <View style={{ alignSelf: 'center', marginVertical: 9, height: 5, width: 38, borderRadius: 3, backgroundColor: c.borderStrong }} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable style={[s.button, { backgroundColor: c.surfaceCard, borderColor: c.borderDefault, minHeight: 40, paddingHorizontal: 18 }]}
              disabled={!value.pattern && !value.equipment} accessibilityRole="button" testID="filter-reset" onPress={() => change({})}>
              <Text style={{ ...font.body(15, 'semibold'), color: c.textPrimary }}>{t('picker.reset')}</Text>
            </Pressable>
            <Text style={{ ...font.body(17, 'bold'), color: c.textPrimary }}>{t('picker.filter')}</Text>
            <Pressable style={[s.button, { backgroundColor: c.surfaceCard, borderColor: c.borderDefault, minHeight: 40, paddingHorizontal: 18 }]}
              accessibilityRole="button" testID="filter-done" onPress={apply}>
              <Text style={{ ...font.body(15, 'semibold'), color: c.textPrimary }}>{t('picker.done')}</Text>
            </Pressable>
          </View>
          {group('equipment')}
          {group('pattern')}
          <View style={{ height: 26 }} />
          <Action testID="filter-apply" colors={colors} height={52} disabled={!total} onPress={apply}
            label={count ? t('picker.show', [count]) : total ? t('picker.elsewhere', [total]) : t('picker.noneFiltered')} />
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 32, borderWidth: 1.3 },
});
