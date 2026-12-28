import { expect, jest, test } from '@jest/globals';
import { Circle, Text as SvgText } from 'react-native-svg';
import { act } from 'react-test-renderer';
import { AccessibilityInfo, Alert, Image, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { client, render, renderer, buttons, button, textOf, texts, mockNavigate, mockParams } from '@/features/history/test-support/progress-screen';
import { meetRepository, type MeetDetail } from '@/api/domains/meet-results';
import { onboardingRepository, useOnboardingProfile } from '@/api/domains/onboarding';
import { bodyWeightsRepository } from '@/api/domains/body-weights';
import { buildDemoSeed, offsetDate } from '@/demo/seed';
import { localDay } from '@/domain/coach/detail-week';
import { MeetWeightStrip } from '@/features/training/MeetWeightStrip';
import { Card } from '@/design';
import { ColorSchemeProvider } from '@/design/theme';
import { MeetGrowthRow } from '../MeetEntries';
import { MeetScreen, MeetsScreen } from '../MeetPages';
import { MeetEntryScreen } from '../MeetForm';
import { AttemptGrid, nineAttempts } from '../AttemptGrid';
import { t } from '@/i18n';

// Resolve Metro's density-independent names to the actual app assets for Jest.
jest.mock('../../../../assets/images/meet/medal-ridges.png', () => ({
  uri: require.resolve('../../../../assets/images/meet/medal-ridges@3x.png'),
}), { virtual: true });
jest.mock('../../../../assets/images/meet/medal-laurel.png', () => ({
  uri: require.resolve('../../../../assets/images/meet/medal-laurel@3x.png'),
}), { virtual: true });

const result: MeetDetail = { id: 'meet', name: 'Open', meet_date: '2026-10-01', federation: 'IPF', weight_class: '76',
  equipment: 'raw', place: null, entry_mode: 'best', squat_best_kg: '192.50', bench_best_kg: '100', deadlift_best_kg: '220',
  total_kg: '512.50', gl_points: '101.42', is_total_pr: true, bodyweight_kg: '75.40', lights_recorded: false,
  from_target: true, attempts: [], records: { total: false, squat: false, bench: false, deadlift: false }, previous_total_delta_kg: null };

const events = ['three_lift', 'bench', 'deadlift'] as const;

const tap = (label: string) => act(() => button(label).props.onPress());
const field = (label: string, v: string) => act(() => renderer.root.findAllByType(TextInput)
  .find(input => input.props.accessibilityLabel === label)!.props.onChangeText(v));
async function save() {
  await act(async () => { await button(t('meet.save')).props.onPress(); });
}

test('target entry requires missing sex, previews the meet total and GL and opens the new receipt', async () => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [], target: null });
  mockParams.mockReturnValue({ targetDate: result.meet_date, targetClass: 'IPF · 76 kg' });
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  expect(texts()).not.toContain('Event');
  expect(texts()).toContain(t('meet.savedHint'));
  await save();
  expect(submit).not.toHaveBeenCalled();
  tap(t('meet.female'));
  field(t('meet.name'), result.name);
  field(t('meet.bw'), '75.40');
  field(t('meet.squat'), '192.5'); field(t('meet.bench'), '100'); field(t('meet.deadlift'), '220');
  expect(texts()).toEqual(expect.arrayContaining(['512.5', '101.42']));
  await save();
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    gender: 'female', from_target: true, meet_date: result.meet_date, federation: 'IPF', weight_class: '76',
    best: { squat: '192.5', bench: '100', deadlift: '220' }, entry_mode: 'best', attempts: [],
  }), undefined);
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/progress/meet', params: { id: result.id, archived: '1' } });
  expect(submit.mock.calls[0][0]).not.toHaveProperty('event');
});

