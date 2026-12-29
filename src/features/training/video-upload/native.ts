import { withVideoDeadline } from './video-deadline';
import { videoTranscodes } from './recording-gallery';
import { t } from '@/i18n';
import { Directory, File, Paths } from 'expo-file-system';
import { requireNativeModule, uuid } from 'expo-modules-core';
import {
  type SelectedVideo,
  VIDEO_MAX_DURATION_SECONDS,
  VIDEO_UPLOAD_ERRORS,
} from './model';
import { lowVideoConfig, passthroughEligibility, type TrackMetadata } from './passthrough';
import { UploadCancelledError } from './multipart';
import { cleanPickerVideos, holdPickerVideo, isPickerVideo, launchVideoPicker, pickerVideoIsUnused } from './picker-cache';
import * as Compressor from 'react-native-compressor';
import { VideoNativeError } from './native-error';
import { reportVideoProcessingFailure, type VideoProcessingStage } from './diagnostics';
export type VideoSource = 'camera' | 'library';
export { VideoNativeError } from './native-error';
// compressor 2.0.3 writes UUID-named MP4s directly to cache (including fast-start siblings).
function cachedExports(): File[] {
  return new Directory(Paths.cache)
    .list()
    .filter(
      (file): file is File =>
        file instanceof File &&
        /^[a-f0-9-]{36}(?:[-_.]streamable)?\.mp4$/i.test(file.name),
    );
}
async function compressVideo(
  source: SelectedVideo,
  control: PrepareVideoControl,
  durationMs: number,
): Promise<string> {
  let cancellationId: string | null = null;
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => {
      cancelVideoCompression(cancellationId);
      reject(new UploadCancelledError());
    };
  });
  control.signal.addEventListener('abort', abort, { once: true });
  try {
    return await withVideoDeadline(durationMs, async expired => {
      expired.addEventListener('abort', abort, { once: true });
      const encode = videoTranscodes.enqueue(async () => {
        if (expired.aborted || control.signal.aborted) throw new UploadCancelledError();
        const before = new Set(cachedExports().map(file => file.uri));
        const pending = Compressor.Video.compress(source.uri, {
          compressionMethod: 'manual',
          maxSize: 1280,
          bitrate: 2_750_000,
          minimumFileSizeForCompress: 0,
          getCancellationId: (id) => {
            cancellationId = id;
            if (expired.aborted || control.signal.aborted) cancelVideoCompression(id);
            else control.setCompressionCancellationId(id);
          },
        }).then(uri => {
          if (expired.aborted || control.signal.aborted) {
            if (uri !== source.uri) deleteLocalVideo(uri);
            throw new UploadCancelledError();
          }
          return uri;
        });
        try {
          return await Promise.race([pending, cancelled]);
        } catch (error) {
          if (!expired.aborted && !control.signal.aborted) {
            for (const file of cachedExports()) if (!before.has(file.uri)) deleteLocalVideo(file.uri);
          }
          throw error;
        }
      });
      if (control.signal.aborted) abort();
      return Promise.race([encode, cancelled]);
    });
  } finally { control.signal.removeEventListener('abort', abort); }
}
const directory = () => {
  const folder = new Directory(Paths.document, 'training-videos');
  folder.create({ intermediates: true, idempotent: true });
  return folder;
};
export async function hasTrainingCamera(): Promise<boolean> {
  try {
    return await requireNativeModule<{ hasCamera(): Promise<boolean> }>(
      'TrainingVideo',
    ).hasCamera();
  } catch {
    return false;
  }
}
export async function pickTrainingVideo(
  _source: VideoSource = 'library',
): Promise<{ video: SelectedVideo; release: (retire?: boolean) => void } | null> {
  // Android's system photo picker grants access only to the selected item.
  const result = await launchVideoPicker({
    mediaTypes: ['videos'],
    allowsEditing: false,
    quality: 1,
    selectionLimit: 1,
  }).catch(error => {
    reportVideoProcessingFailure('picker', error);
    if (error?.code === 'ERR_INCOMPLETE_VIDEO') {
      throw new VideoNativeError(t('student.videoAttachment.incompleteFile'), { cause: error, deterministic: true });
    }
    throw error;
  });
  if (!result) return null;
  const { asset, release } = result;
  const video: SelectedVideo = {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    durationMs: asset.duration ?? null,
    mimeType: asset.mimeType ?? null,
    fileName: asset.fileName ?? null,
    codec: null,
    rotationDegrees: 0,
  };
  return { video, release };
}
export async function retainVideoSource(source: SelectedVideo, copied?: () => void): Promise<SelectedVideo> {
  try {
    return await copyVideoSource(source, copied);
  } catch (error) {
    reportVideoProcessingFailure('retain_source', error);
    throw error;
  }
}

