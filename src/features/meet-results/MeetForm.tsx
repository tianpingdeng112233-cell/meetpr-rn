import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, View, type TextInputProps } from 'react-native';
import { ApiError } from '@/api/client';
import { lifts, useMeetDetail, useSaveMeet, type MeetDetail, type MeetInput } from '@/api/domains/meet-results';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import { useSessionStore } from '@/api/session';
import { AppButton, Card, Screen, TextField, useColors } from '@/design';
import { BrandSwitch } from '@/design/BrandSwitch';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { MEET_FEDERATIONS, parseMeetClass, weightClassesFor, type MeetFederation, type MeetSex } from '@/domain/meet/weight-class';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { DateWheel } from '@/features/onboarding/controls';
import { t, type TranslationKey } from '@/i18n';
import { AttemptGrid, AttemptPanel, nineAttempts } from './AttemptGrid';
import { bestAttempt, glPoints, meetTotal, validLift } from './scoring';
import { Copy, Pill, kg, page, row } from './ui';

function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={row}><Copy bold size={14} style={{ flex: 1 }}>{label}</Copy>
    <TextField accessibilityLabel={label} {...props} containerStyle={{ flex: 1.4 }}
      style={{ textAlign: 'right' }} /></View>;
}

export function MeetEntryScreen() {
  const { id, targetDate, targetClass } = useLocalSearchParams<{ id?: string; targetDate?: string; targetClass?: string }>();
  const router = useRouter();
  const student = useSessionStore(s => s.user?.id ?? '');
  const profile = useOnboardingProfile(student);
  const detail = useMeetDetail(student, id ?? '');
  const colors = useColors();
  return <Screen><View style={[row, { paddingHorizontal: 16, minHeight: 52 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('meet.close')} onPress={() => router.back()}
      style={{ width: 44, minHeight: 44, justifyContent: 'center' }}><MaterialCommunityIcons name="close" size={24} color={colors.textPrimary} /></Pressable>
    <Copy bold size={18} style={{ flex: 1, textAlign: 'center' }}>{t(id ? 'meet.edit' : 'meet.new')}</Copy>
    <View style={{ width: 44 }} />
  </View>
    {profile.isLoadingError || (id && detail.isLoadingError) ? <AppButton label={t('meet.retry')} onPress={() => {
      void profile.refetch(); if (id) void detail.refetch();
    }} /> : profile.isPending || (id && !detail.data) ? <ActivityIndicator /> :
      <MeetForm key={student + (id ?? 'new')} student={student} detail={detail.data} profileGender={profile.data?.gender ?? null}
        targetDate={targetDate} targetClass={targetClass} />}
  </Screen>;
}

function MeetForm({ student, detail, profileGender, targetDate, targetClass }: {
  student: string; detail?: MeetDetail; profileGender: string | null; targetDate?: string; targetClass?: string;
}) {
  const c = useColors();
  const router = useRouter();
  const today = localDateText(new Date());
  const target = parseMeetClass(targetClass);
  const [name, setName] = useState(detail?.name ?? '');
  const [date, setDate] = useState(detail?.meet_date ?? targetDate ?? today);
  const [dateOpen, setDateOpen] = useState(false);
  const [federation, setFed] = useState<MeetFederation>(detail?.federation ?? target?.federation ?? 'IPF');
  const [weightClass, setClass] = useState(detail?.weight_class ?? target?.weightClass ?? targetClass?.replace(/\s*kg$/i, '').trim() ?? '');
  const [gender, setGender] = useState<MeetSex | null>(null);
  const sex = profileGender ?? gender;
  const classes = (sex === 'female' || sex === 'male') ? weightClassesFor(federation, sex) :
    [...new Set([...weightClassesFor(federation, 'male'), ...weightClassesFor(federation, 'female')])].sort((a, b) => parseFloat(a) - parseFloat(b));
  const [bodyweight, setBodyweight] = useState(detail?.bodyweight_kg ? kg(detail.bodyweight_kg) : '');
  const [place, setPlace] = useState(detail?.place?.toString() ?? '');
  const [equipment, setEquipment] = useState<MeetInput['equipment']>(detail?.equipment ?? 'raw');
  const [mode, setMode] = useState<MeetInput['entry_mode']>(detail?.entry_mode ?? 'best');
  // Empty text still needs a decision; null is the athlete's explicit "No lift".
  const initialBest = (lift: typeof lifts[number]) => {
    if (!detail) return '';
    const saved = detail[`${lift}_best_kg`];
    return saved === null ? null : kg(saved);
  };
  const [best, setBest] = useState({ squat: initialBest('squat'), bench: initialBest('bench'), deadlift: initialBest('deadlift') });
  const [attempts, setAttempts] = useState(() => nineAttempts(detail?.attempts));
  const [lights, setLights] = useState(detail?.entry_mode === 'attempts' ? detail.lights_recorded : true);
  const [active, setActive] = useState<number | null>(null);
  const [error, setError] = useState('');
  const focused = useRef(true);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));
  const busy = useRef(false);
  const save = useSaveMeet(student, detail?.id);
  const result = (lift: typeof lifts[number]) => {
    if (mode === 'attempts') return bestAttempt(attempts.filter(a => a.lift === lift), lights);
    const text = best[lift];
    return text && validLift(text) ? Number(text) : null;
  };
  const total = meetTotal({ squat: result('squat'), bench: result('bench'), deadlift: result('deadlift') });
  const gl = glPoints(total, Number(bodyweight), sex, equipment);
  const invalid = (): TranslationKey | undefined => {
    if (!sex) return 'meet.gender';
    if (!name.trim()) return 'meet.name';
    const day = new Date(date + 'T12:00:00');
    if (localDateText(day) !== date || date > today) return 'meet.pastDate';
    if (!classes.includes(weightClass)) return 'meet.class';
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(bodyweight) || Number(bodyweight) <= 0) return 'meet.bw';
    if (place && (!/^\d+$/.test(place) || !Number.isSafeInteger(Number(place)) || Number(place) <= 0)) return 'meet.place';
    if (mode === 'best') {
      const incomplete = lifts.find(lift => best[lift] === '');
      if (incomplete) return 'meet.noBest';
      if (lifts.some(lift => best[lift] !== null && !validLift(best[lift]!))) return 'meet.weightRule';
    }
  };
  const submit = async () => {
    if (busy.current) return;
    const field = invalid();
    if (field) { setError(t('meet.invalid', [t(field)])); return; }
    setError('');
    Keyboard.dismiss();
    busy.current = true;
    const body: MeetInput = {
      name: name.trim(), meet_date: date, federation, weight_class: weightClass, bodyweight_kg: Number(bodyweight).toFixed(2),
      equipment, place: place ? Number(place) : null, entry_mode: mode, lights_recorded: mode === 'attempts' && lights,
      best: mode === 'best' ? best : null, from_target: detail?.from_target ?? !!targetDate, gender: profileGender ? null : gender,
      attempts: mode === 'best' ? [] : attempts.map(a => ({
        lift: a.lift, attempt_no: a.attempt_no, weight_kg: a.weight_kg,
        ...(lights ? { lights: a.lights! } : { good: a.good! }),
      })),
    };
    try {
      const saved = await save.mutateAsync(body);
      if (!focused.current) return;
      if (detail) router.back();
      else router.replace({ pathname: '/progress/meet', params: { id: saved.id, archived: '1' } });
    } catch (failure) {
      if (!focused.current) { busy.current = false; return; }
      const keys: Record<string, TranslationKey> = { name: 'meet.name', meet_date: 'meet.date', federation: 'meet.federation',
        weight_class: 'meet.class', bodyweight_kg: 'meet.bw', equipment: 'meet.gear', place: 'meet.place',
        gender: 'meet.gender', best: 'meet.best', attempts: 'meet.attempts' };
      const fields = failure instanceof ApiError ? failure.envelope?.fields?.map(f => keys[f]).filter(Boolean) : undefined;
      setError(fields?.length ? t('meet.invalid', [fields.map(f => t(f)).join(', ')]) : t('meet.saveError'));
      busy.current = false;
    }
  };
  return <View style={{ flex: 1 }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={page}>
      {!profileGender && <View style={row}><Copy bold>{t('meet.gender')}</Copy>{(['male', 'female'] as const).map(g =>
        <Pill key={g} label={t(`meet.${g}`)} selected={sex === g} onPress={() => setGender(g)} />)}</View>}
      <Card><Field label={t('meet.name')} placeholder={t('meet.name')} value={name} onChangeText={setName} />
        <Pressable accessibilityRole="button" onPress={() => setDateOpen(!dateOpen)} style={[row, { minHeight: 44 }]}>
          <Copy bold style={{ flex: 1 }}>{t('meet.date')}</Copy><Copy mono>{date}</Copy></Pressable>
        {dateOpen && <DateWheel value={date} onChange={setDate} maxDate={today} />}</Card>
      <Copy bold>{t('meet.federation')}</Copy><View style={row}>{MEET_FEDERATIONS.map(f =>
        <Pill key={f} label={f} selected={federation === f} onPress={() => { setFed(f); if (f !== federation) setClass(''); }} />)}</View>
      <Copy bold>{t('meet.class')}</Copy><View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, marginHorizontal: -3 }}>
        {classes.map(w => <View key={w} style={{ width: '25%', paddingHorizontal: 3 }}><Pill label={w} selected={w === weightClass} onPress={() => setClass(w)} /></View>)}</View>
      <Card style={{ gap: 8 }}><Field label={t('meet.bw')} placeholder="kg" value={bodyweight} keyboardType="decimal-pad" onChangeText={setBodyweight} />
        <View style={row}><Copy bold style={{ flexGrow: 1 }}>{t('meet.gear')}</Copy>{(['raw', 'equipped'] as const).map(eq =>
          <Pill key={eq} compact label={t(`meet.${eq}`)} selected={equipment === eq} onPress={() => setEquipment(eq)} />)}</View></Card>
      <View style={row}><Copy bold style={{ flex: 1 }}>{t('meet.result')}</Copy>{(['best', 'attempts'] as const).map(m =>
        <Pill key={m} compact label={t(`meet.${m}`)} selected={m === mode} onPress={() => setMode(m)} />)}</View>
      {mode === 'best' ? <Card style={{ gap: 6 }}>{lifts.map(lift => <View key={lift} style={row}>
        <View style={{ flex: 1 }}><Field label={t(`meet.${lift}`)} value={best[lift] ?? ''} placeholder="kg"
          keyboardType="decimal-pad" onChangeText={v => setBest(old => ({ ...old, [lift]: v }))} /></View>
        <Pill compact label={t('meet.noLift')} selected={best[lift] === null} onPress={() => setBest(old => ({ ...old, [lift]: old[lift] === null ? '' : null }))} />
      </View>)}</Card> : <>
        <View style={row}><Copy bold style={{ flex: 1 }}>{t('meet.recordLights')}</Copy>
          <BrandSwitch accessibilityLabel={t('meet.recordLights')} value={lights} thumbColor="#FFFFFF" onValueChange={enabled => {
            setAttempts(old => old.map(a => {
              const majority = (a.lights?.match(/w/g)?.length ?? 0) >= 2;
              if (!enabled) return { ...a, good: majority };
              return { ...a, lights: majority === a.good ? a.lights : a.good ? 'www' : 'rrr' };
            }));
            setLights(enabled);
          }} /></View>
        <AttemptGrid attempts={attempts} lights={lights} onPick={i => { Keyboard.dismiss(); setActive(i); }} /></>}
      <Card><Field label={t('meet.place')} placeholder={t('meet.optional')} value={place} keyboardType="number-pad" onChangeText={setPlace} /></Card>
    </ScrollView>
    <View style={{ backgroundColor: c.surfaceCard, padding: 14, borderTopWidth: 1, borderColor: c.borderSubtle, gap: 7 }}>
      <View style={row}><Copy bold muted>{t('meet.total')}</Copy><Copy mono bold gold size={22} style={{ flex: 1 }}>{kg(total)}</Copy>
        <Copy muted>GL</Copy><Copy mono bold>{gl ?? '—'}</Copy></View>
      {!detail && <View style={row}><MaterialCommunityIcons name="pencil-outline" size={15} color={c.textMuted} /><Copy muted size={12}>{t('meet.savedHint')}</Copy></View>}
      {!!error && <Copy accessibilityLiveRegion="polite" size={13} style={{ color: c.danger }}>{error}</Copy>}
      <AppButton label={t('meet.save')} loading={save.isPending} onPress={submit} />
    </View>
    {active !== null && <AttemptPanel key={active} attempt={attempts[active]} next={attempts[active + 1]} lights={lights}
      onClose={() => setActive(null)} onAccept={(a, advance) => {
        setAttempts(old => old.map((item, index) => index === active ? a : item));
        setActive(advance && active < 8 ? active + 1 : null);
      }} />}
  </View>;
}
