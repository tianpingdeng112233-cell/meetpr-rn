import { test, expect } from '@jest/globals';
import { passthroughEligibility, lowVideoConfig } from '../passthrough';
const meta = {
  codec: 'h264',
  width: 720,
  height: 1280,
  bitrate: 3500000,
  audio: { codec: 'aac', bitrate: 128000 },
};
test.each([
  [meta, 'passthrough'],
  [{ ...meta, codec: 'avc1.640028' }, 'passthrough'],
  [{ ...meta, codec: 'hevc' }, 'transcode'],
  [{ ...meta, height: 1281 }, 'transcode'],
  [{ ...meta, bitrate: 3500001 }, 'transcode'],
  [{ ...meta, audio: null }, 'passthrough'],
  [{ ...meta, audio: { codec: 'aac', bitrate: 128001 } }, 'transcode'],
  [{ ...meta, audio: { codec: 'opus', bitrate: 96000 } }, 'transcode'],
  [{ ...meta, audio: undefined }, 'transcode'],
  [{ ...meta, bitrate: null }, 'transcode'],
  [{ ...meta, width: 0 }, 'transcode'],
  [{ ...meta, bitrate: NaN }, 'transcode'],
] satisfies [import('../passthrough').TrackMetadata, string][])(
  'track boundaries %#',
  (input, expected) => {
    expect(passthroughEligibility(input)).toBe(expected);
  },
);

test('low export caps fps and bitrate without raising a lower source bitrate', () => {
  expect(lowVideoConfig({ ...meta, frameRate: 60, bitrate: 900000 })).toEqual({
    passthrough: false,
    frameRate: 30,
    videoBitrate: 900000,
    audioBitrate: 64000,
    channels: 1,
  });
  expect(
    lowVideoConfig({
      ...meta,
      frameRate: 24,
      bitrate: 800000,
      audio: { codec: 'aac', channels: 1, bitrate: 64000 },
    }),
  ).toMatchObject({ passthrough: true, frameRate: 24 });
  expect(lowVideoConfig({ ...meta, frameRate: 60 })).toMatchObject({ videoBitrate: 1200000 });
});

test('a 60 fps 720p H.264 recording passes through at the normal bitrate', () => {
  expect(passthroughEligibility({ ...meta, frameRate: 60, bitrate: 2_750_000 })).toBe('passthrough');
});
