import { beforeEach, expect, jest, test } from '@jest/globals';
import { getLocales } from 'expo-localization';

import student from '../../../docs/w0-reference/i18n/StudentKit.json';
import { getLocale, setLocaleOverride, t } from '..';

jest.mock('../catalog/RnExtras.json', () => ({
  ...jest.requireActual<Record<string, unknown>>('../catalog/RnExtras.json'),
  'test.fallback': { zh: '简体回退' },
}));

jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [{ languageTag: 'en-US' }]),
}));

beforeEach(() => {
  setLocaleOverride(null);
  jest.mocked(getLocales).mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
});

test('uses the device language, with English for non-Chinese locales', () => {
  expect(t('student.bindGateView.copy001')).toBe('Checking connection status');
  for (const languageTag of ['zh-CN', 'zh-SG', 'zh-Hans']) {
    jest.mocked(getLocales).mockReturnValue([{ languageTag }] as unknown as ReturnType<typeof getLocales>);
    expect(getLocale()).toBe('zh');
    expect(t('student.bindGateView.copy001')).toBe('正在检查绑定状态');
  }
  jest.mocked(getLocales).mockReturnValue([{ languageTag: 'fr-FR' }] as unknown as ReturnType<typeof getLocales>);
  expect(getLocale()).toBe('en');
});

test('supports debug overrides and returning to the device language', () => {
  setLocaleOverride('zh');
  expect(t('student.bindGateView.copy001')).toBe('正在检查绑定状态');
  setLocaleOverride(null);
  expect(getLocale()).toBe('en');
});

test('formats positional placeholders using the canonical pending-bind copy', () => {
  expect(t('student.pendingBindViewModel.copy002', [3, 2])).toBe(
    student['student.pendingBindViewModel.copy002'].en.replace('{0}', '3').replace('{1}', '2'),
  );
});

test('Today header joins the localized date and weekday without duplicating the Chinese prefix', () => {
  setLocaleOverride('zh');
  expect(t('student.dashboardTodayPresentation.copy004', ['10月2日', '周五'])).toBe('10月2日 · 周五');
  setLocaleOverride('en');
  expect(t('student.dashboardTodayPresentation.copy004', ['Oct 2', 'Fri'])).toBe('Oct 2 · Fri');
});

test.each([
  { locale: 'en', title: 'Training video not uploaded', video: 'Video not uploaded', status: 'Not uploaded', one: '1 not uploaded', two: '2 not uploaded' },
  { locale: 'zh', title: '训练视频没传上', video: '视频没传上', status: '没传上', one: '1 条视频没传上', two: '2 条视频没传上' },
  { locale: 'zh-Hant', title: '訓練影片沒傳上', video: '影片沒傳上', status: '沒傳上', one: '1 條影片沒傳上', two: '2 條影片沒傳上' },
] as const)('training video failure copy in $locale', ({ locale, title, video, status, one, two }) => {
  setLocaleOverride(locale);
  expect(t('student.uploadFailureNotifier.copy001')).toBe(title);
  expect(t('student.todayWorkoutView.copy004')).toBe(video);
  expect(t('student.setVideoUploadIndicator.copy003')).toBe(video);
  expect(t('student.videoAttachmentV3Controls.copy008')).toBe(status);
  expect(t('student.videoDelivery.failedOne', [1])).toBe(one);
  expect(t('student.videoDelivery.failed', [2])).toBe(two);
});

test('substitutes object and positional placeholders without reprocessing parameter text', () => {
  expect(t('student.filter.accessibilityLabel %@', ['Squat'])).toBe('Filter by exercise, currently Squat');
  expect(t('student.pendingBindViewModel.copy002', ['%@', '{0}'])).toBe('%@d {0}h');
  expect(t('coach.inbox.pendingVideoPreview %lld %@', [2, 'Squat'])).toBe('2 videos awaiting feedback · Squat');
});

test('selects English one/other and the Chinese plural copy', () => {
  expect(t('coach.bind.card.age %lld', [1])).toBe('1 year old');
  expect(t('coach.bind.card.age %lld', [2])).toBe('2 years old');
  expect(t('coach.bind.card.age %lld', [0])).toBe('0 years old');
  setLocaleOverride('zh');
  expect(t('coach.bind.card.age %lld', [1])).toBe('1 岁');
  expect(t('coach.bind.card.age %lld', [2])).toBe('2 岁');
});

test('pluralizes prescription summaries by the third parameter', () => {
  expect(t('student.todayWorkoutScreen.copy020', ['80 kg', 5, 1])).toBe('80 kg × 5 · 1 set');
  expect(t('student.todayWorkoutScreen.copy020', [1, 5, 2])).toBe('1 × 5 · 2 sets');
});