test('editing an old meet keeps every lift while switching and sends just the selected best', async () => {
  mockParams.mockReturnValue({ id: result.id });
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [result], target: null });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(result);
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  expect(button('Three-lift')?.props.accessibilityState.selected).toBe(true);
  expect(button('Bench only')).toBeUndefined();
  tap('Female');
  field('Place', '2');
  tap('Single-lift');
  expect(button('Bench only').props.accessibilityState.selected).toBe(true);
  field('Bench', '105');
  expect(texts()).toContain('80.87');
  expect(texts()).not.toContain('Squat');
  tap('Deadlift only');
  expect(texts()).toContain('220');
  expect(texts()).not.toContain('GL');
  field('Deadlift', '222.5');
  tap('Three-lift');
  expect(texts()).toContain('520');
  tap('Single-lift');
  await save();
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    event: 'bench', name: 'Open', meet_date: result.meet_date, place: 2, equipment: 'raw', weight_class: '76',
    best: { squat: null, bench: '105', deadlift: null }, attempts: [],
  }), result.id);
});

test('editing with the meet keypad moves to the next attempt and sends manual decisions without lights', async () => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [], target: null });
  mockParams.mockReturnValue({ id: result.id });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(result);
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  expect(texts()).not.toContain(t('meet.savedHint'));
  const prefill = (label: string) => renderer.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)?.props.value;
  expect(prefill(t('meet.squat'))).toBe('192.5');
  expect(prefill(t('meet.bench'))).toBe('100');
  expect(prefill(t('meet.bw'))).toBe('75.4');
  tap(t('meet.female'));
  tap(t('meet.attempts'));
  const first = buttons().find(node => node.props.accessibilityLabel?.startsWith('Squat First attempt'));
  act(() => first!.props.onPress());
  tap('1'); tap('9'); tap('0');
  tap('Left White');
  tap('Head White');
  tap(t('meet.next'));
  expect(texts()).toContain('Squat · Second attempt');
  tap('2'); tap('0'); tap('0'); tap(t('meet.done'));
  act(() => renderer.root.findByType(Switch).props.onValueChange(false));
  await save();
  const [body, id] = submit.mock.calls[0];
  expect(id).toBe(result.id);
  expect(body.attempts).toHaveLength(9);
  expect(body.attempts[0]).toEqual({ lift: 'squat', attempt_no: 1, weight_kg: '190', good: false });
  expect(body.attempts[1]).toEqual({ lift: 'squat', attempt_no: 2, weight_kg: '200', good: true });
  expect(body.attempts[8].weight_kg).toBeNull();
  expect(body.best).toBeNull();
  expect(mockNavigate.mock.calls).toEqual([[]]);
});

test.each([true, false])('empty attempt cells show three hollow dots only when referee lights are enabled (lights=%s)', async lights => {
  await render(<AttemptGrid attempts={nineAttempts()} lights={lights} onPick={jest.fn()} />);
  const cells = buttons();
  expect(cells).toHaveLength(9);
  for (const cell of cells) {
    const dots = cell.findAll(node => node.props.testID === 'empty-referee-light', { deep: false });
    expect(dots).toHaveLength(lights ? 3 : 0);
  }
});

test.each([{ roll: 0.1, variant: 'ridges' }, { roll: 0.9, variant: 'laurel' }])('archive draw $roll renders the approved medal and opens the saved meet', async ({ roll, variant }) => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  mockParams.mockReturnValue({ id: result.id, archived: '1' });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(result);
  jest.spyOn(Math, 'random').mockReturnValue(roll);
  await render(<MeetScreen />);
  expect(texts()).toContain(t('meet.archived'));
  const { uri } = renderer.root.findByType(Image).props.source;
  expect(uri).not.toContain('/specs/');
  expect(uri.endsWith(`/assets/images/meet/medal-${variant}@3x.png`)).toBe(true);
  tap(t('meet.details'));
  expect(mockNavigate).toHaveBeenCalledWith({ archived: '0' });
  tap(t('meet.done'));
  expect(mockNavigate).toHaveBeenCalledWith('/(student)/growth');
});

