import { expect, jest, test } from '@jest/globals';
import { Circle, Text as SvgText } from 'react-native-svg';
import { act } from 'react-test-renderer';
import { AccessibilityInfo, Alert, Image, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { render, renderer, buttons, button, textOf, texts, mockNavigate, mockParams } from '@/features/history/test-support/progress-screen';
import { meetRepository, type MeetDetail } from '@/api/domains/meet-results';
import { onboardingRepository, useOnboardingProfile } from '@/api/domains/onboarding';
import { bodyWeightsRepository } from '@/api/domains/body-weights';
import { buildDemoSeed, offsetDate } from '@/demo/seed';
import { localDay } from '@/domain/coach/detail-week';
import { MeetWeightStrip } from '@/features/training/MeetWeightStrip';
import { Card } from '@/design';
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

const tap = (label: string) => act(() => button(label).props.onPress());
const field = (label: string, v: string) => act(() => renderer.root.findAllByType(TextInput)
  .find(input => input.props.accessibilityLabel === label)!.props.onChangeText(v));
async function save() {
  await act(async () => { await button(t('meet.save')).props.onPress(); });
}

test('target entry requires missing sex, previews the meet total and GL and opens the new receipt', async () => {
  mockParams.mockReturnValue({ targetDate: result.meet_date, targetClass: 'IPF · 76 kg' });
  const submit = jest.spyOn(meetRepository, 'save').mockResolvedValue(result);
  await render(<MeetEntryScreen />);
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
});

test('editing with the meet keypad moves to the next attempt and sends manual decisions without lights', async () => {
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

test('setting the next meet and removing it from training update the countdown and pending result in place', async () => {
  const today = localDay(new Date());
  let profile: ReturnType<typeof buildDemoSeed>['profile'] = {
    ...buildDemoSeed(today).profile, user_id: 'student', is_competing: false, competition_date: null, target_weight_class: null,
  };
  jest.mocked(onboardingRepository.get).mockImplementation(async () => profile);
  jest.spyOn(onboardingRepository, 'upsert').mockImplementation(async patch => (profile = { ...profile, ...patch }));
  let finishRefresh!: () => void;
  const delayedList = new Promise<void>(resolve => { finishRefresh = resolve; });
  jest.spyOn(meetRepository, 'list').mockImplementation(async () => {
    if (profile.is_competing) await delayedList;
    return { items: [], target: profile.competition_date
      ? { competition_date: profile.competition_date, target_weight_class: profile.target_weight_class, recorded: false } : null };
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
  pressText('IPF');
  pressText('83 kg');
  pressText(t('student.profileCardsSection.copy013'));
  await settle();
  expect(texts()).not.toContain(t('student.rn.meet.federation'));
  expect(texts()).toContain(t('student.weightStrip.meetToday'));
  finishRefresh();
  await settle();
  expect(renderer.root.findByProps({ testID: 'meet-growth-pending' })).toBeDefined();

  tap(t('student.weightStrip.meetToday'));
  pressText(t('student.rn.meet.remove'));
  const confirm = alert.mock.lastCall?.[2]?.find(action => action.style === 'destructive');
  expect(confirm).toBeDefined();
  await act(async () => { await confirm!.onPress!(); });
  await settle();
  expect(texts()).not.toContain(t('student.rn.meet.federation'));
  expect(texts()).not.toContain(t('student.weightStrip.meetToday'));
  expect(renderer.root.findByProps({ testID: 'meet-growth-empty' })).toBeDefined();
  expect(texts()).toContain(t('meet.nextMeet'));
  expect(mockNavigate).not.toHaveBeenCalled();
});
