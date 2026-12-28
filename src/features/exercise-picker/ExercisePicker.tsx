import Feather from '@expo/vector-icons/Feather';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { t } from '@/i18n';
import { Action, FilterBar, FilterSheet, type ButtonColors } from './Filters';
import { categoryName, description } from './labels';
import {
  buildPicker, filterPicker, sections, toggleSelection, type BlockedExercises,
  type Category, type Filters, type PickerExercise, type PickerItem, type PracticeCounts,
} from './model';

export type ExercisePickerProps = {
  exercises: readonly PickerExercise[];
  counts?: PracticeCounts;
  blocked?: BlockedExercises;
  title: string;
  /** Supplying this callback turns the title into a controlled field. */
  onTitleChange?: (value: string) => void;
  /** Shown while the editable title is empty, such as a name derived from the selection. */
  titlePlaceholder?: string;
  /** Replaces the close button, title and feedback row, for example on a tab page. */
  header?: ReactNode;
  searchPlaceholder: string;
  initialSearch?: string;
  initialSelected?: readonly string[];
  onSelectionChange?: (ids: readonly string[]) => void;
  confirmLabel: (count: number) => string;
  emptyLabel: string;
  confirmDisabled?: boolean;
  buttonColors?: ButtonColors;
  onConfirm: (ids: readonly string[]) => void;
  onClose?: () => void;
  onFeedback: (missingQuery?: string) => void;
  /** Space occupied by an overlaid tab bar, including the system inset. */
  bottomInset?: number;
  loading?: boolean;
  /** Provide while the catalog has failed. */
  onRetry?: () => void;
};

const noCounts = {};
const prefix: Partial<Record<Category, string>> = { squat: 'S ', bench: 'B ', deadlift: 'D ' };

// The rail is a fixed 128 wide. Beyond this a category wraps to one character per line.
const railScale = 1.12;

function Rail({ current, select, result, frequent }: {
  current: Category; select: (category: Category) => void; result: ReturnType<typeof filterPicker>; frequent: boolean;
}) {
  const c = useColors();
  function button(category: Category) {
    const active = category === current;
    const count = result.available[category] ?? 0;
    // Everything and Frequent keep their totals; only a real category says how many are picked there.
    const selected = category === 'all' || category === 'frequent' ? 0 : result.selected[category];
    return <Pressable key={category} testID={'category-' + category} accessibilityRole="button" accessibilityState={{ selected: active }}
      onPress={() => select(category)} style={[s.row, { minHeight: 54, paddingHorizontal: 12, borderLeftWidth: 3,
        borderBottomWidth: 1, borderBottomColor: c.borderHairline, borderLeftColor: active ? c.gold500 : c.bgBase,
        backgroundColor: active ? c.surfaceCard : c.bgBase }]}>
      <Text maxFontSizeMultiplier={railScale} style={{ flex: 1, ...font.body(15.5, active ? 'semibold' : 'regular'), letterSpacing: 0.3,
        color: active ? c.goldText : count ? c.textPrimary : c.pickerMuted }}>{prefix[category]}{categoryName(category)}</Text>
      {selected ? <Text maxFontSizeMultiplier={railScale} style={{ ...font.mono(12, 'bold'), color: c.inkOnGold, backgroundColor: c.gold500,
        minWidth: 18, textAlign: 'center', borderRadius: 12, paddingHorizontal: 4 }}>{selected}</Text>
        : <Text maxFontSizeMultiplier={railScale} style={{ ...font.mono(12.5), color: active ? c.goldText : c.pickerMuted }}>{count}</Text>}
    </Pressable>;
  }
  return <ScrollView style={{ width: 128, flexGrow: 0 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
    {frequent && button('frequent')}
    {button('all')}
    {sections.map(([heading, keys]) => <View key={heading}>
      <Text maxFontSizeMultiplier={railScale} style={{ ...font.body(12), color: c.pickerMuted, paddingTop: 18, paddingLeft: 15, paddingBottom: 7 }}>{t(heading)}</Text>
      {keys.map(button)}
    </View>)}
  </ScrollView>;
}

function ExerciseRow({ item, selected, subtitle, onPress }: {
  item: PickerItem; selected: boolean; subtitle?: string; onPress: () => void;
}) {
  const c = useColors();
  return <Pressable testID={'exercise-' + item.id} onPress={onPress} accessibilityRole={subtitle ? 'button' : 'checkbox'}
    accessibilityState={subtitle ? {} : { checked: selected }} style={[s.row, s.item, {
      borderColor: c.borderHairline, backgroundColor: selected ? c.pickerSelected : c.surfaceCard }]}>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ ...font.body(16, 'semibold'), letterSpacing: 0.7, color: subtitle ? c.textDisabled : c.textPrimary }}>{item.label}</Text>
      <Text style={{ ...font.body(13), letterSpacing: 0.2, color: subtitle ? c.pickerMuted : c.textSecondary }}>{subtitle ?? description(item)}</Text>
    </View>
    {!subtitle && <View style={[s.check, { backgroundColor: selected ? c.gold500 : c.surfaceCard, borderColor: selected ? c.gold500 : c.borderStrong }]}>
      {selected && <Feather name="check" size={16} color={c.inkOnGold} />}
    </View>}
  </Pressable>;
}