test('My meets keeps GL when returning from a point detail and starts on Total after reopening', async () => {
  const focus = jest.spyOn(jest.requireMock<typeof import('expo-router')>('expo-router'), 'useFocusEffect');
  const older = { ...result, id: 'older', name: 'Spring Open', meet_date: '2026-03-22', total_kg: '480.00', gl_points: '96.3' };
  const withoutGL = { ...result, id: 'no-gl', name: 'Summer Open', meet_date: '2026-06-14', gl_points: null };
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [result, withoutGL, older], target: null });
  await render(<MeetsScreen />);
  expect(texts()).toContain('Trend');
  expect(button('Total').props.accessibilityState.selected).toBe(true);
  expect(button('Spring Open, 2026-03-22, Total 480 kg')).toBeDefined();
  expect(button('Summer Open, 2026-06-14, Total 512.5 kg')).toBeDefined();
  const plotLabels = () => renderer.root.findAllByType(SvgText).map(node => node.props.children);
  expect(plotLabels()).toEqual(['480', '26.03', '512.5', '26.06', '512.5', '26.10']);
  tap('GL');
  expect(plotLabels()).toEqual(['96.30', '26.03', '101.42', '26.10']);
  expect(button('GL').props.accessibilityState.selected).toBe(true);
  expect(button('Summer Open, 2026-06-14, Total 512.5 kg')).toBeUndefined();
  tap('Spring Open, 2026-03-22, GL 96.30');
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/progress/meet', params: { id: 'older' } });
  act(() => { focus.mock.lastCall?.[0](); });
  expect(button('GL').props.accessibilityState.selected).toBe(true);
  expect(plotLabels()).toEqual(['96.30', '26.03', '101.42', '26.10']);
  act(() => renderer.unmount());
  await render(<MeetsScreen />);
  expect(button('Total').props.accessibilityState.selected).toBe(true);
});

test.each([true, false])('BEST TOTAL, growth row and PR badge agree (raw total available=%s)', async hasRawTotal => {
  const raw = { ...result, is_total_pr: false, total_kg: hasRawTotal ? '512.50' : null, gl_points: hasRawTotal ? '101.42' : null };
  const equipped = { ...result, id: 'equipped', name: 'Cup', meet_date: '2026-11-01', equipment: 'equipped' as const,
    total_kg: '650', gl_points: '115.30', squat_best_kg: '240', bench_best_kg: '150', deadlift_best_kg: '260', is_total_pr: true };
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [equipped, raw], target: null });
  await render(<><MeetGrowthRow studentId="student" /><MeetsScreen /></>);

  const total = hasRawTotal ? '512.5' : '650';
  const gl = hasRawTotal ? 'GL 101.42' : 'GL 115.30';
  const hero = renderer.root.findByType(Card);
  expect(hero.findAllByType(Text).map(textOf)).toEqual(expect.arrayContaining([
    total, gl, ...(hasRawTotal ? ['192.5', '100', '220', '2026-10-01 · Open'] : ['240', '150', '260', '2026-11-01 · Cup']),
  ]));
  const growth = renderer.root.findByProps({ testID: 'meet-growth-recorded' });
  expect(growth.findAllByType(Text).map(textOf)).toEqual(expect.arrayContaining([total, t('meet.count', [2]) + ' · ' + gl]));
  const markedRows = buttons().filter(row => row.findAllByType(Text).some(node => textOf(node) === 'PR'));
  expect(markedRows).toHaveLength(1);
  expect(markedRows[0].findAllByType(Text).map(textOf)).toContain(hasRawTotal ? 'Open' : 'Cup');
});

test.each([0, 1])('no best total or PR when %i meets have been recorded without a total', async count => {
  const items = count ? [{ ...result, total_kg: null, gl_points: null, squat_best_kg: null, is_total_pr: false }] : [];
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items, target: null });
  await render(<><MeetGrowthRow studentId="student" /><MeetsScreen /></>);
  expect(renderer.root.findByType(Card).findAllByType(Text).map(textOf)).toEqual([t('meet.bestTotal'), '—']);
  const growth = renderer.root.findByProps({ testID: count ? 'meet-growth-recorded' : 'meet-growth-empty' });
  expect(growth.findAllByType(Text).map(textOf)).toEqual(expect.arrayContaining(count ? [t('meet.count', [1]), '—'] : [t('meet.empty')]));
  expect(texts()).not.toContain('PR');
});

