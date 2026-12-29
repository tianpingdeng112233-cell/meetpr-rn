import { expect, test, jest } from '@jest/globals';
import { EMPTY_VIDEO_UPLOAD, videoUploadReducer } from '../../video-upload/model';
import { removedVideoUris } from '../../video-upload/local-retention';
import { bindSpeedAttachment, readSpeed, saveSpeed } from '../storage';
import { sampleEngine } from '../sample-engine';

let mockTorn: string | undefined;
let mockSkip: string | undefined;
const mockFiles = new Map<string, string>();
async function mockWriteSpeedResult(uri: string, value: string) {
  if (mockSkip && uri.endsWith(mockSkip)) return;
  if (mockTorn && uri.endsWith(mockTorn)) { mockFiles.set(uri, value.slice(0, 9)); throw new Error('ENOSPC'); }
  mockFiles.set(uri, value);
}
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual<object>('expo-modules-core'),
  requireNativeModule: (name: string) => name === 'TrainingVideo' ? { writeSpeedResult: mockWriteSpeedResult }
    : jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core').requireNativeModule(name),
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'app' }, File: class {
    uri: string; constructor(_: string, name: string) { this.uri = name; }
    get exists() { return mockFiles.has(this.uri); }
    async text() { return mockFiles.get(this.uri); }
  },
}));

test('cleanup retires the upload copy but keeps the result for this student, set and video', async () => {
  const original = { uri: 'file:///original', startSeconds: 2, endSeconds: 27 };
  const record = { ...EMPTY_VIDEO_UPLOAD, createdAt: 100, localUri: 'file:///prepared' };
  const target = { studentId: 'alice', stableSetId: 'set', localVideoId: 'first.mp4' };
  const engine = sampleEngine('normal', async () => {});
  const circle = await engine.suggest(original.uri);
  const input = { ...original, circle, lift: 'bench' as const, diameterM: .45, expectedReps: 5 };
  const result = await engine.analyse(input, new AbortController().signal, () => {});
  const measurement = { result, circle, lift: input.lift, diameterM: .45, reps: 5, exerciseId: 'bench-id',
    weightKg: 80, ordinal: 2, measuredAt: 200, startSeconds: 2, endSeconds: 27 };
  await saveSpeed(target, measurement);
  expect(removedVideoUris(record).sort()).toEqual(['file:///prepared']);
  const cleared = videoUploadReducer(record, { type: 'localCleared' });
  expect(removedVideoUris(cleared)).toEqual([]);
  const replacement = { ...target, localVideoId: 'second.mp4' };
  expect(await readSpeed(replacement)).toBeNull();
  await bindSpeedAttachment(replacement, 'wrong');
  expect(await readSpeed(target)).not.toHaveProperty('attachmentId');
  // A failed bind still leaves the result reachable from its own recording, and from no other.
  expect(await readSpeed({ ...target, attachmentId: 'delivered' })).toMatchObject(measurement);
  expect(await readSpeed({ ...replacement, attachmentId: 'delivered' })).toBeNull();
  expect(await readSpeed({ studentId: 'alice', stableSetId: 'set', attachmentId: 'delivered' })).toBeNull();
  // Android truncates first, so a full disk can tear either file but never both.
  for (const torn of ['.new.json', 'set.json']) {
    mockTorn = torn;
    await expect(bindSpeedAttachment(target, 'delivered')).rejects.toThrow('ENOSPC');
    mockTorn = undefined;
    expect(await readSpeed(target)).toMatchObject(measurement);
    await saveSpeed(target, measurement);
  }
  // Stopping between the two writes leaves the old result in the main file.
  mockSkip = 'set.json';
  await saveSpeed(replacement, measurement);
  mockSkip = undefined;
  expect(await readSpeed(replacement)).toMatchObject(measurement);
  await saveSpeed(target, measurement);
  await bindSpeedAttachment(target, 'delivered');
  expect(await readSpeed(target)).toMatchObject({ version: 1, attachmentId: 'delivered', ...measurement });
  expect(await readSpeed({ ...target, attachmentId: 'delivered' })).toMatchObject(measurement);
  expect(await readSpeed({ ...target, studentId: 'bob' })).toBeNull();
  expect(await readSpeed({ ...target, attachmentId: 'replacement' })).toBeNull();
});
