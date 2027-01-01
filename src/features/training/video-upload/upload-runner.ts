import { ApiError } from '@/api/client';
import {
  uploadsRepository,
  type UploadInitiateResponse,
  type UploadCompleteRequest,
} from '@/api/domains/uploads';
import { debugStatus } from './debug';
import { stripUploadLocation } from './training-video-module';
import type { UploadStage } from './diagnostics';
import { VIDEO_PART_SIZE_BYTES, VIDEO_UPLOAD_CONCURRENCY, videoPartCount, weakPartBytes } from './model';
import {
  uploadFileParts,
  PartUploadError, SwitchToLowVideo,
  UploadCancelledError,
  type MultipartOptions,
} from './multipart';

type UploadRepository = Pick<
  typeof uploadsRepository,
  'abort' | 'complete' | 'initiate'
> &
  Partial<Pick<typeof uploadsRepository, 'remove' | 'url'>>;
export class RestartPreparedUpload extends Error {}

export type PreparedUploadInput = {
  videoId?: string;
  localUri: string;
  setLogId: string;
  sizeBytes: number;
  signal: AbortSignal;
  session?: UploadInitiateResponse | null;
  parts?: UploadCompleteRequest['parts'];
  weakNetwork?: boolean;
  sessionWeak?: boolean;
  sessionPartBytes?: number;
  sampleSpeed?: boolean;
  onError?: (stage: UploadStage, error: unknown) => void;
  onInvalidParts?: () => Promise<boolean>;
  onExpired?: () => Promise<void>;
  onSession?: (session: UploadInitiateResponse | null, partBytes?: number, weak?: boolean) => Promise<void>;
  onPart?: MultipartOptions['onPart'];
  onInitiated: (attachmentId: string) => void;
  onProgress: (progress: number) => void;
};
export type PreparedUploadDependencies = {
  repository?: UploadRepository;
  uploadParts?: (
    fileUri: string,
    partUrls: UploadInitiateResponse['part_urls'],
    options: MultipartOptions,
  ) => Promise<UploadCompleteRequest['parts']>;
};

export function hasAllVideoParts(
  session: PreparedUploadInput['session'],
  parts: PreparedUploadInput['parts'],
): boolean {
  if (!session || !parts?.length || parts.length !== session.part_urls.length) return false;
  const confirmed = new Set(parts.filter(part => part.etag).map(part => part.part_number));
  return session.part_urls.every(target => confirmed.has(target.part_number));
}

export function partInvalidatesSession(error: unknown): boolean {
  return error instanceof PartUploadError && [400, 403, 404].includes(error.status);
}

export function sessionCannotComplete(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 404) return error.code === 'ATTACHMENT_NOT_FOUND';
  if (error.status !== 409) return false;
  if (error.code === 'UPLOAD_SIZE_MISMATCH') return true;
  return (error.code === 'UPLOAD_INVALID_STATE' || error.code === 'ATTACHMENT_NOT_READY')
    && (error.envelope?.status === 'failed' || error.envelope?.status === 'aborted');
}