test('My meets shows two raw totals without a selector when only one has a GL score', async () => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [result, { ...result, id: 'second', gl_points: null }], target: null });
  await render(<MeetsScreen />);
  expect(texts()).toContain('Trend');
  expect(button('Total')).toBeUndefined();
  expect(button('GL')).toBeUndefined();
});

test.each([{ items: [] }, { items: [result] }, { items: [result, { ...result, id: 'equipped', equipment: 'equipped' as const }] }])(
  'My meets keeps the existing list without a trend for fewer than two qualifying totals (%#)', async ({ items }) => {
    jest.spyOn(meetRepository, 'list').mockResolvedValue({ items, target: null });
    await render(<MeetsScreen />);
    expect(texts()).not.toContain('Trend');
    expect(texts()).toContain(t('meet.all', [items.length]));
    expect(button(t('meet.add'))).toBeDefined();
  });

test('a long meet trend scrolls horizontally with fixed point spacing on wider layouts', async () => {
  const items = Array.from({ length: 6 }, (_, index) => ({ ...result, id: String(index) }));
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items, target: null });
  await render(<MeetsScreen />);
  const scroll = renderer.root.findAllByType(ScrollView).find(node => node.props.horizontal)!;
  expect(scroll).toBeDefined();
  const plotContainer = renderer.root.findAllByType(View).find(node => node.props.onLayout && node.findAllByType(ScrollView).includes(scroll));
  act(() => plotContainer!.props.onLayout({ nativeEvent: { layout: { width: 500 } } }));
  expect(scroll.findAllByType(Circle).map(point => point.props.cx)).toEqual([34, 106, 178, 250, 322, 394]);
});