// Speed recovery may run after the upload has already discarded its metadata.
export function copyOriginalVideo(uri: string) {
  return copyVideoSource({ uri });
}

async function copyVideoSource<T extends { uri: string }>(source: T, copied?: () => void): Promise<T> {
  let file: File | undefined;
  try {
    file = new File(directory(), `${uuid.v4()}.mp4`);
    await new File(source.uri).copy(file);
    if (!file.exists || file.size <= 0) throw Object.assign(new Error('Empty retained video'), { code: 'EMPTY_SOURCE' });
    copied?.();
    const deletionError = deleteLocalVideo(source.uri);
    if (deletionError) throw deletionError;
    return { ...source, uri: file.uri };
  } catch (cause) {
    if (file) deleteLocalVideo(file.uri);
    throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
      cause,
      deterministic: true,
    });
  }
}
export type PrepareVideoControl = {
  signal: AbortSignal;
  setCompressionCancellationId: (id: string) => void;
};
export async function prepareTrainingVideo(
  source: SelectedVideo,
  control: PrepareVideoControl,
): Promise<{ localUri: string; sizeBytes: number }> {
  const check = () => {
    if (control.signal.aborted) throw new UploadCancelledError();
  };
  check();
  if (!localVideoSize(source.uri)) {
    reportVideoProcessingFailure('source_file', { code: 'SOURCE_UNAVAILABLE' });
    throw new VideoNativeError(t('student.videoDelivery.missingBody'), {
      deterministic: true,
    });
  }
  let output: string | null = null;
  let stage: VideoProcessingStage = 'metadata';
  try {
    const metadata = await Compressor.getVideoMetaData(source.uri);
    check();
    stage = 'tracks';
    const tracks = await requireNativeModule<{
      readTracks(uri: string): Promise<TrackMetadata>;
    }>('TrainingVideo').readTracks(source.uri);
    check();
    // Muxed tails can extend a full-limit selection by a fraction of a frame.
    // Unknown frame rate gets no tolerance; never permit more than one frame.
    stage = 'duration';
    const fps = tracks.frameRate;
    const allowance = fps && Number.isFinite(fps) && fps > 0 ? Math.min(0.1, 1 / fps) : 0;
    const durationLimit = VIDEO_MAX_DURATION_SECONDS + allowance;
    if (metadata.duration > durationLimit || (source.durationMs ?? 0) > durationLimit * 1000) {
      throw new VideoNativeError(
        VIDEO_UPLOAD_ERRORS.tooLong(VIDEO_MAX_DURATION_SECONDS),
        { deterministic: true, cause: { code: 'DURATION_EXCEEDED' } },
      );
    }
    if (passthroughEligibility(tracks) === 'passthrough')
      return { localUri: source.uri, sizeBytes: new File(source.uri).size };
    stage = 'compress';
    output = await compressVideo(source, control, metadata.duration * 1000);
    check();
    stage = 'retain_export';
    const retained = await copyVideoSource({ ...source, uri: output });
    stage = 'export_file';
    output = retained.uri;
    const file = new File(output);
    if (!file.exists || file.size <= 0) throw Object.assign(new Error('Empty export'), { code: 'EMPTY_EXPORT' });
    return { localUri: output, sizeBytes: file.size };
  } catch (cause) {
    if (output && output !== source.uri) deleteLocalVideo(output);
    if (!control.signal.aborted && !(cause instanceof UploadCancelledError))
      reportVideoProcessingFailure(stage, cause);
    if (
      cause instanceof UploadCancelledError ||
      cause instanceof VideoNativeError
    )
      throw cause;
    throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.transcode, { cause, deterministic: true });
  }
}
export function cancelVideoCompression(id: string | null): void {
  if (id)
    void Promise.resolve()
      .then(() => Compressor.Video.cancelCompression(id))
      .catch(() => undefined);
}
export function localVideoSize(uri: string): number {
  try {
    const file = new File(uri);
    return file.exists ? file.size : 0;
  } catch {
    return 0;
  }
}
const galleryReaders = new Map<string, { readers: number; deleteWhenFree: boolean }>();

/** Upload may retire this same URI as soon as its durable source is ready. */
export function holdLocalVideo(uri: string) {
  if (isPickerVideo(uri)) {
    const release = holdPickerVideo(uri);
    return () => release(false);
  }
  const entry = galleryReaders.get(uri) ?? { readers: 0, deleteWhenFree: false };
  galleryReaders.set(uri, entry);
  entry.readers++;
  return () => {
    if (--entry.readers > 0) return;
    galleryReaders.delete(uri);
    if (entry.deleteWhenFree) deleteLocalVideo(uri);
  };
}