export async function runPreparedVideoUpload(
  input: PreparedUploadInput,
  dependencies: PreparedUploadDependencies = {},
): Promise<string> {
  const repository = dependencies.repository ?? uploadsRepository;
  const uploadParts = dependencies.uploadParts ?? uploadFileParts;
  let session = input.session;
  let parts = input.parts ?? [];
  const newWeak = input.weakNetwork ?? false;
  const newPartBytes = newWeak ? weakPartBytes(input.sizeBytes) : VIDEO_PART_SIZE_BYTES;
  let partBytes = session ? input.sessionPartBytes ?? VIDEO_PART_SIZE_BYTES : newPartBytes;
  // Older sessions had only two sizes and no flag. New weak sessions can also use 5 MiB.
  let weak = session ? input.sessionWeak ?? (partBytes < VIDEO_PART_SIZE_BYTES) : newWeak;
  if (input.signal.aborted) throw new UploadCancelledError();
  if (session && parts.length) {
    // A pre-upgrade PUT may contain the old metadata. Invalidate its ETags
    // before editing the file so even a cold restart will resend clean parts.
    if (await stripUploadLocation(input.localUri, 'inspect')) {
      if (input.signal.aborted) throw new UploadCancelledError();
      parts = [];
      await input.onSession?.(session, partBytes, weak);
      await stripUploadLocation(input.localUri);
    }
  } else {
    await stripUploadLocation(input.localUri);
  }
  let restarts = 0;
  for (;;) {
    if (input.signal.aborted) throw new UploadCancelledError();
    let stage: UploadStage = session ? 'part' : 'initiate';
    try {
      if (!session) {
        const partCount = videoPartCount(input.sizeBytes, partBytes);
        if (__DEV__) {
          const injected = debugStatus('initiate');
          console.log(`[122] initiate ${input.videoId ?? input.setLogId} parts=${partCount} partSize=${partBytes}${injected ? ' injected=' + injected : ''}`);
          injectResponse('initiate', injected);
        }
        session = await repository.initiate({
          kind: 'set_video',
          content_type: 'video/mp4',
          size_bytes: input.sizeBytes,
          part_count: partCount,
          filename: `setlog-${input.setLogId}-${
            input.localUri
              .split('/')
              .pop()
              ?.replace(/\.[^.]+$/, '') ?? 'video'
          }.mp4`,
          set_log_id: input.setLogId,
        });
        // Persist the session before sending any parts, even if cancellation raced initiate.
        await input.onSession?.(session, partBytes, weak);
        input.onInitiated(session.attachment_id);
      }
      if (input.signal.aborted) throw new UploadCancelledError();
      stage = 'part';
      const lanes = weak ? 1 : VIDEO_UPLOAD_CONCURRENCY;
      if (__DEV__) console.log(`[122] session ${session.upload_id} lanes=${lanes} savedParts=[${parts.map(p => p.part_number)}]`);
      const completed = hasAllVideoParts(session, parts) ? parts : await uploadParts(input.localUri, session.part_urls, {
        signal: input.signal,
        onProgress: input.onProgress,
        completedParts: parts, partBytes, concurrency: lanes, videoId: input.videoId ?? input.setLogId,
        sampleSpeed: input.sampleSpeed, trainingUpload: true,
        onPart: input.onPart, onPartError: error => input.onError?.('part', error),
      });
      if (input.signal.aborted) throw new UploadCancelledError();
      stage = 'complete';
      if (__DEV__) {
        const injected = debugStatus('complete');
        console.log(`[122] complete ${session.upload_id} parts=[${completed.map(p => p.part_number)}]${injected ? ' injected=' + injected : ''}`);
        injectResponse('complete', injected);
      }
      const attachment = await repository.complete(session.attachment_id, {
        parts: completed,
      });
      return attachment.id;
    } catch (error) {
      if (error instanceof SwitchToLowVideo || error instanceof UploadCancelledError) throw error;
      input.onError?.(stage, error);
      const completing = stage === 'complete';
      const completeConflict =
        completing && error instanceof ApiError && error.status === 409;
      let terminal = completing && sessionCannotComplete(error);
      if (completeConflict && !terminal && session && repository.url) {
        // Complete may have committed before the client received its response.
        try {
          await repository.url(session.attachment_id);
          return session.attachment_id;
        } catch (lookupError) {
          if (!sessionCannotComplete(lookupError)) {
            input.onError?.('complete', lookupError);
            throw lookupError;
          }
          terminal = true;
        }
      }

      if (completing && error instanceof ApiError && error.status === 400 && error.code === 'UPLOAD_INVALID_PARTS') {
        terminal = await input.onInvalidParts?.() ?? false;
      }
      if (session && (terminal || (stage === 'part' && partInvalidatesSession(error)))) {
        if (input.onExpired) {
          await input.onExpired();
          throw new RestartPreparedUpload();
        } else {
          await repository.abort(session.attachment_id).catch(error => {
            if (!(error instanceof ApiError && error.status === 404)) throw error;
          });
          await input.onSession?.(null);
          if (++restarts > 3) throw error;
        }
        session = null;
        parts = [];
        partBytes = newPartBytes;
        weak = newWeak;
        continue;
      }
      if (
        session &&
        !completeConflict &&
        !input.onSession
      ) {
        await repository.abort(session.attachment_id).catch(() => undefined);
      }
      throw error;
    }
  }
}

export function injectResponse(stage: 'abort' | 'complete' | 'initiate', status: number | undefined) {
  if (!__DEV__) return;
  if (status) throw new ApiError('backend', 'Injected upload response', { status,
    code: stage === 'complete' && status === 400 ? 'UPLOAD_INVALID_PARTS' : undefined });
}