test('defaults standalone plural keys to the first parameter', () => {
  expect(t('student.dayCompletionBanner.copy001', [1])).toBe("Today's workout completed · 1 set");
  expect(t('student.dayCompletionBanner.copy001', [2])).toBe("Today's workout completed · 2 sets");
});

test('pluralizes coach workspace summaries by weeks after the descriptive parameters', () => {
  expect(t('coach.workspace.draftSummary %@ %@ %lld', ['Alex', 'Strength', 1])).toBe('Alex · Strength · 1 week');
  expect(t('coach.workspace.draftSummary %@ %@ %lld', [1, 'Strength', 2])).toBe('1 · Strength · 2 weeks');
  expect(t('coach.workspace.publishedSummary %@ %lld', ['Strength', 1])).toBe('Strength · 1 week');
  expect(t('coach.workspace.publishedSummary %@ %lld', [1, 2])).toBe('1 · 2 weeks');
  expect(t('coach.workspace.defaultDraftName %@ %lld', ['Alex', 1])).toBe("Alex's 1-Week Plan");
  expect(t('coach.workspace.defaultDraftName %@ %lld', ['Alex', 2])).toBe("Alex's 2-Week Plan");
  setLocaleOverride('zh');
  expect(t('coach.workspace.draftSummary %@ %@ %lld', ['Alex', 'Strength', 1])).toBe('Alex · Strength · 1周');
  expect(t('coach.workspace.publishedSummary %@ %lld', ['Strength', 2])).toBe('Strength · 2周');
});

test('returns an unknown runtime key without throwing, while rejecting it at compile time', () => {
  // @ts-expect-error Unknown catalog keys are rejected by TypeScript.
  expect(t('missing.key')).toBe('missing.key');
});

test('plural sibling keys (<key>.one) are used for a count of exactly one in English', () => {
  setLocaleOverride('en');
  expect(t('student.todayWorkoutScreen.copy019', [1])).toBe('1 set');
  expect(t('student.todayWorkoutScreen.copy019', [3])).toBe('3 sets');
  setLocaleOverride('zh');
  expect(t('student.todayWorkoutScreen.copy019', [1])).toBe('1 组');
  setLocaleOverride(null);
});

test.each(['zh-Hant-TW', 'zh-HK', 'zh-MO', 'zh-TW', 'zh-Hant'])('selects Taiwan Traditional copy for %s', languageTag => {
  jest.mocked(getLocales).mockReturnValue([{ languageTag }] as unknown as ReturnType<typeof getLocales>);
  expect(getLocale()).toBe('zh-Hant');
  expect(t('student.bindGateView.copy001')).toBe('正在檢查繫結狀態');
});

test.each([{ languageTag: 'zh', languageScriptCode: 'Hant' }, { languageTag: 'zh', regionCode: 'TW' }, { languageTag: 'zh', regionCode: 'HK' }, { languageTag: 'zh', regionCode: 'MO' }])('recognizes native script/region metadata: %j', locale => {
  jest.mocked(getLocales).mockReturnValue([locale] as unknown as ReturnType<typeof getLocales>);
  expect(getLocale()).toBe('zh-Hant');
});

test('missing Traditional falls back to Simplified, then unknown key; interpolated user text is untouched', () => {
  setLocaleOverride('zh-Hant');
  // @ts-expect-error Test-only entry has no generated Traditional translation.
  expect(t('test.fallback')).toBe('简体回退');
  // @ts-expect-error Unknown runtime keys fall back to the original key.
  expect(t('missing.key')).toBe('missing.key');
  expect(t('student.filter.accessibilityLabel %@', ['我的卧推'])).toContain('我的卧推');
});

test.each<['training.pad.filledUp' | 'training.pad.filledDown', string, string]>([['training.pad.filledUp', 'above', '上方'], ['training.pad.filledDown', 'below', '下方']])(
  '112 repair 1: %s uses English set/sets and retains Chinese copy', (key, direction, chineseDirection) => {
    expect(t(key, [1, 'weight'], 'en')).toBe(`Filled weight in 1 set ${direction}`);
    expect(t(key, [2, 'weight'], 'en')).toBe(`Filled weight in 2 sets ${direction}`);
    expect(t(key, [1, '重量'], 'zh')).toBe(`已改${chineseDirection} 1 组的重量`);
    expect(t(key, [2, '重量'], 'zh')).toBe(`已改${chineseDirection} 2 组的重量`);
  },
);
