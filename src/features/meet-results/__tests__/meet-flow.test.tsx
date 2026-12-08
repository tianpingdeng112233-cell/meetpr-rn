import { expect, jest, test } from '@jest/globals';
import { act } from 'react-test-renderer';
import { AccessibilityInfo, Image, Switch, TextInput } from 'react-native';
import { render, renderer, buttons, button, texts, mockNavigate, mockParams } from '@/features/history/test-support/progress-screen';
import { meetRepository, type MeetDetail } from '@/api/domains/meet-results';
import { MeetScreen } from '../MeetPages';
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