test.each([false, true])('setting and removing the next meet updates training and growth in place (events=%s)', async supported => {
  const today = localDay(new Date());
  let profile: ReturnType<typeof buildDemoSeed>['profile'] = {
    ...buildDemoSeed(today).profile, user_id: 'student', is_competing: false, competition_date: null, target_weight_class: null,
    ...(supported && { competition_event: 'three_lift' as const }),
  };
  jest.mocked(onboardingRepository.get).mockImplementation(async () => profile);
  jest.spyOn(onboardingRepository, 'upsert').mockImplementation(async patch => (profile = { ...profile, ...patch }));
  let finishRefresh!: () => void;
  const delayedList = new Promise<void>(resolve => { finishRefresh = resolve; });
  jest.spyOn(meetRepository, 'list').mockImplementation(async () => {
    if (profile.is_competing) await delayedList;
    return { items: [], events: supported ? [...events] : undefined, target: profile.competition_date
      ? { competition_date: profile.competition_date, target_weight_class: profile.target_weight_class, recorded: false,
        event: profile.competition_event ?? undefined } : null };
  });
  jest.spyOn(bodyWeightsRepository, 'list').mockResolvedValue({ records: [] });
  const alert = jest.spyOn(Alert, 'alert');
  function TrainingStrip() {
    const query = useOnboardingProfile('student');
    return <MeetWeightStrip studentId="student" profile={query.data} today={today} />;
  }
  // Observe the growth row as of the following day, when the saved target is due for entry.
  await render(<><MeetsScreen /><TrainingStrip /><MeetGrowthRow studentId="student" today={offsetDate(today, 1)} /></>);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const pressText = (label: string) => act(() => renderer.root.findAll(node => typeof node.props.onPress === 'function'
    && node.findAllByType(Text).some(text => textOf(text) === label))[0].props.onPress());
  pressText(t('meet.nextMeet'));
  await settle();
  expect(texts()).toContain(t('student.rn.meet.federation'));
  expect(texts().includes('Event')).toBe(supported);
  if (supported) pressText('Single-lift');
  pressText('IPF');
  pressText('83 kg');
  pressText(t('student.profileCardsSection.copy013'));
  await settle();
  expect(texts()).not.toContain(t('student.rn.meet.federation'));
  expect(texts()).toContain(t('student.weightStrip.meetToday'));
  expect(profile.competition_event).toBe(supported ? 'bench' : undefined);
  finishRefresh();
  await settle();
  expect(renderer.root.findByProps({ testID: 'meet-growth-pending' })).toBeDefined();
  if (supported) expect(texts()).toContain(today.slice(5) + ' · IPF 83 kg · Bench');

  tap(t('student.weightStrip.meetToday'));
  if (supported) expect(button('Bench only').props.accessibilityState.selected).toBe(true);
  pressText(t('student.rn.meet.remove'));
  const confirm = alert.mock.lastCall?.[2]?.find(action => action.style === 'destructive');
  expect(confirm).toBeDefined();
  await act(async () => { await confirm!.onPress!(); });
  await settle();
  expect(texts()).not.toContain(t('student.rn.meet.federation'));
  expect(texts()).not.toContain(t('student.weightStrip.meetToday'));
  expect(renderer.root.findByProps({ testID: 'meet-growth-empty' })).toBeDefined();
  expect(profile.competition_event).toBe(supported ? 'three_lift' : undefined);
  expect(texts()).toContain(t('meet.nextMeet'));
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('pending bench opens with three attempts, retains the grid and stops at attempt three', async () => {
  mockParams.mockReturnValue({ targetDate: result.meet_date, targetClass: 'IPF · 76 kg' });
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [],
    target: { event: 'bench', competition_date: result.meet_date, target_weight_class: 'IPF · 76 kg', recorded: false } });
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  expect(button('Bench only').props.accessibilityState.selected).toBe(true);
  tap('Female');
  field('Meet name', 'Cup');
  field('Weigh-in (kg)', '75.4');
  tap('Three attempts');
  expect(texts()).not.toContain('Squat');
  expect(texts()).not.toContain('Deadlift');
  tap('Bench First attempt —');
  tap('1'); tap('0'); tap('0'); tap('Next attempt');
  expect(texts()).toContain('Bench · Second attempt');
  tap('1'); tap('0'); tap('5'); tap('Right White'); tap('Next attempt');
  expect(texts()).toContain('Bench · Third attempt');
  expect(button('Next attempt').props.disabled).toBe(true);
  tap('1'); tap('1'); tap('0'); tap('Left White'); tap('Right White'); tap('Done');
  tap('Deadlift only');
  expect(texts()).not.toContain('GL');
  tap('Deadlift First attempt —');
  tap('2'); tap('1'); tap('0'); tap('Done');
  tap('Bench only');
  expect(texts()).toContain('80.87');
  await save();
  expect(submit.mock.calls[0][0]).toMatchObject({ event: 'bench', best: null, from_target: true, entry_mode: 'attempts',
    attempts: [
      { lift: 'bench', attempt_no: 1, weight_kg: '100', lights: 'www' },
      { lift: 'bench', attempt_no: 2, weight_kg: '105', lights: 'wwr' },
      { lift: 'bench', attempt_no: 3, weight_kg: '110', lights: 'rwr' },
    ] });
});

const bench: MeetDetail = { ...result, id: 'b', name: 'Bench Open', event: 'bench', result_kg: '105.00', result_gl: '80.87',
  total_kg: null, gl_points: null, bench_best_kg: '105', squat_best_kg: null, deadlift_best_kg: null, result_record: true,
  previous_result_delta_kg: '5.00', entry_mode: 'attempts', lights_recorded: true, attempts: [
    { lift: 'bench', attempt_no: 1, weight_kg: '100', lights: 'www', good: true },
    { lift: 'bench', attempt_no: 2, weight_kg: '105', lights: 'wwr', good: true },
    { lift: 'bench', attempt_no: 3, weight_kg: '110', lights: 'rwr', good: false },
  ] };
