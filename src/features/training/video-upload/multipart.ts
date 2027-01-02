import { privacySignal } from '@/api/privacy-requests';
import { z } from 'zod';
import { debugBandwidth, debugStatus, uploadNow } from './debug';
import { SAMPLE_INTERVAL_MS, selectUploadTier } from './tier';
import { isDemoMode } from '@/demo/mode';
import { Directory, File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import type { UploadCompleteRequest } from '@/api/domains/uploads';
import {
  videoPartCount,
  VIDEO_PART_SIZE_BYTES,
  VIDEO_PART_IDLE_TIMEOUT_MS,
  VIDEO_PART_MAX_DURATION_MS,
  VIDEO_UPLOAD_CONCURRENCY,
  VIDEO_UPLOAD_ERRORS,
} from './model';
import { VideoNativeError } from './native-error';
export class UploadCancelledError extends Error {
  constructor() {
    super('Video upload cancelled');
    this.name = 'UploadCancelledError';
  }
}
export class SwitchToLowVideo extends Error {}
/** A local file operation or multipart response proved the data unusable. */
export class MultipartDataError extends Error {}

function withPartFileIO<T>(operation: () => T): T {
  try {
    return operation();
  } catch (cause) {
    throw new MultipartDataError(cause instanceof Error ? cause.message : VIDEO_UPLOAD_ERRORS.processing, { cause });
  }
}

export class PartUploadError extends Error {
  constructor(readonly status: number, readonly reason?: 'timeout' | 'no_progress') {
    super(`Part upload returned ${status}`);
  }
}
export type MultipartOptions = {
  signal: AbortSignal;
  onProgress: (progress: number) => void;
  completedParts?: UploadCompleteRequest['parts'];
  onPartError?: (error: unknown) => void;
  onPart?: (part: UploadCompleteRequest['parts'][number]) => Promise<void>;
  concurrency?: number;
  partBytes?: number;
  sampleSpeed?: boolean;
  trainingUpload?: boolean;
  videoId?: string;
};
const PartUrlSchema = z.url({ protocol: /^https?$/ });
const partDirectory = () => new Directory(Paths.cache, 'video-parts');
/** Called at cold startup, before any workers exist. */
export function cleanInterruptedParts(): void {
  try {
    const directory = partDirectory();
    if (directory.exists) directory.delete();
  } catch (cause) {
    throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
      cause,
      deterministic: true,
    });
  }
}
export async function uploadFileParts(
  fileUri: string,
  partUrls: readonly { part_number: number; url: string }[],
  options: MultipartOptions,
): Promise<UploadCompleteRequest['parts']> {
  if (isDemoMode()) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('@/demo/backend') as typeof import('@/demo/backend')).uploadDemoParts(fileUri, partUrls, options);
  }
  const file = withPartFileIO(() => new File(fileUri));
  const totalBytes = withPartFileIO(() => file.size);
  if (totalBytes <= 0) throw new MultipartDataError('Video file is empty');
  const chunk = options.partBytes ?? VIDEO_PART_SIZE_BYTES;
  const count = videoPartCount(totalBytes, chunk);
  const urls = [...partUrls].sort((a, b) => a.part_number - b.part_number);
  if (
    urls.length !== count ||
    urls.some((part, index) => part.part_number !== index + 1 || !PartUrlSchema.safeParse(part.url).success)
  )
    throw new MultipartDataError('Invalid multipart URLs');
  const results = [...(options.completedParts ?? [])];
  const partSize = (partNumber: number) =>
    Math.min(chunk, totalBytes - (partNumber - 1) * chunk);
  const sentByPart = new Map(results.map(part => [part.part_number, partSize(part.part_number)]));
  const reportProgress = () => options.onProgress(
    [...sentByPart.values()].reduce((sum, bytes) => sum + bytes, 0) / totalBytes,
  );
  reportProgress();
  const directory = withPartFileIO(() => {
    const parts = partDirectory();
    parts.create({ intermediates: true, idempotent: true });
    return parts;
  });
  const batch = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal.addEventListener('abort', abort, { once: true });
  const consent = privacySignal();
  consent?.addEventListener('abort', abort);
  if (options.signal.aborted || consent?.aborted) abort();
  let cursor = 0;
  let firstError: unknown;
  const sent = () => [...sentByPart.values()].reduce((sum, bytes) => sum + bytes, 0);
  let previousBytes = sent();
  let remainingBytes = totalBytes - previousBytes;
  let previousTime = uploadNow();
  const sample = options.sampleSpeed ? setInterval(() => {
    const now = uploadNow();
    const bytes = sent();
    const elapsedMs = now - previousTime;
    let sentBytes = bytes - previousBytes;
    if (__DEV__ && debugBandwidth?.active) {
      // 100 kbps across the whole session, including the wait before native PUTs.
      sentBytes = Math.min(remainingBytes, Math.floor(elapsedMs * 12.5));
      remainingBytes -= sentBytes;
    } else {
      remainingBytes = totalBytes - bytes;
    }
    if (selectUploadTier({ now, sentBytes, elapsedMs, remainingBytes }) === 'low' && !firstError) {
      firstError = new SwitchToLowVideo();
      controller.abort();
    }
    previousTime = now;
    previousBytes = bytes;
  }, SAMPLE_INTERVAL_MS) : undefined;
  const activeUploads = new Set<() => void>();
  let idleTimeout: ReturnType<typeof setTimeout> | undefined;
  const resetIdleTimeout = () => {
    clearTimeout(idleTimeout);
    if (activeUploads.size === 0 || controller.signal.aborted) return;
    idleTimeout = setTimeout(() => {
      firstError ??= new PartUploadError(408, 'no_progress');
      controller.abort();
    }, VIDEO_PART_IDLE_TIMEOUT_MS);
  };
  const worker = async () => {
    try {
      while (!firstError && cursor < urls.length) {
        if (controller.signal.aborted) throw new UploadCancelledError();
        const part = urls[cursor++];
        if (results.some((done) => done.part_number === part.part_number))
          continue;
        if (__DEV__ && options.sampleSpeed && debugBandwidth?.active) {
          await debugBandwidth.waitBeforePut(controller.signal);
          if (controller.signal.aborted) throw new UploadCancelledError();
        }
        const start = (part.part_number - 1) * chunk;
        const size = Math.min(chunk, totalBytes - start);
        const temporary = withPartFileIO(() => new File(directory, `${batch}-${part.part_number}.part`));
        let absoluteTimeout: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;
        let bytesSent = 0;
        let acceptingProgress = true;
        let cancelUpload: (() => void) | undefined;
        try {
          withPartFileIO(() => {
            const handle = file.open();
            try {
              handle.offset = start;
              temporary.write(handle.readBytes(size));
            } finally {
              handle.close();
            }
          });
          const injected = __DEV__ && options.trainingUpload ? debugStatus('part', part.part_number) : undefined;
          if (__DEV__ && options.videoId) console.log(`[122] PUT ${options.videoId} part=${part.part_number}${injected ? ' injected=' + injected : ''}`);
          if (injected) throw new PartUploadError(injected);
          const task = FileSystem.createUploadTask(part.url, temporary.uri, {
            httpMethod: 'PUT',
            uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
            // OSS signs without Content-Type. expo/fetch can infer a null header from File
            // bodies that Android NativeRequest rejects, even when headers are omitted.
          }, ({ totalBytesSent }) => {
            if (!acceptingProgress || controller.signal.aborted || timedOut || !Number.isFinite(totalBytesSent)) return;
            const sent = Math.min(size, totalBytesSent);
            if (sent <= bytesSent) return;
            bytesSent = sent;
            resetIdleTimeout();
            sentByPart.set(part.part_number, bytesSent);
            reportProgress();
          });
          const cancelled = new Promise<never>((_resolve, reject) => {
            let cancellationRequested = false;
            cancelUpload = () => {
              if (cancellationRequested) return;
              cancellationRequested = true;
              // Neither native upload nor cancellation is guaranteed to settle.
              reject(new UploadCancelledError());
              void task.cancelAsync().catch(() => undefined);
            };
            controller.signal.addEventListener('abort', cancelUpload, { once: true });
            activeUploads.add(cancelUpload);
            if (activeUploads.size === 1) resetIdleTimeout();
            absoluteTimeout = setTimeout(() => {
              timedOut = true;
              cancelUpload!();
            }, VIDEO_PART_MAX_DURATION_MS);
          });
          const response = await Promise.race([task.uploadAsync(), cancelled]);
          acceptingProgress = false;
          clearTimeout(absoluteTimeout);
          if (timedOut) throw new PartUploadError(408);
          if (controller.signal.aborted) throw new UploadCancelledError();
          if (!response) throw new Error('Part upload returned no response');
          if (response.status < 200 || response.status >= 300)
            throw new PartUploadError(response.status);
          const etag = Object.entries(response.headers ?? {}).find(
            ([name]) => name.toLowerCase() === 'etag',
          )?.[1];
          if (!etag) throw new MultipartDataError('Part response omitted ETag');
          activeUploads.delete(cancelUpload!);
          controller.signal.removeEventListener('abort', cancelUpload!);
          resetIdleTimeout();
          const completed = { part_number: part.part_number, etag };
          await options.onPart?.(completed);
          results.push(completed);
          sentByPart.set(part.part_number, size);
          reportProgress();
        } catch (error) {
          throw timedOut ? new PartUploadError(408, 'timeout') : error;
        } finally {
          acceptingProgress = false;
          clearTimeout(absoluteTimeout);
          if (cancelUpload) {
            activeUploads.delete(cancelUpload);
            controller.signal.removeEventListener('abort', cancelUpload);
          }
          if (activeUploads.size === 0) clearTimeout(idleTimeout);
          try {
            if (temporary.exists) temporary.delete();
          } catch (cause) {
            throw new VideoNativeError(VIDEO_UPLOAD_ERRORS.processing, {
              cause,
              deterministic: true,
            });
          }
        }
      }
    } catch (error) {
      if (!(error instanceof UploadCancelledError)) options.onPartError?.(error);
      firstError ??= error;
      if (!options.trainingUpload) controller.abort();
    }
  };
  try {
    await Promise.all(
      Array.from(
        {
          length: Math.max(
            1,
            Math.min(options.concurrency ?? VIDEO_UPLOAD_CONCURRENCY, count),
          ),
        },
        worker,
      ),
    );
    if (options.signal.aborted) throw new UploadCancelledError();
    if (firstError) throw firstError;
    return results.sort((a, b) => a.part_number - b.part_number);
  } finally {
    clearInterval(sample);
    clearTimeout(idleTimeout);
    consent?.removeEventListener('abort', abort);
    options.signal.removeEventListener('abort', abort);
  }
}