export function ExercisePicker(props: ExercisePickerProps) {
  const c = useColors();
  const { exercises, counts = noCounts, blocked, onClose, onFeedback, onTitleChange, onRetry, bottomInset } = props;
  const picker = useMemo(() => buildPicker(exercises, counts), [exercises, counts]);
  const labels = useMemo(() => new Map(picker.all.map(x => [x.id, x.label])), [picker]);
  const [selection, setSelection] = useState(() => [...new Set(props.initialSelected)]);
  const ids = useMemo(() => selection.filter(id => labels.has(id) && !blocked?.[id]), [selection, labels, blocked]);
  const checked = useMemo(() => new Set(ids), [ids]);
  const [chosen, select] = useState<Category>();
  const category = chosen === 'frequent' && !picker.frequent.length ? 'all' : chosen ?? picker.initial;
  const [search, setSearch] = useState(props.initialSearch ?? '');
  const term = search.trim();
  const [filters, change] = useState<Filters>({});
  const [open, show] = useState(false);
  const [hint, notify] = useState<{ message: string }>();
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => notify(undefined), 2600);
    return () => clearTimeout(timer);
  }, [hint]);
  const result = useMemo(() => filterPicker(picker, category, term, filters, ids), [picker, category, term, filters, ids]);
  function toggle(id: string) {
    const next = toggleSelection(ids, id, blocked);
    if (next.message) return notify({ message: next.message });
    setSelection([...next.ids]);
    props.onSelectionChange?.(next.ids);
  }
  const filtered = !!(filters.pattern || filters.equipment);
  const title = { ...font.body(17, 'bold'), color: c.textPrimary, textAlign: 'center' as const };
  return <SafeAreaView edges={bottomInset == null ? ['top', 'bottom'] : ['top']} style={{ flex: 1, backgroundColor: c.bgBase }}><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
    {props.header ?? <View style={[s.row, { marginHorizontal: 14, marginTop: 4, marginBottom: 12 }]}>
      <View style={{ width: 88 }}>
        {onClose && <Pressable accessibilityLabel={t('history.close')} accessibilityRole="button" onPress={onClose}
          style={[s.close, { backgroundColor: c.surfaceCard }]}><Feather name="x" size={20} color={c.textPrimary} /></Pressable>}
      </View>
      {onTitleChange ? <View style={[s.row, { flex: 1, justifyContent: 'center', gap: 5 }]}>
        <TextInput testID="picker-title" value={props.title} onChangeText={onTitleChange} maxLength={12}
          placeholder={props.titlePlaceholder} placeholderTextColor={c.textPrimary}
          accessibilityLabel={props.title || props.titlePlaceholder} style={{ ...title, flexShrink: 1, minWidth: 34, minHeight: 44, padding: 0 }} />
        <Feather name="edit-2" size={15} color={c.textMuted} importantForAccessibility="no" />
      </View> : <Text style={{ ...title, flex: 1 }}>{props.title}</Text>}
      <Pressable accessibilityRole="button" style={[s.row, s.feedback, { backgroundColor: c.softGoldButton, borderColor: c.gold500 }]}
        onPress={() => onFeedback()}>
        <Feather name="message-square" size={17} color={c.finishInk} />
        <Text style={{ ...font.body(15, 'semibold'), color: c.finishInk }}>{t('profile.feedback')}</Text>
      </Pressable>
    </View>}
    <View style={[s.row, s.search, { backgroundColor: c.surfaceCard }]}>
      <Feather name="search" size={17} color={c.textSecondary} />
      <TextInput style={{ flex: 1, ...font.body(16), color: c.textPrimary }} value={search} onChangeText={setSearch}
        placeholder={props.searchPlaceholder} accessibilityLabel={props.searchPlaceholder} placeholderTextColor={c.textMuted} />
      {!!search && <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('picker.clear')}>
        <Feather name="x" size={18} color={c.pickerMuted} />
      </Pressable>}
    </View>
    <FilterBar value={filters} change={change} open={() => { Keyboard.dismiss(); show(true); }} />
    <Text style={{ ...font.body(13), color: c.textSecondary, marginHorizontal: 18, marginVertical: 10 }}>{t('picker.count', [result.items.length])}</Text>
    <View style={{ flexDirection: 'row', flex: 1 }}>
      {!term && <Rail current={category} select={select} frequent={!!picker.frequent.length} result={result} />}
      <FlatList key={JSON.stringify([category, term, filters])} style={{ flex: 1, backgroundColor: c.surfaceCard }}
        data={result.items} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" windowSize={7}
        renderItem={({ item }) => <ExerciseRow item={item} selected={checked.has(item.id)} subtitle={blocked?.[item.id]?.subtitle}
          onPress={() => toggle(item.id)} />}
        ListEmptyComponent={<View style={{ alignItems: 'center', paddingHorizontal: 12, paddingTop: 56, gap: 16 }}>
          {props.loading ? <ActivityIndicator color={c.gold500} /> : onRetry ?
            <Action label={t('student.bindGateView.copy003')} onPress={onRetry} testID="retry" /> : <>
              <View style={[s.close, { backgroundColor: c.pickerTray, width: 64, height: 64, borderRadius: 32 }]}>
                <Feather name="search" size={24} color={c.goldText} />
              </View>
              <Text style={{ ...font.body(19, 'bold'), color: c.textPrimary }}>{term && !filtered ? t('picker.none', [term]) : t('picker.noneFiltered')}</Text>
              {term && !filtered ? <Action testID="missing-exercise" height={50} label={t('picker.tellUs')} onPress={() => onFeedback(term)} />
                : <Action testID="clear-filter" height={50} label={t('picker.clearFilter')} onPress={() => { change({}); if (!filtered) select('all'); }} />}
            </>}
        </View>} />
      {hint && <View pointerEvents="none" style={[s.hint, { backgroundColor: c.textPrimary }]}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ ...font.body(14), color: c.surfaceCard }}>{hint.message}</Text>
      </View>}
    </View>
    {(!!onClose || !!ids.length) && <View style={{ paddingHorizontal: 18, paddingVertical: 12, gap: 11, borderTopWidth: 1, borderColor: c.borderDefault }}>
      {!!ids.length && <FlatList data={ids} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        keyExtractor={id => id} renderItem={({ item }) => <Pressable accessibilityRole="button" testID={'remove-' + item}
          style={[s.row, s.tray, { backgroundColor: c.pickerTray }]} onPress={() => toggle(item)}>
          <Text style={{ ...font.body(13.5, 'semibold'), color: c.goldText }}>{labels.get(item)}</Text>
          <Feather name="x" size={14} color={c.goldText} />
        </Pressable>} />}
      <Action testID="picker-confirm" colors={props.buttonColors} disabled={!ids.length || props.confirmDisabled}
        label={ids.length ? props.confirmLabel(ids.length) : props.emptyLabel} onPress={() => props.onConfirm(ids)} />
    </View>}
    {!!bottomInset && <View style={{ height: bottomInset }} />}
    {open && <FilterSheet value={filters} change={change} count={result.items.length} total={result.total}
      colors={props.buttonColors} close={() => show(false)} apply={() => {
        if (!result.items.length && result.total) select('all');
        show(false);
      }} />}
  </KeyboardAvoidingView></SafeAreaView>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  feedback: { minWidth: 88, minHeight: 44, borderWidth: 1.3, borderRadius: 22, justifyContent: 'center', gap: 6, paddingHorizontal: 9 },
  search: { marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 16, gap: 10, minHeight: 46, borderRadius: 15 },
  item: { minHeight: 64, paddingHorizontal: 14, paddingVertical: 10, gap: 10, borderBottomWidth: 1 },
  check: { width: 25, height: 25, borderRadius: 13, borderWidth: 1.4, alignItems: 'center', justifyContent: 'center' },
  tray: { paddingHorizontal: 12, minHeight: 34, borderRadius: 17, gap: 5, marginRight: 8 },
  hint: { position: 'absolute', bottom: 24, alignSelf: 'flex-end', left: '10%', right: '10%', padding: 12, borderRadius: 24, alignItems: 'center' },
});
