import { expect, test, jest } from '@jest/globals';
import { EMPTY_VIDEO_UPLOAD, videoUploadReducer } from '../../video-upload/model';
import { removedVideoUris } from '../../video-upload/local-retention';
import { bindSpeedAttachment, readSpeed, saveSpeed } from '../storage';
import { sampleEngine } from '../sample-engine';

let mockTorn: string | undefined;
let mockSkip: string | undefined;
jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  return { Paths: { document: 'app' }, File: class {
    key: string; constructor(_: string, name: string) { this.key = name; }
    get exists() { return files.has(this.key); }
    write(value: string) {
      if (mockSkip && this.key.endsWith(mockSkip)) return;
      if (mockTorn && this.key.endsWith(mockTorn)) { files.set(this.key, value.slice(0, 9)); throw new Error('ENOSPC'); }
      files.set(this.key, value);
    }
    async text() { return files.get(this.key); }
  } };
});

test('cleanup retires the original and upload copy but keeps the result for this student, set and video', async () => {
  const original = { uri: 'file:///original', startSeconds: 2, endSeconds: 27 };
  const record = { ...EMPTY_VIDEO_UPLOAD, createdAt: 100, speedOriginal: original, localUri: 'file:///prepared' };
  const target = { studentId: 'alice', stableSetId: 'set', localVideoId: 'first.mp4' };
  const engine = sampleEngine('normal', async () => {});
  const circle = await engine.suggest(original.uri);
  const input = { ...original, circle, lift: 'bench' as const, diameterM: .45, expectedReps: 5 };
  const result = await engine.analyse(input, new AbortController().signal, () => {});
  const measurement = { result, circle, lift: input.lift, diameterM: .45, reps: 5, exerciseId: 'bench-id',
    weightKg: 80, ordinal: 2, measuredAt: 200, startSeconds: 2, endSeconds: 27 };
  saveSpeed(target, measurement);
  expect(removedVideoUris(record).sort()).toEqual(['file:///original', 'file:///prepared']);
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
    saveSpeed(target, measurement);
  }
  // Stopping between the two writes leaves the old result in the main file.
  mockSkip = 'set.json';
  saveSpeed(replacement, measurement);
  mockSkip = undefined;
  expect(await readSpeed(replacement)).toMatchObject(measurement);
  saveSpeed(target, measurement);
  await bindSpeedAttachment(target, 'delivered');
  expect(await readSpeed(target)).toMatchObject({ version: 1, attachmentId: 'delivered', ...measurement });
  expect(await readSpeed({ ...target, attachmentId: 'delivered' })).toMatchObject(measurement);
  expect(await readSpeed({ ...target, studentId: 'bob' })).toBeNull();
  expect(await readSpeed({ ...target, attachmentId: 'replacement' })).toBeNull();
});
