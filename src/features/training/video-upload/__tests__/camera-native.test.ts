import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

// Static checks on the installed patch. The training-video JVM suite does not compile Expo Camera.
const android = 'node_modules/expo-camera/android/';

test('only requested-rate recordings with zero bytes and duration reject before SOURCE_INACTIVE can resolve', () => {
  const view = readFileSync(android + 'src/main/java/expo/modules/camera/ExpoCameraView.kt', 'utf8');
  const finalize = view.split('is VideoRecordEvent.Finalize -> {')[1];
  const [beforeDispatch, dispatch] = finalize.split(/when\s*\(event\.error\)/);
  expect(dispatch).toMatch(/ERROR_SOURCE_INACTIVE\s*->\s*\{\s*promise\.resolve\(/);
  const guard = beforeDispatch.match(/if\s*\(([^()]+)\)\s*\{\s*promise\.reject\("E_RECORDING_NO_DATA"[^)]*\)\s*return@start\s*\}/)?.[1];
  expect(guard?.split('&&').map(check => check.trim()).sort()).toEqual([
    'videoFrameRate != null',
    'event.recordingStats.numBytesRecorded == 0L',
    'event.recordingStats.recordedDurationNanos == 0L',
  ].sort());
});

test('Expo Camera defaults to the prebuilt artifact unless CN requests a source build', () => {
  const selector = readFileSync(android + 'shouldUsePublication.groovy', 'utf8');
  expect(selector).toContain('return providers.gradleProperty("meetpr.cameraFromSource").getOrElse("false") != "true"');
});