const dead: MeetDetail = { ...result, id: 'd', name: 'Pull Open', event: 'deadlift', result_kg: '222.50', result_gl: null,
  total_kg: null, gl_points: null, bench_best_kg: null, squat_best_kg: null, deadlift_best_kg: '222.5', result_record: false,
  previous_result_delta_kg: null };

test('a background detail refresh cannot change the event or move the open attempt to another lift', async () => {
  mockParams.mockReturnValue({ id: result.id });
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [result], target: null });
  const detail = jest.spyOn(meetRepository, 'detail').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  tap('Nine attempts');
  tap('Squat First attempt —');
  tap('2'); tap('0'); tap('0');
  detail.mockResolvedValue({ ...bench, id: result.id });
  await act(async () => {
    await client.refetchQueries();
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(texts()).toContain('Squat · First attempt');
  tap('Done');
  expect(button('Squat First attempt 200 Good lift')).toBeDefined();
});

test.each([true, false])('bench receipt and detail use single-event records, attempts and GL (receipt=%s)', async archived => {
  mockParams.mockReturnValue({ id: bench.id, archived: archived ? '1' : '0' });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(bench);
  await render(<MeetScreen />);
  expect(texts()).toEqual(expect.arrayContaining(['105', 'Bench', 'GL 80.87']));
  expect(texts().join(' ')).not.toMatch(/Squat|Deadlift|total|×/);
  const score = renderer.root.findAllByType(Text).find(node => textOf(node) === '105')!;
  expect(StyleSheet.flatten(score.props.style).fontSize).toBe(archived ? 72 : 60);
  expect(StyleSheet.flatten(button(archived ? 'View meet details' : 'Edit result').props.style)).toMatchObject({
    minHeight: archived ? 56 : 46, paddingHorizontal: archived ? 40 : 26, alignSelf: 'center',
  });
  if (archived) expect(texts()).toContain('New bench-only record · +5 kg vs last meet');
  else expect(texts()).toEqual(expect.arrayContaining(['Best bench-only result', '+5 kg vs last meet',
    'Three attempts', '2 / 3 successful', '100', '110']));
});

test.each([true, false])('deadlift without a previous result never shows GL, records or other lifts (receipt=%s)', async archived => {
  mockParams.mockReturnValue({ id: dead.id, archived: archived ? '1' : '0' });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(dead);
  await render(<MeetScreen />);
  expect(texts()).toEqual(expect.arrayContaining(['222.5', 'Deadlift']));
  expect(texts().join(' ')).not.toMatch(/Squat|Bench|total|×|GL|record|Best|last meet/);
});

test.each([
  { items: [dead], titles: ['BEST DEADLIFT'], weights: ['222.5'] },
  { items: [dead, bench], titles: ['BEST BENCH', 'BEST DEADLIFT'], weights: ['105', '222.5'] },
  { items: [dead, bench, result], titles: ['BEST TOTAL'], weights: ['512.5'] },
])('PR badges, hero and growth agree for $titles', async ({ items, titles, weights }) => {
  const failed = { ...bench, name: 'Missed', id: 'failed', result_kg: null, result_gl: null, bench_best_kg: null };
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [failed, ...items], target: null });
  await render(<><MeetGrowthRow studentId="student" /><MeetsScreen /></>);
  const hero = renderer.root.findByType(Card).findAllByType(Text).map(textOf);
  expect(hero.filter(text => text.startsWith('BEST'))).toEqual(titles);
  expect(hero).toEqual(expect.arrayContaining(weights));
  const growth = renderer.root.findByProps({ testID: 'meet-growth-recorded' }).findAllByType(Text).map(textOf);
  expect(growth).toEqual(expect.arrayContaining(weights));
  if (!items.includes(result)) {
    expect(growth).toContain(t('meet.count', [items.length + 1]));
    expect(growth).toContain('Deadlift');
    expect(growth.join(' ')).not.toContain('GL');
    if (items.includes(bench)) expect(hero).toContain('GL 80.87');
    else expect(texts().join(' ')).not.toContain('GL');
  }
  expect(texts()).not.toContain('Trend');
  expect(texts().filter(v => v === 'PR')).toHaveLength(items.length);
  const row = (name: string) => buttons().find(node => textOf(node).includes(name))!.findAllByType(Text).map(textOf);
  expect(row('Pull Open')).toEqual(['Pull Open', 'Deadlift', 'PR', '2026-10-01 · IPF 76 kg', '222.5']);
  expect(row('Missed')).toEqual(['Missed', 'Bench', '2026-10-01 · IPF 76 kg', '—']);
  if (items.includes(bench)) expect(row('Bench Open')).toEqual(['Bench Open', 'Bench', 'PR', '2026-10-01 · IPF 76 kg', '105', 'GL 80.87']);
});

