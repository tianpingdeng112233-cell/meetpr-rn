import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { VideoPlayback } from '../../video-upload/VideoPlayback';
import type { ReplaySpeed } from '../storage';

const mockMeasurement = { startSeconds: 0, endSeconds: 2, result: { reps: [], frames: [], reason: null, engineVersion: '1', metricVersion: '1' } };
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-compressor', () => ({}));
jest.mock('@/api/domains/uploads', () => ({ uploadsRepository: { url: async () => { throw new Error('offline'); } } }));
let mockStored: unknown = mockMeasurement;
let mockNotify: (target: ReplaySpeed) => void;
jest.mock('../storage', () => ({ readSpeed: async () => mockStored, onSpeedSaved: (listener: (target: ReplaySpeed) => void) => { mockNotify = listener; return () => {}; } }));

test('a stored result still opens its details when the cleaned video cannot be fetched', async () => {
  mockStored = null;
  const speed: ReplaySpeed = { studentId: 's', stableSetId: 'a' };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 0 }}>
      <VideoPlayback readOnly speed={speed} badge={{ reps: 5, rpe: 8 }} localUri={null} attachmentId="remote" onClose={() => {}} />
    </SafeAreaInsetsContext.Provider>);
  });
  const button = (label: string) => tree.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label);
  try {
    // A replacement's result can land after its replay has opened.
    expect(button(t('vbt.detail'))).toBeUndefined();
    mockStored = mockMeasurement;
    await act(async () => mockNotify({ ...speed, stableSetId: 'another' }));
    expect(button(t('vbt.detail'))).toBeUndefined();
    await act(async () => mockNotify(speed));
    expect(button(t('student.videoAttachmentSection.copy002'))).toBeDefined();
    await act(async () => button(t('vbt.detail'))!.props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain(t('vbt.title'));
  } finally { await act(async () => tree.unmount()); }
});

test('a pending replacement without a video identity cannot inherit the previous result', async () => {
  mockStored = mockMeasurement;
  const speed: ReplaySpeed = { studentId: 's', stableSetId: 'a' };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 0 }}>
      <VideoPlayback readOnly speed={speed} badge={{ reps: 5, rpe: 8 }} localUri={null} attachmentId={null} onClose={() => {}} />
    </SafeAreaInsetsContext.Provider>);
  });
  try {
    expect(tree.root.findAllByProps({ accessibilityLabel: t('vbt.detail') })).toHaveLength(0);
  } finally { await act(async () => tree.unmount()); }
});
