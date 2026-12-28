import { expect, jest, test } from '@jest/globals';
import { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, renderer, texts, button, mockNavigate } from '@/features/history/test-support/progress-screen';
import { meetRepository, type MeetList, type MeetSummary } from '@/api/domains/meet-results';
import { MeetGrowthRow, MeetReminder } from '../MeetEntries';
import { t } from '@/i18n';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const today = '2026-12-08';
const meet: MeetSummary = { id: 'meet1', name: 'Open', meet_date: '2026-10-01', federation: 'IPF',
  equipment: 'raw', entry_mode: 'best', weight_class: '76', place: null, squat_best_kg: '192.50',
  bench_best_kg: '100', deadlift_best_kg: '220', total_kg: '512.50', gl_points: '101.42', is_total_pr: true };
const target = { competition_date: '2026-12-07', target_weight_class: 'IPF · 76 kg', recorded: false };

test.each([
  ['empty', { items: [], target: null }, '/progress/meets'],
  ['recorded', { items: [meet], target: null }, '/progress/meets'],
  ['pending', { items: [meet], target }, '/progress/meet-entry'],
] satisfies [string, MeetList, string][])('growth row %s opens its destination', async (kind, data, destination) => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ ...data, items: [...data.items] });
  await render(<MeetGrowthRow studentId="student" today={today} />);
  const row = renderer.root.findByProps({ testID: 'meet-growth-' + kind });
  act(() => row.props.onPress());
  expect(mockNavigate.mock.lastCall?.[0]).toEqual(kind === 'pending' ?
    { pathname: destination, params: { targetDate: target.competition_date, targetClass: target.target_weight_class } } : destination);
});

test.each([
  [null, false], [{ ...target, competition_date: '2026-12-04' }, false],
  [{ ...target, competition_date: today }, false], [{ ...target, recorded: true }, false],
  [{ ...target, competition_date: '2026-12-09' }, false], [target, true],
] satisfies [MeetList['target'], boolean][])('post-meet reminder respects first run, local day and recorded status', async (pending, visible) => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('meetResults.firstRun', '2026-12-07');
  jest.spyOn(meetRepository, 'list').mockResolvedValue({ items: [], target: pending });
  await render(<MeetReminder studentId="student" today={today} />);
  expect(texts().includes(t('meet.reminder'))).toBe(visible);
  if (visible) {
    await act(async () => { await button(t('meet.close')).props.onPress(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(texts()).not.toContain(t('meet.reminder'));
    act(() => renderer.unmount());
    await render(<MeetReminder studentId="student" today={today} />);
    expect(texts()).not.toContain(t('meet.reminder'));
  }
});

test.each([true, false])('reminder and pending entry append the event only when supported (%s)', async supported => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('meetResults.firstRun', target.competition_date);
  jest.spyOn(meetRepository, 'list').mockResolvedValue({
    ...(supported && { events: ['three_lift', 'bench', 'deadlift'] }),
    items: [], target: { ...target, event: 'bench' },
  });
  await render(<><MeetReminder studentId="student" today={today} /><MeetGrowthRow studentId="student" today={today} /></>,
    () => !!button(t('meet.entry')));
  const suffix = supported ? ' · Bench' : '';
  expect(texts()).toContain('2026-12-07 · IPF 76 kg' + suffix);
  expect(texts()).toContain('12-07 · IPF 76 kg' + suffix);
  act(() => button(t('meet.entry')).props.onPress());
  expect(mockNavigate.mock.lastCall?.[0]).toEqual({ pathname: '/progress/meet-entry',
    params: { targetDate: target.competition_date, targetClass: target.target_weight_class } });
});

test('unavailable list hides both entry points', async () => {
  jest.spyOn(meetRepository, 'list').mockResolvedValue(null as MeetList | null);
  await render(<><MeetReminder studentId="student" today={today} /><MeetGrowthRow studentId="student" today={today} /></>);
  expect(texts()).toEqual([]);
});