test('an edited single can return to three-lift without marking unentered lifts as failed', async () => {
  mockParams.mockReturnValue({ id: dead.id });
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [dead], target: null });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(dead);
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
  expect(button('Deadlift only').props.accessibilityState.selected).toBe(true);
  tap('Female');
  tap('Three-lift');
  await save();
  expect(submit).not.toHaveBeenCalled();
  field('Squat', '190'); field('Bench', '100');
  await save();
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    event: 'three_lift', best: { squat: '190', bench: '100', deadlift: '222.5' },
  }), dead.id);
});

test.each<['light' | 'dark', string, string, string, string, string, string]>([
  ['light', '#E3B57C', '#4A2E0C', '#FFF1D2', '#7C3A05', '#EFD9BD', '#A08667'],
  ['dark', '#8A5A22', '#FFF4E6', '#402E15', '#FFE0AD', '#4A3018', '#8F7458'],
])('meet form uses the approved primary, selected and disabled colors in %s', async (scheme, fill, ink, selected, selectedInk, blocked, blockedInk) => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [], target: null });
  await render(<ColorSchemeProvider scheme={scheme}><MeetEntryScreen /></ColorSchemeProvider>);
  const labelStyle = (name: string) => StyleSheet.flatten(button(name).findByType(Text).props.style);
  expect(button('Save').props.style).toMatchObject({ backgroundColor: fill, minHeight: 52, borderRadius: 99 });
  expect(labelStyle('Save').color).toBe(ink);
  expect(button('Three-lift').props.style).toMatchObject({ minHeight: 58, backgroundColor: selected, borderWidth: 1.5 });
  expect(labelStyle('Three-lift')).toMatchObject({ fontSize: 19, color: selectedInk });
  expect(button('Single-lift').props.style.minHeight).toBe(46);
  expect(labelStyle('Single-lift').fontSize).toBe(15);
  tap('Single-lift'); tap('Three attempts'); tap('Bench First attempt —'); tap('0');
  expect(button('Done').props.style).toMatchObject({ backgroundColor: blocked, borderRadius: 18 });
  expect(labelStyle('Done').color).toBe(blockedInk);
});

test('an advertised single uses result_kg in the editor and accepts an explicit no lift', async () => {
  mockParams.mockReturnValue({ id: dead.id });
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ events: [...events], items: [dead], target: null });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue({ ...dead, deadlift_best_kg: null });
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(dead);
  await render(<MeetEntryScreen />);
  expect(texts()).toContain('222.5');
  tap('Female'); tap('No lift');
  expect(texts()).not.toContain('GL');
  await save();
  expect(submit.mock.calls[0][0]).toMatchObject({ event: 'deadlift', best: { squat: null, bench: null, deadlift: null } });
});

test('a legacy list keeps both list and detail on the old scores even with a stray event field', async () => {
  mockParams.mockReturnValue({ id: result.id });
  const stray = { ...result, event: 'bench' as const, result_kg: '100', result_gl: '77.02' };
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [stray], target: null });
  jest.spyOn(meetRepository, 'detail').mockResolvedValue(stray);
  await render(<><MeetsScreen /><MeetScreen /></>);
  expect(texts()).toContain('BEST TOTAL');
  expect(texts()).toContain('Meet total');
  expect(texts().filter(s => s === '512.5')).toHaveLength(3);
  expect(texts().join(' ')).not.toContain('GL 77.02');
});