/** Cleanup is best effort; ownership transfers must check the returned error. */
export function deleteLocalVideo(uri: string | null): VideoNativeError | null {
  if (
    !uri?.startsWith('file://') ||
    (!uri.startsWith(Paths.cache.uri) && !uri.startsWith(Paths.document.uri))
  )
    return null;
  if (isPickerVideo(uri) && !pickerVideoIsUnused(uri)) return null;
  const held = galleryReaders.get(uri);
  if (held) {
    held.deleteWhenFree = true;
    return null;
  }
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
    return null;
  } catch (cause) {
    return new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
      cause,
      deterministic: true,
    });
  }
}

/** Sources copied before a crash but never attached are safe to reclaim at cold startup. */
export function cleanOrphanVideos(referencedUris: readonly string[]): void {
  const referenced = new Set(referencedUris);
  cleanPickerVideos(referenced);
  // Trim owns a separate prefix so a concurrent compressor failure cannot reclaim its files.
  // Only cold startup may collect abandoned trim sessions, including their JPEG thumbnails.
  for (const file of new Directory(Paths.cache).list()) {
    if (file instanceof File && /^training-trim-.*\.(mp4|jpg)$/.test(file.name) && !referenced.has(file.uri))
      deleteLocalVideo(file.uri);
  }
  for (const file of cachedExports())
    if (!referenced.has(file.uri)) deleteLocalVideo(file.uri);
  for (const file of directory().list()) {
    if (file instanceof File && !referenced.has(file.uri))
      deleteLocalVideo(file.uri);
  }
}

export class FrameRateUnavailable extends Error {}

export function prepareLowVideo(uri: string, signal: AbortSignal) {
  return new Promise<{ uri: string; sizeBytes: number }>((resolve, reject) => {
    const cancelQueued = () => reject(new UploadCancelledError());
    if (signal.aborted) {
      cancelQueued();
      return;
    }
    signal.addEventListener('abort', cancelQueued, { once: true });
    void videoTranscodes.enqueue(() => {
      signal.removeEventListener('abort', cancelQueued);
      return exportLowVideo(uri, signal);
    }).then(resolve, reject);
  });
}

async function exportLowVideo(uri: string, signal: AbortSignal) {
  if (signal.aborted) throw new UploadCancelledError();
  const module = requireNativeModule<{
    readTracks(uri: string): Promise<TrackMetadata>;
    cancelLowVideo(destination: string): Promise<void>;
    sampleFrameRate(uri: string): Promise<number | null>;
    trimInfo(
      uri: string,
    ): Promise<{ displayWidth: number; displayHeight: number; durationMs: number }>;
    exportLowVideo(
      uri: string,
      destination: string,
      fps: number,
      videoRate: number,
      audioRate: number,
      channels: number,
    ): Promise<void>;
  }>('TrainingVideo');
  const source = await module.readTracks(uri);
  const measured = await module.sampleFrameRate(uri);
  if (!measured || !Number.isFinite(measured)) throw new FrameRateUnavailable();
  // MediaExtractor timestamps have microsecond rounding (e.g. 30.00001).
  const fps = Math.abs(measured - 30) < 0.01 ? 30 : measured;
  if (signal.aborted) throw new UploadCancelledError();
  const config = lowVideoConfig({ ...source, frameRate: fps });
  if (config.passthrough) return { uri, sizeBytes: localVideoSize(uri) };
  const target = new File(directory(), `${uuid.v4()}.mp4`);
  const cancel = () => {
    void module.cancelLowVideo(target.uri).catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const before = await module.trimInfo(uri);
    if (signal.aborted) throw new UploadCancelledError();
    await withVideoDeadline(before.durationMs, async expired => {
      expired.addEventListener('abort', cancel, { once: true });
      try {
        await module.exportLowVideo(uri, target.uri, fps, config.videoBitrate, config.audioBitrate, source.audio?.channels ?? 0);
      } finally {
        if (expired.aborted) deleteLocalVideo(target.uri);
      }
    });
    const actualFps = await module.sampleFrameRate(target.uri);
    if (!actualFps || actualFps > 30.05 || Math.abs(actualFps - config.frameRate) > 0.6)
      throw new FrameRateUnavailable();
    const out = await module.readTracks(target.uri);
    const after = await module.trimInfo(target.uri);
    if (
      out.codec !== 'video/avc' ||
      before.displayWidth !== after.displayWidth ||
      before.displayHeight !== after.displayHeight ||
      Math.abs(before.durationMs - after.durationMs) > 100 ||
      !target.size ||
      (source.audio && (out.audio?.channels !== 1 || out.audio.codec !== 'audio/mp4a-latm'))
    )
      throw new Error('Invalid low video output');
    if (signal.aborted) throw new UploadCancelledError();
    return { uri: target.uri, sizeBytes: target.size };
  } catch (error) {
    deleteLocalVideo(target.uri);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
