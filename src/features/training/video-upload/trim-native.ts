import { File, Paths } from 'expo-file-system';
import { uuid } from 'expo-modules-core';
import { VIDEO_MAX_DURATION_SECONDS } from './model';
import { deleteLocalVideo } from './native';
import { withVideoDeadline } from './video-deadline';
import type { TrimmedVideo } from './trim-session';
import { reportVideoProcessingFailure } from './diagnostics';
import { trainingVideoTrim } from './training-video-module';
import { holdPickerVideo } from './picker-cache';

export { trainingVideoTrim, type BadgeBitmap, type GalleryReservation } from './training-video-module';

const fallbackCodes = new Set([
  'AUDIO_DROPPED_NO_DECODER', 'AUDIO_DROPPED_PROCESSING',
  'HDR_FALLBACK_MEDIACODEC', 'HDR_FALLBACK_INTERPRET_AS_SDR',
]);

/** The URI routes local events only; analytics receives an allowlisted code and nothing else. */
export async function trimAlbumVideo(uri: string, startMs: number, endMs: number): Promise<TrimmedVideo> {
  const native = trainingVideoTrim();
  const subscription = native.addListener('onTrimDiagnostic', event => {
    if (event.uri === uri && typeof event.code === 'string' && fallbackCodes.has(event.code)) {
      reportVideoProcessingFailure('trim_export', { code: event.code });
    }
  });
  try {
    return await trimVideo(uri, startMs, endMs);
  } finally {
    subscription.remove();
  }
}

export function trimVideo(uri: string, startMs: number, endMs: number) {
  const native = trainingVideoTrim();
  return withVideoDeadline(endMs - startMs, async expired => {
    expired.addEventListener('abort', () => { void native.cancelTrim(uri).catch(() => undefined); }, { once: true });
    const release = holdPickerVideo(uri);
    const result = await native.trim(uri, startMs, endMs, VIDEO_MAX_DURATION_SECONDS * 1000).finally(() => release(false));
    if (expired.aborted && result.uri !== uri) deleteLocalVideo(result.uri);
    return result;
  });
}

/** Only this new cache file belongs to the trim session; never remove the caller's original. */
export async function copyTrimSource(uri: string): Promise<string> {
  // The compressor owns bare UUID MP4s in this directory and may reclaim them on failure.
  const copy = new File(Paths.cache, `training-trim-${uuid.v4()}.mp4`);
  try {
    await new File(uri).copy(copy);
    if (!copy.exists || copy.size <= 0) throw Object.assign(new Error('Empty trim source'), { code: 'EMPTY_SOURCE' });
    return copy.uri;
  } catch (error) {
    deleteLocalVideo(copy.uri);
    throw error;
  }
}
